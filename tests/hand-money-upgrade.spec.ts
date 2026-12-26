import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { becomeKeeper } from './table-keeper';

const files = readdirSync('migrations')
  .filter((file) => /^\d{3}-.+\.sql$/.test(file) && file < '172')
  .sort();
const upgrades = ['170-hand-payments-and-erasure.sql', '171-erased-reasons.sql'];
const ref = (letter: string) => letter.repeat(32);

test('PH-D11 · an upgrade keeps refunds stored twice, empties what erased customers left, and erases again where it gave up', async () => {
  const db = await PGlite.create();
  try {
    await db.exec('create table schema_migrations (id text primary key)');
    for (const name of files.filter((file) => file < upgrades[0])) {
      await db.exec(readFileSync(`migrations/${name}`, 'utf8'));
      await db.query('insert into schema_migrations values ($1)', [name.slice(0, -4)]);
    }
    const home = crypto.randomUUID();
    await db.query("insert into workspaces (id,name,locale,currency) values ($1,'Older','en','GBP')", [home]);
    await db.exec(`insert into "user" (id,name,email,"createdAt","updatedAt")
      values ('keeper-of-till','Till','till@example.test',now(),now())`);
    await db.query(
      "insert into memberships (workspace_id,user_id,role,name) values ($1,'keeper-of-till','owner','Till')",
      [home],
    );
    const customer = async () => {
      const [contact, chat] = [crypto.randomUUID(), crypto.randomUUID()];
      await db.query('insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [
        home,
        contact,
        'Jane',
      ]);
      await db.query(
        "insert into conversations (workspace_id,id,contact_id,channel) values ($1,$2,$3,'Inbox')",
        [home, chat, contact],
      );
      return { contact, chat };
    };
    const order = async (
      letter: string,
      { chat }: { chat: string },
      reference: string,
      refunds: [string, string][],
      state = 'approved',
    ) => {
      const [deal, quote] = [crypto.randomUUID(), crypto.randomUUID()];
      await db.query(
        "insert into opportunities (workspace_id,id,conversation_id,name,stage) values ($1,$2,$3,'Bike','Paid')",
        [home, deal, chat],
      );
      await db.query(
        "insert into quotes (workspace_id,id,opportunity_id,name,amount,currency) values ($1,$2,$3,'Bike',900,'GBP')",
        [home, quote, deal],
      );
      await db.query(
        `insert into orders (workspace_id,ref,quote_id,status,settled_at,provider_ref,refunded)
         values ($1,$2,$3,'paid','2026-01-01','manual:'||$4::text,$5)`,
        [home, ref(letter), quote, letter, refunds.length * 100],
      );
      await db.query(
        `insert into manual_payments (workspace_id,id,ref,method,reference,paid_at,recorded_by,state,reviewed_by,reviewed_at,reason)
         values ($1,gen_random_uuid(),$2,'bank',$3,'2026-01-01','keeper-of-till',$4,'keeper-of-till',now(),'Jane said so')`,
        [home, ref(letter), reference, state],
      );
      for (const [id, at] of refunds)
        await db.query(
          'insert into refunds (workspace_id,ref,refund_id,amount,refunded_at) values ($1,$2,$3,100,$4)',
          [home, ref(letter), id, at],
        );
    };
    const [here, gone] = [await customer(), await customer()];
    await order('a', here, 'BANK-1', [
      ['manual:TILL-2', '2026-02-02'],
      ['manual:till-2', '2026-02-03'],
      ['site-9', '2026-02-04'],
    ]);
    await order('b', here, 'BANK-2', [
      ['manual:Till-2', '2026-02-01'],
      ['site-9', '2026-02-04'],
    ]);
    await order('c', gone, 'JANE 1', [['manual:BACK TO JANE', '2026-02-05']]);
    await db.exec(
      `begin; set local crm.workspace='${home}'; select forget_customer('${gone.contact}'); commit`,
    );
    const job = (kind: string, failed: string | null) =>
      db.query(
        `insert into jobs (workspace_id,kind,subject,attempts,failed_at,last_error,run_at)
         values ($1,$2,$3,8,$4,'duplicate key',now()+interval '1 hour')`,
        [home, kind, here.contact, failed],
      );
    await job('customer.forget', '2026-03-01');
    await job('export.build', '2026-03-01');
    for (const letter of ['a', 'c']) {
      const { rows } = await db.query<{ id: string }>(
        `insert into sales_issues (workspace_id,kind,subject,code,ref,resolved_at,resolution)
         values ($1,'refund',$2::text,'refundTooLarge',$2::text,now(),'Jane has it') returning id`,
        [home, ref(letter)],
      );
      for (const [action, subject] of [
        ['refund', ref(letter)],
        ['sales.issue_closed', rows[0].id],
      ])
        await db.query(
          `insert into tenant_audit (workspace_id,id,actor,action,subject,detail)
           values ($1,gen_random_uuid(),'keeper-of-till',$2,$3,$4)`,
          [home, action, subject, { after: { refunded: 100 }, reason: `Jane ${letter}` }],
        );
    }

    await becomeKeeper(db);
    for (const name of upgrades) await db.exec(readFileSync(`migrations/${name}`, 'utf8'));
    // The keeper took over every function, and this one belongs to the role that may erase.
    await db.exec('reset role; alter function forget_customer(uuid) owner to crm_eraser');

    const { rows: refunds } = await db.query<{ ref: string; refund_id: string }>(
      'select ref,refund_id,amount,reference_key from refunds order by refunded_at,ref',
    );
    // The sums stand as they were. Only the first refund of the three holds the reference from now on.
    const row = (letter: string, refund_id: unknown, reference_key: string | null = null) => ({
      ...{ ref: ref(letter), refund_id, amount: 100, reference_key },
    });
    expect(refunds).toEqual([
      row('b', 'manual:Till-2', 'till-2'),
      row('a', 'manual:TILL-2'),
      row('a', 'manual:till-2'),
      row('a', 'site-9'),
      row('b', 'site-9'),
      row('c', expect.stringMatching(/^manual:\[erased\]:[0-9a-f-]{36}$/)),
    ]);
    expect((await db.query('select reference,reason from manual_payments order by ref')).rows).toEqual([
      { reference: 'BANK-1', reason: 'Jane said so' },
      { reference: 'BANK-2', reason: 'Jane said so' },
      { reference: '[erased]', reason: null },
    ]);
    const words = async () => [
      (await db.query('select resolution from sales_issues order by ref')).rows,
      (await db.query("select detail->>'reason' reason from tenant_audit order by 1")).rows,
    ];
    expect(await words()).toEqual([
      [{ resolution: 'Jane has it' }, { resolution: '[erased]' }],
      [...Array(2).fill({ reason: 'Jane a' }), ...Array(2).fill({ reason: null })],
    ]);
    expect(
      (
        await db.query(
          'select kind,attempts,failed_at is null waits,run_at<=now() due from jobs order by kind',
        )
      ).rows,
    ).toEqual([
      { kind: 'customer.forget', attempts: 0, waits: true, due: true },
      { kind: 'export.build', attempts: 8, waits: false, due: false },
    ]);
    // Two orders of one customer, and the business already holds an erased payment.
    await db.exec(
      `begin; set local crm.workspace='${home}'; select forget_customer('${here.contact}'); commit`,
    );
    expect((await db.query('select distinct reference from manual_payments')).rows).toEqual([
      { reference: '[erased]' },
    ]);
    expect(await words()).toEqual([
      Array(2).fill({ resolution: '[erased]' }),
      Array(4).fill({ reason: null }),
    ]);
    const { rows: open } = await db.query(
      `select relname from pg_class where relkind='r' and relnamespace='public'::regnamespace
         and relname=any($1) and not relforcerowsecurity`,
      [
        [
          'refunds',
          'manual_payments',
          'orders',
          'quotes',
          'opportunities',
          'conversations',
          'contacts',
          'jobs',
          'sales_issues',
          'tenant_audit',
        ],
      ],
    );
    expect(open).toEqual([]);
  } finally {
    await db.close();
  }
});
