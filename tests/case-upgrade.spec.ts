import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { becomeKeeper } from './table-keeper';
import { migrate } from '../src/migrations';

/** A business that sold before orders had an owner and customers had cases, in a database of its own. */
async function older() {
  const db = await PGlite.create();
  await db.exec('create table schema_migrations (id text primary key)');
  for (const name of readdirSync('migrations')
    .filter((file) => /^\d{3}-.+\.sql$/.test(file) && file < '070')
    .sort()) {
    await db.exec(readFileSync(`migrations/${name}`, 'utf8'));
    await db.query('insert into schema_migrations values ($1)', [name.slice(0, -4)]);
  }
  const [home, contact, chat] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  await db.query("insert into workspaces (id,name,locale,currency) values ($1,'Older','en','GBP')", [home]);
  for (const name of ['seller', 'keeper-of-chat']) {
    await db.query(
      `insert into "user" (id,name,email,"createdAt","updatedAt") values ($1,$1,$1||'@example.test',now(),now())`,
      [name],
    );
    await db.query(
      "insert into memberships (workspace_id,user_id,role,name) values ($1,$2,'agent',initcap($2))",
      [home, name],
    );
  }
  await db.query("insert into contacts (workspace_id,id,name) values ($1,$2,'Customer')", [home, contact]);
  await db.query(
    "insert into conversations (workspace_id,id,contact_id,channel,assignee) values ($1,$2,$3,'Inbox','keeper-of-chat')",
    [home, chat, contact],
  );
  const [gone, silent] = [crypto.randomUUID(), crypto.randomUUID()];
  await db.query(
    "insert into contacts (workspace_id,id,name,erased_at) values ($1,$2,'Removed customer',now())",
    [home, gone],
  );
  await db.query(
    "insert into conversations (workspace_id,id,contact_id,channel,erased_at) values ($1,$2,$3,'Inbox',now())",
    [home, silent, gone],
  );
  const order = async (ref: string, owner: string | null, paid = true, from = chat) => {
    const [deal, quote] = [crypto.randomUUID(), crypto.randomUUID()];
    await db.query(
      "insert into opportunities (workspace_id,id,conversation_id,name,stage,sales_owner) values ($1,$2,$3,'Bike',$4,$5)",
      [home, deal, from, paid ? 'Paid' : 'Awaiting payment', owner],
    );
    await db.query(
      "insert into quotes (workspace_id,id,opportunity_id,name,amount,currency) values ($1,$2,$3,'Bike',100,'GBP')",
      [home, quote, deal],
    );
    await db.query(
      `insert into orders (workspace_id,ref,quote_id,status,settled_at,provider_ref,access_due_at,sent_at)
       values ($1,$2,$3,$4,$5::timestamptz,$6,$5::timestamptz+interval '1 hour',now())`,
      [home, ref, quote, paid ? 'paid' : 'awaiting', paid ? '2026-01-01' : null, paid ? `web:${ref}` : null],
    );
  };
  const issue = async (kind: string, subject: string, resolved: string | null = null) => {
    const id = crypto.randomUUID();
    await db.query(
      `insert into sales_issues (workspace_id,id,kind,subject,code,ref,owner_id,opened_at,resolved_at,resolution)
       values ($1,$2,$3,$4,'late',$4,'seller','2026-01-02',$5::timestamptz,case when $5::timestamptz is not null then 'Completed' end)`,
      [home, id, kind, subject, resolved],
    );
    return id;
  };
  return { db, home, chat, silent, order, issue };
}
const ref = (letter: string) => letter.repeat(32);

