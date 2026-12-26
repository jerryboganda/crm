import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { becomeKeeper } from './table-keeper';
import { migrate } from '../src/migrations';

const files = readdirSync('migrations')
  .filter((file) => /^\d{3}-.+\.sql$/.test(file))
  .sort();
async function apply(db: PGlite, names: string[]) {
  for (const name of names) {
    await db.exec(readFileSync(`migrations/${name}`, 'utf8'));
    await db.query('insert into schema_migrations values ($1)', [name.slice(0, -4)]);
  }
}

/** A business that had deals and tasks before these had a source, a pace and a history, in a database of its own. */
async function older() {
  const db = await PGlite.create();
  await db.exec('create table schema_migrations (id text primary key)');
  await apply(
    db,
    files.filter((file) => file < '060'),
  );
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
  const add = async (table: string, values: Record<string, unknown>) => {
    const names = Object.keys(values);
    await db.query(
      `insert into ${table} (workspace_id,${names}) values ($1,${names.map((_, index) => `$${index + 2}`)})`,
      [home, ...Object.values(values)],
    );
  };
  const deal = async (created_at: string, stage = 'New') => {
    const id = crypto.randomUUID();
    await add('opportunities', { id, conversation_id: chat, name: 'Deal', stage, created_at });
    return id;
  };
  const visit = async (occurred_at: string, source: string) => {
    const id = crypto.randomUUID();
    await add('touches', { id, conversation_id: chat, source, evidence: 'link', occurred_at });
    return id;
  };
  const log = (action: string, subject: string, occurred_at: string, detail: object = {}) =>
    add('tenant_audit', {
      id: crypto.randomUUID(),
      actor: 'seller',
      action,
      subject,
      occurred_at,
      detail: JSON.stringify(detail),
    });
  return { db, home, chat, contact, add, deal, visit, log };
}

async function upgrade(db: PGlite) {
  await becomeKeeper(db);
  await apply(
    db,
    files.filter((file) => file.startsWith('06')),
  );
  await db.exec('reset role');
  await db.transaction(migrate);
}

test('PH-D2 and PH-B05c · deals from before this get their visit, the age of their stage and where they were lost', async () => {
  const { db, deal, visit, log, add } = await older();
  try {
    const [first, second] = [await visit('2026-02-01', 'facebook'), await visit('2026-03-01', 'google')];
    const expected = new Map<string, [string, string]>();
    // Before any visit the first one is the best guess, and between two the last one that had happened.
    expected.set(await deal('2026-01-01'), [first, '2026-01-01']);
    expected.set(await deal('2026-02-10'), [first, '2026-02-10']);
    expected.set(await deal('2026-03-10'), [second, '2026-03-10']);

    const moved = await deal('2026-02-10', 'Interested');
    await log('opportunity.Interested', moved, '2026-02-20', { before: { stage: 'New' } });
    expected.set(moved, [first, '2026-02-20']);

    const slipped = await deal('2026-02-10');
    await log('opportunity.Interested', slipped, '2026-02-21T10:00:00Z', { before: { stage: 'New' } });
    await log('opportunity.undone', slipped, '2026-02-21T10:01:00Z');
    expected.set(slipped, [first, '2026-02-10']);

    const sent = await deal('2026-02-10', 'Awaiting payment');
    const quote = crypto.randomUUID();
    await add('quotes', {
      id: quote,
      opportunity_id: sent,
      name: 'Bicycle',
      amount: 100,
      currency: 'GBP',
      created_at: '2026-02-11',
    });
    await add('orders', { ref: quote, quote_id: quote, status: 'awaiting', sent_at: '2026-02-12' });
    expected.set(sent, [first, '2026-02-12']);

    const lose = async (at: string, before?: object) => {
      const id = await deal('2026-02-10');
      await add('opportunity_losses', {
        id: crypto.randomUUID(),
        opportunity_id: id,
        reason: 'price',
        actor_id: 'seller',
        lost_at: at,
      });
      await log('opportunity.Lost', id, at, before && { before });
      expected.set(id, [first, at]);
      return id;
    };
    const { rows: jobs } = await db.query('select count(*) total from jobs');
    const known = await lose('2026-02-25', { stage: 'Interested' });
    const silent = await lose('2026-02-26');

    await upgrade(db);
    const { rows } = await db.query<{ id: string; source: string; day: string }>(
      `select id,source_touch_id source,to_char(stage_changed_at at time zone 'UTC','YYYY-MM-DD') "day" from opportunities`,
    );
    expect(new Map(rows.map(({ id, source, day }) => [id, [source, day]]))).toEqual(expected);
    const { rows: losses } = await db.query<{ opportunity_id: string; kind: string | null }>(
      `select l.opportunity_id,s.kind from opportunity_losses l left join sales_stages s on (s.workspace_id,s.id)=(l.workspace_id,l.stage_id)`,
    );
    expect(new Map(losses.map(({ opportunity_id, kind }) => [opportunity_id, kind]))).toEqual(
      new Map([
        [known, 'Interested'],
        [silent, null],
      ]),
    );
    expect((await db.query('select count(*) total from jobs')).rows).toEqual(jobs);
  } finally {
    await db.close();
  }
});

