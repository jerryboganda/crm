import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { migrate } from '../src/migrations';

test('PH-S9 · a business that was at work before keeps its own times, and its old chats raise no alarm', async () => {
  const db = await PGlite.create();
  try {
    await db.exec('create table schema_migrations (id text primary key)');
    // A server that already runs the later scripts gets this one after them.
    for (const name of readdirSync('migrations')
      .filter((file) => /^\d{3}-.+\.sql$/.test(file) && file !== '085-reply-times.sql')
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
    const { rows: due } = await db.query("select * from due_inbox_escalations('2027-01-01')");
    expect(due).toEqual([]);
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