test('PH-D10, PH-D11 · sales made before this keep their owner, and late ones become cases', async () => {
  const { db, home, chat, silent, order, issue } = await older();
  try {
    await order(ref('a'), 'seller');
    await order(ref('b'), null);
    await order(ref('c'), 'seller', false);
    await order(ref('d'), 'seller', true, silent);
    const late = await issue('access', ref('a'));
    await issue('access', ref('d'));
    await issue('access', ref('b'), '2026-01-03');
    const money = await issue('duplicate', ref('b'));
    const jobs = async () => (await db.query('select count(*)::int total from jobs')).rows;
    const before = await jobs();

    await becomeKeeper(db);
    for (const name of readdirSync('migrations').filter((file) => /^07\d-.+\.sql$/.test(file))) {
      await db.exec(readFileSync(`migrations/${name}`, 'utf8'));
      await db.query('insert into schema_migrations values ($1)', [name.slice(0, -4)]);
    }
    await db.exec('reset role');
    await db.transaction(migrate);
    expect((await db.query('select ref,owner_id from orders order by ref')).rows).toEqual([
      { ref: ref('a'), owner_id: 'seller' },
      { ref: ref('b'), owner_id: 'keeper-of-chat' },
      { ref: ref('c'), owner_id: null },
      { ref: ref('d'), owner_id: 'seller' },
    ]);
    const cases = await db.query(
      `select k.id,g.kind,k.conversation_id,k.ref,k.owner_id,k.status,k.cause,k.opened_by,k.due_at
       from customer_cases k join case_categories g on (g.workspace_id,g.id)=(k.workspace_id,k.category_id)
       where k.status<>'closed'`,
    );
    expect(cases.rows).toEqual([
      {
        id: late,
        kind: 'activation',
        conversation_id: chat,
        ref: ref('a'),
        owner_id: 'seller',
        status: 'open',
        cause: 'late',
        opened_by: null,
        due_at: expect.any(Date),
      },
    ]);
    // Nobody can work on a case of a customer who was erased, and every other one has a history from its start.
    expect(
      (
        await db.query(
          'select e.case_id,e.actor,e.at=k.opened_at first from case_entries e join customer_cases k on k.id=e.case_id where k.id=$1',
          [late],
        )
      ).rows,
    ).toEqual([{ case_id: late, actor: null, first: true }]);
    // Reports about money stay where they were.
    expect((await db.query('select id from sales_issues where resolved_at is null')).rows).toEqual([
      { id: money },
    ]);
    expect(await jobs()).toEqual(before);

    const names = async (workspace: string) =>
      (
        await db.query('select kind,name_en from case_categories where workspace_id=$1 order by position', [
          workspace,
        ])
      ).rows;
    const fresh = crypto.randomUUID();
    await db.query("insert into workspaces (id,name,locale,currency) values ($1,'New','ar','GBP')", [fresh]);
    expect(await names(home)).toHaveLength(6);
    expect(await names(home)).toEqual(await names(fresh));
    const { rows: open } = await db.query<{ relname: string }>(
      `select relname from pg_class where relkind='r' and relnamespace='public'::regnamespace and relname = any($1)
         and not (relrowsecurity and relforcerowsecurity)`,
      [
        [
          'workspaces',
          'orders',
          'quotes',
          'opportunities',
          'conversations',
          'sales_issues',
          'payment_claims',
          'case_categories',
          'customer_cases',
          'case_entries',
        ],
      ],
    );
    expect(open).toEqual([]);
  } finally {
    await db.close();
  }
});

test('PH-D11 · a case that outlived its erased customer is closed and emptied, and no other one', async () => {
  const { db, home, chat, silent } = await older();
  try {
    await becomeKeeper(db);
    const run = (file: string) => db.exec(readFileSync(`migrations/${file}`, 'utf8'));
    for (const name of readdirSync('migrations').filter((file) => /^07[0-6]-.+\.sql$/.test(file)))
      await run(name);
    await db.exec('reset role');
    const [{ id: category }] = (
      await db.query<{ id: string }>('select id from case_categories where workspace_id=$1 limit 1', [home])
    ).rows;
    for (const conversation of [chat, silent]) {
      const { rows } = await db.query<{ id: string }>(
        `insert into customer_cases (workspace_id,category_id,conversation_id,due_at,opened_by) values ($1,$2,$3,now(),'seller') returning id`,
        [home, category, conversation],
      );
      await db.query('insert into case_entries (workspace_id,case_id,note) values ($1,$2,$3)', [
        home,
        rows[0].id,
        'My reference is 4471',
      ]);
    }
    await db.exec('set role keeper');
    await run('077-erased-cases.sql');
    await db.exec('reset role');
    const { rows } = await db.query(
      `select k.conversation_id,k.status,e.note from customer_cases k join case_entries e on e.case_id=k.id`,
    );
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        { conversation_id: chat, status: 'open', note: 'My reference is 4471' },
        { conversation_id: silent, status: 'closed', note: null },
      ]),
    );
    const { rows: loose } = await db.query(
      `select relname from pg_class where relname in ('customer_cases','case_entries','conversations','contacts')
         and not relforcerowsecurity`,
    );
    expect(loose).toEqual([]);
  } finally {
    await db.close();
  }
});