test('PH-D8 · tasks from before this keep their deal and person, and say who finished them and when', async () => {
  const { db, deal, add, log } = await older();
  try {
    const about = await deal('2026-02-10');
    const task = async (status: string) => {
      const id = crypto.randomUUID();
      await add('tasks', {
        id,
        opportunity_id: about,
        owner_id: 'seller',
        due_at: '2026-02-12',
        note: 'Call',
        status,
      });
      return id;
    };
    const [open, done, forgotten] = [await task('scheduled'), await task('done'), await task('done')];
    await log('task.completed', done, '2026-02-12T09:00:00Z');
    await upgrade(db);
    const { rows } = await db.query<{ id: string }>(
      `select id,opportunity_id,owner_id,status,outcome,closed_by,to_char(closed_at at time zone 'UTC','YYYY-MM-DD') "day" from tasks`,
    );
    const kept = { opportunity_id: about, owner_id: 'seller', outcome: null };
    const byId = (id: string) => rows.find((row) => row.id === id);
    expect(byId(open)).toMatchObject({ ...kept, status: 'scheduled', closed_by: null, day: null });
    expect(byId(done)).toMatchObject({ ...kept, status: 'done', closed_by: 'seller', day: '2026-02-12' });
    expect(byId(forgotten)).toMatchObject({ ...kept, status: 'done', closed_by: null, day: null });
    const { rows: open_tables } = await db.query(
      `select relname from pg_class where relname in ('tasks','task_changes','opportunities','opportunity_losses',
         'touches','quotes','orders','sales_stages','tenant_audit','memberships') and not (relrowsecurity and relforcerowsecurity)`,
    );
    expect(open_tables).toEqual([]);
  } finally {
    await db.close();
  }
});

test('PH-B05c · losses from before this stay with whoever had the deal on that day', async () => {
  const { db, home, chat, contact, add, deal, log } = await older();
  try {
    await db.exec(`insert into "user" (id,name,email,"createdAt","updatedAt")
      values ('second','Second','second@example.test',now(),now())`);
    await db.query(
      "insert into memberships (workspace_id,user_id,role,name) values ($1,'second','agent','Second')",
      [home],
    );
    // The seller had the chat until March, and the second one has it now.
    await db.query("update conversations set assignee='second' where id=$1", [chat]);
    await add('conversation_transfers', {
      conversation_id: chat,
      to_user: 'seller',
      cause: 'taken',
      at: '2026-02-01',
    });
    await add('conversation_transfers', {
      conversation_id: chat,
      from_user: 'seller',
      to_user: 'second',
      cause: 'routed',
      at: '2026-03-01',
    });
    const lose = async (at: string, owner: string | null = null) => {
      const id = await deal('2026-02-10');
      await db.query('update opportunities set sales_owner=$2 where id=$1', [id, owner]);
      await add('opportunity_losses', {
        id: crypto.randomUUID(),
        opportunity_id: id,
        reason: 'price',
        actor_id: 'seller',
        lost_at: at,
      });
      return id;
    };
    const early = await lose('2026-02-20');
    const late = await lose('2026-03-20');
    const credited = await lose('2026-02-20', 'second');
    // Reopened and only then given to somebody else.
    const given = await lose('2026-02-20', 'second');
    await log('opportunity.owner', given, '2026-02-25', {
      before: { owner: 'seller' },
      after: { owner: 'second' },
    });
    const queue = crypto.randomUUID();
    await add('conversations', { id: queue, contact_id: contact, channel: 'Inbox' });
    const nobody = await lose('2026-02-20');
    await db.query('update opportunities set conversation_id=$2 where id=$1', [nobody, queue]);
    // Nobody had this one when it was lost. It was reopened and given to somebody after that.
    const later = await lose('2026-02-20', 'second');
    await db.query('update opportunities set conversation_id=$2 where id=$1', [later, queue]);
    await log('opportunity.owner', later, '2026-02-25', {
      before: { owner: null },
      after: { owner: 'second' },
    });
    // These chats waited for anybody on the day of the loss, before their first holder or between two.
    const waiting = async (moves: [from: string | null, to: string | null, at: string][]) => {
      const id = crypto.randomUUID();
      await add('conversations', { id, contact_id: contact, channel: 'Inbox', assignee: 'second' });
      for (const [from_user, to_user, at] of moves)
        await add('conversation_transfers', { conversation_id: id, from_user, to_user, cause: 'taken', at });
      const lost = await lose('2026-02-20');
      await db.query('update opportunities set conversation_id=$2 where id=$1', [lost, id]);
      return lost;
    };
    const before = await waiting([[null, 'second', '2026-03-01']]);
    const between = await waiting([
      [null, 'seller', '2026-02-01'],
      ['seller', null, '2026-02-10'],
      [null, 'second', '2026-03-01'],
    ]);
    // The log of moves began after this loss, and its first line says only who had the chat by then.
    const carried = await lose('2026-02-20');
    const old = crypto.randomUUID();
    await add('conversations', { id: old, contact_id: contact, channel: 'Inbox', assignee: 'second' });
    await add('conversation_transfers', {
      conversation_id: old,
      to_user: 'seller',
      cause: 'carried_over',
      at: '2026-03-01',
    });
    await db.query('update opportunities set conversation_id=$2 where id=$1', [carried, old]);

    await upgrade(db);
    const { rows } = await db.query<{ opportunity_id: string; owner_id: string | null }>(
      'select opportunity_id,owner_id from opportunity_losses',
    );
    expect(new Map(rows.map(({ opportunity_id, owner_id }) => [opportunity_id, owner_id]))).toEqual(
      new Map([
        [early, 'seller'],
        [late, 'second'],
        [credited, 'second'],
        [given, 'seller'],
        [nobody, null],
        [later, null],
        [before, null],
        [between, null],
        [carried, 'seller'],
      ]),
    );
  } finally {
    await db.close();
  }
});
