import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { migrate } from '../src/migrations';

test('PH-S9 · a business that was at work before keeps its own times, and its old chats raise no alarm', async () => {
  const db = await PGlite.create();
  try {
    await db.exec('create table schema_migrations (id text primary key)');
    // A server that already runs the later scripts gets this one after them, and with it the one that builds on it.
    const late = ['085-reply-times.sql', '146-erased-chats-wait-for-nobody.sql'];
    for (const name of readdirSync('migrations')
      .filter((file) => /^\d{3}-.+\.sql$/.test(file) && !late.includes(file))
      .sort()) {
      await db.exec(readFileSync(`migrations/${name}`, 'utf8'));
      await db.query('insert into schema_migrations values ($1)', [name.slice(0, -4)]);
    }
    const [home, contact, chat] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    const create = (id: string) =>
      db.query("insert into workspaces (id,name,locale,currency) values ($1,'Shop','en','GBP')", [id]);
    await create(home);
    await db.query("insert into contacts (workspace_id,id,name) values ($1,$2,'Customer')", [home, contact]);
    await db.query(
      "insert into conversations (workspace_id,id,contact_id,channel) values ($1,$2,$3,'Inbox')",
      [home, chat, contact],
    );
    await db.query(
      `insert into messages (workspace_id,id,conversation_id,direction,text,created_at)
       values ($1,gen_random_uuid(),$2,'incoming','Hello','2026-01-05T10:00:00Z')`,
      [home, chat],
    );
    await db.exec(
      "update inbox_escalations set warned_at='2026-01-05T10:05:00Z',escalated_at='2026-01-05T10:10:00Z',due_at=null",
    );
    // Two replies are written and have not left. The earlier app had stopped the clock of both.
    const [leaving, forgotten] = [crypto.randomUUID(), crypto.randomUUID()];
    for (const [id, days] of [
      [leaving, 0],
      [forgotten, 9],
    ] as const) {
      await db.query(
        "insert into conversations (workspace_id,id,contact_id,channel) values ($1,$2,$3,'Inbox')",
        [home, id, contact],
      );
      for (const [direction, state, minutes] of [
        ['incoming', null, 2],
        ['outgoing', 'unsure', 1],
      ] as const)
        await db.query(
          `insert into messages (workspace_id,id,conversation_id,direction,text,state,created_at) values
           ($1,gen_random_uuid(),$2,$3,'Hello',$4,now()-make_interval(days=>$5,mins=>$6))`,
          [home, id, direction, state, days, minutes],
        );
    }
    expect((await db.query('select 1 from inbox_escalations')).rows).toHaveLength(1);
    await db.transaction(migrate);

    const later = crypto.randomUUID();
    await create(later);
    const { rows } = await db.query<{ id: string; warn: number; target: number }>(
      `select id,(escalation_policy->>'warningMinutes')::int warn,(escalation_policy->>'escalationMinutes')::int target
       from workspaces`,
    );
    expect(Object.fromEntries(rows.map(({ id, warn, target }) => [id, [warn, target]]))).toEqual({
      [home]: [5, 10],
      [later]: [3, 5],
    });
    const { rows: due } = await db.query("select * from due_inbox_escalations('infinity')");
    // The reply of today may still fail, and the customer would wait unnoticed.
    expect(due).toEqual([{ workspace_id: home, conversation_id: leaving }]);
    // The settings it changes from now on are kept, and only when they bear on a wait.
    const change = (part: object) =>
      db.query('update workspaces set escalation_policy=escalation_policy||$2::jsonb where id=$1', [
        home,
        JSON.stringify(part),
      ]);
    await change({ warningMinutes: 4, reassign: true });
    await change({ escalationMinutes: 8 });
    const { rows: kept } = await db.query(
      "select workspace_id,time_zone,policy->'escalationMinutes' target from reply_policies",
    );
    expect(kept).toEqual([{ workspace_id: home, time_zone: 'UTC', target: 10 }]);
  } finally {
    await db.close();
  }
});
