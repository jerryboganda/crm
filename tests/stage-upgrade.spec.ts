import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { migrate } from '../src/migrations';

/** A business that was at work before stages were its own, in a database of its own. */
async function older() {
  const db = await PGlite.create();
  await db.exec('create table schema_migrations (id text primary key)');
  for (const name of readdirSync('migrations')
    .filter((file) => /^\d{3}-.+\.sql$/.test(file) && file < '053')
    .sort()) {
    await db.exec(readFileSync(`migrations/${name}`, 'utf8'));
    await db.query('insert into schema_migrations values ($1)', [name.slice(0, -4)]);
  }
  const [home, contact, chat] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  await db.query("insert into workspaces (id,name,locale,currency) values ($1,'Older','en','GBP')", [home]);
  await db.exec(`insert into "user" (id,name,email,"createdAt","updatedAt")
    values ('seller','Seller','seller@example.test',now(),now())`);
  await db.query(
    "insert into memberships (workspace_id,user_id,role,name) values ($1,'seller','owner','Seller')",
    [home],
  );
  await db.query("insert into contacts (workspace_id,id,name) values ($1,$2,'Customer')", [home, contact]);
  await db.query("insert into conversations (workspace_id,id,contact_id,channel) values ($1,$2,$3,'Inbox')", [
    home,
    chat,
    contact,
  ]);
  const deal = async (stage: string) => {
    const id = crypto.randomUUID();
    await db.query(
      `insert into opportunities (workspace_id,id,conversation_id,name,stage,lost_reason,created_at)
       values ($1,$2,$3,$4,$5,$6,'2026-01-01')`,
      [home, id, chat, `${stage} deal`, stage, stage === 'Lost' ? 'Price' : null],
    );
    return id;
  };
  const quote = async (opportunity: string, at: string, sent: string | null = null) => {
    const id = crypto.randomUUID();
    await db.query(
      `insert into quotes (workspace_id,id,opportunity_id,name,amount,currency,created_at)
       values ($1,$2,$3,'Bicycle',100,'GBP',$4)`,
      [home, id, opportunity, at],
    );
    if (sent)
      await db.query(
        `insert into orders (workspace_id,ref,quote_id,status,sent_at)
         values ($1,$2::uuid::text,$2::uuid,'awaiting',$3)`,
        [home, id, sent],
      );
  };
  const log = (action: string, subject: string, at: string, before?: string) =>
    db.query(
      `insert into tenant_audit (workspace_id,id,actor,action,subject,occurred_at,detail)
       values ($1,$2,'seller',$3,$4,$5,$6)`,
      [
        home,
        crypto.randomUUID(),
        action,
        subject,
        at,
        JSON.stringify(before ? { before: { stage: before } } : {}),
      ],
    );
  return { db, home, deal, quote, log };
}

test('PH-D3 · a business that sold before this keeps its deals, each in the stage of its kind', async () => {
  const { db, home, deal } = await older();
  try {
    const kinds = [
      'New',
      'Interested',
      'Offer sent',
      'Awaiting payment',
      'Paid',
      'Active',
      'Fulfilled',
      'Lost',
    ];
    for (const kind of kinds) await deal(kind);
    const read = async (columns: string) =>
      (await db.query(`select ${columns} from opportunities order by id`)).rows;
    const kept = 'id,conversation_id,name,stage,lost_reason,created_at,sales_owner';
    const before = await read(kept);
    const heard = async () => (await db.query('select count(*)::int total from jobs')).rows;
    const jobs = await heard();

    await db.transaction(migrate);
    expect(await read(kept)).toEqual(before);
    expect(await heard()).toEqual(jobs);
    const { rows } = await db.query<{ stage: string; kind: string; workspace_id: string }>(
      `select p.stage,s.kind,s.workspace_id from opportunities p
       join sales_stages s on (s.workspace_id,s.id)=(p.workspace_id,p.stage_id)`,
    );
    expect(rows.map(({ stage }) => stage).sort()).toEqual([...kinds].sort());
    expect(rows.every(({ stage, kind, workspace_id }) => stage === kind && workspace_id === home)).toBe(true);
    // The same names and the same ids that a business starting today gets.
    const ids = async (workspace: string) =>
      (
        await db.query(
          'select kind,name_en,position from sales_stages where workspace_id=$1 order by position',
          [workspace],
        )
      ).rows;
    const fresh = crypto.randomUUID();
    await db.query("insert into workspaces (id,name,locale,currency) values ($1,'New','ar','GBP')", [fresh]);
    expect(await ids(home)).toEqual(await ids(fresh));
    const { rows: tables } = await db.query<{ relname: string }>(
      `select relname from pg_class where relname in
         ('workspaces','opportunities','sales_stages','quotes','orders','tenant_audit')
       and not (relrowsecurity and relforcerowsecurity)`,
    );
    expect(tables).toEqual([]);
  } finally {
    await db.close();
  }
});

test('PH-R7 · deals from before this are judged by their offers, their history and where they stand', async () => {
  const { db, deal, quote, log } = await older();
  try {
    const expected = new Map<string, string | null>();
    expected.set(await deal('New'), null);
    expected.set(await deal('Lost'), null);

    const sent = await deal('Awaiting payment');
    await quote(sent, '2026-01-03', '2026-01-04');
    expected.set(sent, '2026-01-04');

    const drafted = await deal('Lost');
    await quote(drafted, '2026-01-05');
    expected.set(drafted, '2026-01-05');

    // Nothing says when, so the day it began is the only honest date.
    expected.set(await deal('Interested'), '2026-01-01');

    const refused = await deal('Lost');
    await log('opportunity.Interested', refused, '2026-01-06', 'New');
    await log('opportunity.Lost', refused, '2026-01-08', 'Interested');
    expected.set(refused, '2026-01-06');

    const slipped = await deal('New');
    await log('opportunity.Interested', slipped, '2026-01-06T10:00:00Z', 'New');
    await log('opportunity.undone', slipped, '2026-01-06T10:01:00Z', 'Interested');
    expected.set(slipped, null);

    const returned = await deal('New');
    await log('opportunity.New', returned, '2026-01-09', 'Offer sent');
    expected.set(returned, '2026-01-09');

    await db.transaction(migrate);
    const { rows } = await db.query<{ id: string; day: string | null }>(
      "select id,to_char(qualified_at at time zone 'UTC','YYYY-MM-DD') \"day\" from opportunities",
    );
    expect(new Map(rows.map(({ id, day }) => [id, day]))).toEqual(expected);
  } finally {
    await db.close();
  }
});
