import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { migrate } from '../src/migrations';

test('PH-S7 · a business that was at work before the log keeps each chat with whoever has it', async () => {
  const db = await PGlite.create();
  try {
    await db.exec('create table schema_migrations (id text primary key)');
    for (const name of readdirSync('migrations')
      .filter((file) => /^\d{3}-.+\.sql$/.test(file) && file < '056')
      .sort()) {
      await db.exec(readFileSync(`migrations/${name}`, 'utf8'));
      await db.query('insert into schema_migrations values ($1)', [name.slice(0, -4)]);
    }
    const [home, contact, team] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
    await db.query("insert into workspaces (id,name,locale,currency) values ($1,'Older','en','GBP')", [home]);
    await db.exec(`insert into "user" (id,name,email,"createdAt","updatedAt")
      values ('rana','Rana','rana@example.test',now(),now())`);
    await db.query(
      "insert into memberships (workspace_id,user_id,role,name) values ($1,'rana','owner','Rana')",
      [home],
    );
    await db.query("insert into teams (workspace_id,id,name) values ($1,$2,'Repairs')", [home, team]);
    await db.query("insert into contacts (workspace_id,id,name) values ($1,$2,'Customer')", [home, contact]);
    const chat = async (channel: string, assignee: string | null, assigned: string | null = null) => {
      const id = crypto.randomUUID();
      await db.query(
        `insert into conversations (workspace_id,id,contact_id,channel,assignee,assigned_at,team_id,created_at)
         values ($1,$2,$3,$4,$5,$6,$7,'2026-01-01')`,
        [home, id, contact, channel, assignee, assigned, team],
      );
      return id;
    };
    const log = (subject: string, at: string, detail: object | null) =>
      db.query(
        `insert into tenant_audit (workspace_id,id,actor,action,subject,occurred_at,detail)
         values ($1,gen_random_uuid(),'rana','conversation.assigned',$2,$3,$4)`,
        [home, subject, at, detail && JSON.stringify(detail)],
      );
    const given = await chat('Given', 'rana', '2026-01-03');
    const logged = await chat('Logged', 'rana');
    await log(logged, '2026-01-02', null);
    const born = await chat('Born with an owner', 'rana');
    const back = await chat('Back in the queue', null);
    await log(back, '2026-01-02', { before: { assignee: null }, after: { assignee: 'rana' } });
    await log(back, '2026-01-04', { before: { assignee: 'rana' }, after: { assignee: null } });
    const unclear = await chat('Somebody had it', null);
    await log(unclear, '2026-01-02', null);
    await chat('Never taken', null);

    await db.transaction(migrate);
    const { rows } = await db.query<{ conversation_id: string; day: string }>(
      `select conversation_id,to_user,to_team,from_user,by_user,cause,note_id,
         case when at>now()-interval '1 day' then 'upgrade' else to_char(at at time zone 'UTC','YYYY-MM-DD') end "day"
       from conversation_transfers`,
    );
    const row = { to_team: team, from_user: null, by_user: null, cause: 'carried_over', note_id: null };
    const byChat = (one: { conversation_id: string }, other: { conversation_id: string }) =>
      one.conversation_id.localeCompare(other.conversation_id);
    expect(rows.sort(byChat)).toEqual(
      [
        { conversation_id: given, to_user: 'rana', day: '2026-01-03' },
        { conversation_id: logged, to_user: 'rana', day: '2026-01-02' },
        { conversation_id: born, to_user: 'rana', day: '2026-01-01' },
        { conversation_id: back, to_user: null, day: '2026-01-04' },
        // Nothing says when it came back, so the queue begins to count now and not at a guess.
        { conversation_id: unclear, to_user: null, day: 'upgrade' },
      ]
        .map((one) => ({ ...row, ...one }))
        .sort(byChat),
    );
    const { rows: open } = await db.query(
      `select relname from pg_class where relname in ('conversations','tenant_audit','conversation_transfers')
       and not (relrowsecurity and relforcerowsecurity)`,
    );
    expect(open).toEqual([]);
  } finally {
    await db.close();
  }
});
