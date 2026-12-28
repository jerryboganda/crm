import { expect, test } from '@playwright/test';
import { poolFor, pgTransaction, openPostgres, poolRunner } from '../src/postgres';
import { Client } from 'pg';
import { act, sell, shop } from './commerce';
import { asOwner, person, type User } from './people';
import { membership } from '../src/access';
import { readAttendance } from '../src/attendance';
import { scoped, type Transaction } from '../src/db';
import { stretchesOf } from '../src/handling';
import { follow, type LiveUpdate } from '../src/live';
import { actCase, caseAction, caseCategories } from '../src/cases';
import { forgetCustomer } from '../src/care';
import { checkOrder } from '../src/orders';
import { deliverInboxEscalations, deliverStaffReminders } from '../src/reminders';
import { actWorkspace, readWorkspace } from '../src/workspace';
import { actReview, reviewAction } from '../src/ai/reviews';
import { salesStages, stageAction } from '../src/stages';
import { migratePostgres } from '../scripts/migrate-postgres.mjs';
import { leave, leaveLinks } from '../src/unsubscribe';
import { waitsOf } from '../src/waits';
import { whole } from './whole';

test('S1.05 and S1.06 · PostgreSQL rejects cross-workspace ownership and clears a reused connection after rollback', async ({
  request,
}) => {
  const runtimeUrl = process.env.CRM_TEST_DATABASE_URL!;
  const identityUrl = process.env.CRM_TEST_AUTH_DATABASE_URL!;
  expect(await (await request.get('/api/health')).json()).toEqual({
    status: 'ready',
    mode: 'postgres',
  });
  await expect(openPostgres(identityUrl, runtimeUrl)).rejects.toThrow('restricted');
  const runtime = poolFor(runtimeUrl, 1);
  const identity = poolFor(identityUrl, 1);
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  const setWorkspace = "select set_config('crm.workspace', $1, true)";
  const rows = 'select name from workspaces where id = any($1::uuid[])';
  try {
    await expect(runtime.query('select id from "user"')).rejects.toMatchObject({ code: '42501' });
    await expect(identity.query('select id from products')).rejects.toMatchObject({ code: '42501' });
    await expect(runtime.query('set role crm_identity')).rejects.toMatchObject({ code: '42501' });
    const pid = (await runtime.query('select pg_backend_pid() pid')).rows[0].pid;
    for (const [id, name] of [
      [first, 'Synthetic one'],
      [second, 'Synthetic two'],
    ]) {
      await pgTransaction(runtime, async (tx) => {
        await tx.query(setWorkspace, [id]);
        await tx.query("insert into workspaces (id,name,locale,currency) values ($1,$2,'en','GBP')", [
          id,
          name,
        ]);
        expect((await tx.query(rows, [[first, second]])).rows).toEqual([{ name }]);
      });
    }
    await expect(
      pgTransaction(runtime, async (tx) => {
        await tx.query(setWorkspace, [first]);
        await tx.query(
          "insert into products (workspace_id,id,sku,name,amount,currency) values ($1,$2,'INVALID','Wrong tenant',100,'GBP')",
          [second, crypto.randomUUID()],
        );
      }),
    ).rejects.toMatchObject({ code: '42501' });
    expect((await runtime.query('select pg_backend_pid() pid')).rows[0].pid).toBe(pid);
    expect((await runtime.query(rows, [[first, second]])).rows).toEqual([]);
    expect((await runtime.query('select id from products')).rows).toEqual([]);
  } finally {
    await Promise.all([runtime.end(), identity.end()]);
  }
});

test('PH-H2 · a connection that keeps its query plans still shows each business only its own rows', async () => {
  const runtime = poolFor(process.env.CRM_TEST_DATABASE_URL!, 1);
  const shops = [crypto.randomUUID(), crypto.randomUUID()];
  const enter = (tx: Transaction, id: string) =>
    tx.query("select set_config('crm.workspace', $1, true)", [id]);
  try {
    for (const id of shops)
      await pgTransaction(runtime, async (tx) => {
        await enter(tx, id);
        await tx.query("insert into workspaces (id,name,locale,currency) values ($1,$2,'en','GBP')", [
          id,
          id,
        ]);
      });
    // By itself PostgreSQL keeps a plan only where that looks cheaper.
    await runtime.query('set plan_cache_mode=force_generic_plan');
    const seen = [];
    for (let turn = 0; turn < 8; turn++)
      seen.push(
        await pgTransaction(
          runtime,
          async (tx) => {
            await enter(tx, shops[turn % 2]);
            return (await tx.query('select name from workspaces where id=any($1::uuid[])', [shops])).rows;
          },
          true,
        ),
      );
    expect(seen).toEqual(seen.map((_, turn) => [{ name: shops[turn % 2] }]));
    const { rows } = await runtime.query(
      "select generic_plans::int kept from pg_prepared_statements where statement like 'select name from workspaces%'",
    );
    expect(rows).toEqual([{ kept: expect.any(Number) }]);
    expect(rows[0].kept).toBeGreaterThan(0);
  } finally {
    await runtime.end();
  }
});

test('PH-H2 · a table that an upgrade changes stops a kept query once, not until the next restart', async () => {
  const owner = poolFor(process.env.CRM_TEST_OWNER_URL!, 1);
  const runtime = poolFor(process.env.CRM_TEST_DATABASE_URL!, 1);
  const read = () =>
    pgTransaction(runtime, async (tx) => (await tx.query('select size from kept_example')).rows, true);
  try {
    await owner.query('create table kept_example as select 7 size');
    await owner.query('grant select on kept_example to crm_runtime');
    expect(await read()).toEqual([{ size: 7 }]);
    await owner.query('alter table kept_example alter size type text');
    await expect(read()).rejects.toMatchObject({ code: '0A000' });
    expect(await read()).toEqual([{ size: '7' }]);
  } finally {
    await owner.query('drop table if exists kept_example');
    await Promise.all([owner.end(), runtime.end()]);
  }
});

test('3.03 · a warning reaches the assigned agent before the manager can reassign the unanswered conversation', async ({
  page,
  playwright,
}) => {
  const request = page.request;
  const origin = process.env.CRM_TEST_ORIGIN!;
  const agent = await playwright.request.newContext({ baseURL: origin });
  const manager = await playwright.request.newContext({ baseURL: origin });
  const pool = poolFor(process.env.CRM_TEST_DATABASE_URL!, 2);
  const signUp = async (client: typeof request, role: string) => {
    const email = `escalation-${role}@example.test`;
    const response = await client.post('/api/auth/sign-up/email', {
      headers: { origin },
      data: { email, name: role, password: 'a-long-haul-test-password' },
    });
    expect(response.ok()).toBeTruthy();
    return { email, id: (await response.json()).user.id as string };
  };
  try {
    const owner = await signUp(request, 'owner');
    const create = await request.post('/api/workspace', {
      headers: { origin },
      data: {
        action: 'create',
        name: 'Business hours test',
        template: 'blank',
        locale: 'en',
        currency: 'GBP',
        timeZone: 'America/New_York',
      },
    });
    expect(create.ok()).toBeTruthy();
    const { id: workspace } = await create.json();
    const headers = { origin, 'x-workspace': workspace };
    const write = (client: typeof request, data: object) => client.post('/api/workspace', { headers, data });
    const state = async (client: typeof request) => {
      const response = await client.get('/api/workspace', { headers });
      expect(response.ok()).toBeTruthy();
      return response.json();
    };
    const invite = async (client: typeof request, role: 'agent' | 'manager') => {
      const user = await signUp(client, role);
      const invitation = await write(request, { action: 'invite', role, email: user.email });
      expect(invitation.ok()).toBeTruthy();
      const token = new URL((await invitation.json()).url).hash.split('.')[1];
      expect((await write(client, { action: 'join', token })).ok()).toBeTruthy();
      return user.id;
    };
    const agentId = await invite(agent, 'agent');
    await invite(manager, 'manager');
    const hours = [1, 2, 3, 4, 5].map((day) => ({ day, opens: '09:00', closes: '17:00' }));
    const policy = { hours, holidays: ['2026-03-09'], warningMinutes: 5, escalationMinutes: 10 };
    expect((await write(manager, { action: 'escalation-policy', policy })).status()).toBe(403);
    expect(
      (await write(request, { action: 'escalation-policy', policy: { ...policy, hours: [] } })).status(),
    ).toBe(400);
    await page.goto('/settings/hours');
    await page.getByLabel('Day', { exact: true }).fill('2026-03-09');
    await page.getByRole('button', { name: 'Add a holiday' }).click();
    // A new business starts with shorter times than this story needs.
    await page.getByLabel('Warn after (working minutes)').fill('5');
    await page.getByLabel('Reply target (working minutes)').fill('10');
    await page.getByRole('button', { name: 'Save hours and escalations' }).click();
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    expect((await state(request)).escalationPolicy).toEqual(policy);

    const conversation = crypto.randomUUID();
    const lastMessage = crypto.randomUUID();
    const answered = crypto.randomUUID();
    const answeredMessage = crypto.randomUUID();
    await pgTransaction(pool, async (tx) => {
      await tx.query("select set_config('crm.workspace',$1,true)", [workspace]);
      await tx.query(
        `insert into contacts (workspace_id,id,name)
         values ($1,$2,'Synthetic enquiry'),($1,$3,'Answered in time')`,
        [workspace, conversation, answered],
      );
      await tx.query(
        `insert into conversations (workspace_id,id,contact_id,channel,assignee)
         values ($1,$2,$2,'web',$3),($1,$4,$4,'web',$3)`,
        [workspace, conversation, agentId, answered],
      );
      await tx.query(
        `insert into messages (workspace_id,id,conversation_id,direction,text,created_at) values
         ($1,$2,$3,'incoming','First question','2026-03-06T21:58:00Z'),
         ($1,$4,$3,'incoming','Additional detail','2026-03-10T13:00:00Z'),
         ($1,$5,$6,'incoming','Another question','2026-03-06T21:58:00Z')`,
        [workspace, crypto.randomUUID(), conversation, lastMessage, answeredMessage, answered],
      );
    });
    const runAt = (value: string) => deliverInboxEscalations(poolRunner(pool), new Date(value));
    expect(await runAt('2026-03-10T13:02:59Z')).toBe(0);
    expect((await state(agent)).escalationAlerts).toEqual([]);
    const warning = '2026-03-10T13:03:00.000Z';
    const times = await Promise.all([runAt(warning), runAt(warning)]);
    expect(times[0] + times[1]).toBe(2);
    expect((await state(agent)).escalationAlerts).toEqual(
      expect.arrayContaining([
        { conversation_id: conversation, name: 'Synthetic enquiry', kind: 'warning', alerted_at: warning },
        { conversation_id: answered, name: 'Answered in time', kind: 'warning', alerted_at: warning },
      ]),
    );
    expect((await state(manager)).escalationAlerts).toEqual([]);
    expect(
      (
        await write(agent, {
          action: 'reply',
          conversation: answered,
          lastMessage: answeredMessage,
          request: crypto.randomUUID(),
          text: 'Here is the answer.',
        })
      ).ok(),
    ).toBeTruthy();
    const note = await write(agent, {
      action: 'reply',
      conversation,
      lastMessage,
      private: true,
      request: crypto.randomUUID(),
      text: 'Internal note',
    });
    expect(note.ok()).toBeTruthy();
    expect(await runAt('2026-03-10T13:07:59Z')).toBe(0);
    const escalation = '2026-03-10T13:08:00.000Z';
    expect(await runAt(escalation)).toBe(1);
    expect(await runAt(escalation)).toBe(0);
    expect((await state(manager)).escalationAlerts).toEqual([
      {
        conversation_id: conversation,
        name: 'Synthetic enquiry',
        kind: 'escalation',
        alerted_at: escalation,
      },
    ]);
    await page.goto('/today');
    const escalations = page.getByRole('region', { name: 'Unanswered conversations' });
    await expect(escalations.getByText('Escalated to manager')).toBeVisible();
    await escalations.getByRole('link', { name: /Synthetic enquiry/ }).click();
    await expect(page.getByRole('heading', { name: 'Synthetic enquiry' })).toBeVisible();
    const moved = await write(manager, {
      action: 'assign',
      conversation,
      member: owner.id,
      note: 'Better placed to help',
    });
    expect(moved.ok()).toBeTruthy();
    expect((await state(agent)).escalationAlerts).toEqual([]);
    const reply = await write(request, {
      action: 'reply',
      conversation,
      lastMessage: (await moved.json()).note,
      request: crypto.randomUUID(),
      text: 'We can help.',
    });
    expect(reply.ok()).toBeTruthy();
    expect((await state(manager)).escalationAlerts).toEqual([]);
  } finally {
    await Promise.all([pool.end(), agent.dispose(), manager.dispose()]);
  }
});

test('3.01 and 3.02 · a durable reminder alerts each workspace once, skips cancelled work and requeues a reschedule', async ({
  request,
}) => {
  const origin = process.env.CRM_TEST_ORIGIN!;
  const signed = await request.post('/api/auth/sign-up/email', {
    headers: { origin },
    data: {
      email: 'test-reminders@example.test',
      password: 'a-long-haul-test-password',
      name: 'Reminder owner',
    },
  });
  expect(signed.ok()).toBeTruthy();
  const actor = (await signed.json()).user.id as string;
  const runtime = poolFor(process.env.CRM_TEST_DATABASE_URL!, 1);
  const other = poolFor(process.env.CRM_TEST_DATABASE_URL!, 1);
  const sharedTask = crypto.randomUUID();
  const cancelledTask = crypto.randomUUID();
  async function setup(name: string) {
    const create = await request.post('/api/workspace', {
      headers: { origin },
      data: {
        action: 'create',
        name,
        template: 'retail',
        currency: 'GBP',
        locale: 'en',
      },
    });
    expect(create.ok()).toBeTruthy();
    const { id: workspace } = await create.json();
    const state = await whole(request, workspace);
    const deal = await request.post('/api/workspace', {
      headers: { origin, 'x-workspace': workspace },
      data: {
        action: 'opportunity',
        conversation: state.conversations[0].id,
        name: `Opportunity for ${name}`,
      },
    });
    expect(deal.ok()).toBeTruthy();
    const { id } = await deal.json();
    await pgTransaction(runtime, async (tx) => {
      await tx.query("select set_config('crm.workspace',$1,true)", [workspace]);
      await tx.query(
        `insert into tasks (workspace_id,id,opportunity_id,owner_id,due_at,note) values
        ($1,$2,$3,$4,now()-interval '1 hour','Due follow-up'),
        ($1,$5,$3,$4,now()-interval '1 hour','Cancelled follow-up')`,
        [workspace, sharedTask, id, actor, cancelledTask],
      );
      await tx.query("update tasks set status='cancelled' where id=$1", [cancelledTask]);
    });
    return workspace as string;
  }
  const state = async (workspace: string) =>
    (await whole(request, workspace)).tasks as { id: string; notified_at: string | null }[];
  try {
    const first = await setup('First reminder workspace');
    const second = await setup('Second reminder workspace');
    expect((await runtime.query('select task_id from reminder_jobs')).rows).toEqual([]);
    const alerts = async () => {
      const { rows } = await asOwner(
        'select workspace_id,notified_at from tasks where id=any($1::uuid[]) and notified_at is not null order by 1',
        [[sharedTask, cancelledTask]],
      );
      return rows as { workspace_id: string; notified_at: Date }[];
    };
    await Promise.all([deliverStaffReminders(poolRunner(runtime)), deliverStaffReminders(poolRunner(other))]);
    const sent = await alerts();
    expect(sent.map(({ workspace_id }) => workspace_id)).toEqual([first, second].sort());
    for (const workspace of [first, second]) {
      const tasks = await state(workspace);
      expect(tasks.find(({ id }) => id === sharedTask)?.notified_at).toEqual(expect.any(String));
      expect(tasks.find(({ id }) => id === cancelledTask)?.notified_at).toBeNull();
    }
    // Other specs add overdue tasks of their own meanwhile, so these look at this spec's tasks and not at a total.
    await deliverStaffReminders(poolRunner(runtime));
    expect(await alerts()).toEqual(sent);
    await pgTransaction(runtime, async (tx) => {
      await tx.query("select set_config('crm.workspace',$1,true)", [first]);
      await tx.query("update tasks set due_at=now()-interval '1 minute' where id=$1", [sharedTask]);
    });
    expect((await state(first)).find(({ id }) => id === sharedTask)?.notified_at).toBeNull();
    await deliverStaffReminders(poolRunner(runtime));
    const again = await alerts();
    const at = (rows: typeof sent, workspace: string) =>
      rows.find(({ workspace_id }) => workspace_id === workspace)?.notified_at;
    expect(at(again, first)!.getTime()).toBeGreaterThan(at(sent, first)!.getTime());
    expect(at(again, second)).toEqual(at(sent, second));
    await deliverStaffReminders(poolRunner(runtime));
    expect(await alerts()).toEqual(again);
  } finally {
    await Promise.all([runtime.end(), other.end()]);
  }
});

/** One chat that waits in the shared queue, with one message planned by a rule and one planned by hand. */
async function waitingChat(name: string) {
  const owner = await person(`${name} Owner`);
  const at = await shop(owner, `${name} shop`);
  const [manager, one, two] = [
    await person(`${name} Manager`),
    await person(`${name} One`),
    await person(`${name} Two`),
  ];
  await at.join(manager, 'manager');
  await at.join(one, 'agent');
  await at.join(two, 'agent');
  await act(owner, at.id, {
    action: 'assign',
    conversation: at.conversation,
    member: null,
    note: 'Better placed to help',
  });
  await at.query(
    `insert into outreach (workspace_id,workflow,conversation_id,send_key,anchor,text,due_at,first_due_at,created_by)
     select $1,w,$2,w,(select max(arrival) from messages where conversation_id=$2),'Is it still of interest?',now()+interval '1 day',now()+interval '1 day',
       case when w='manual' then $3::text end from unnest(array['unanswered','manual']) w`,
    [at.id, at.conversation, owner.id],
  );
  const held = async () =>
    (
      await at.query<{ assignee: string | null; waiting_since: Date }>(
        'select assignee,waiting_since from conversations where id=$1',
        [at.conversation],
      )
    )[0];
  const plans = async () =>
    Object.fromEntries(
      (
        await at.query<{ workflow: string; state: string; reason: string | null }>(
          'select workflow,state,reason from outreach',
        )
      ).map(({ workflow, state, reason }) => [workflow, reason ?? state]),
    );
  const moves = () =>
    at.query<{ actor: string; detail: object }>(
      "select actor,detail from tenant_audit where action in ('conversation.taken','conversation.assigned') order by occurred_at",
    );
  const refusals = () => at.query("select subject from tenant_audit where action='access.denied'");
  const transfers = () =>
    at.query<{ cause: string; from_user: string | null; to_user: string | null }>(
      'select cause,from_user,to_user from conversation_transfers order by at',
    );
  return { ...at, owner, manager, one, two, held, plans, moves, refusals, transfers };
}

/** Lets both calls reach the locked row on connections of their own, the first one first, before either can go on. */
async function race(
  id: string,
  calls: [() => Promise<unknown>, () => Promise<unknown>],
  lock = 'select 1 from conversations where id=$1 for update',
) {
  const holder = new Client({ connectionString: process.env.CRM_TEST_OWNER_URL });
  await holder.connect();
  try {
    await holder.query('begin');
    await holder.query(lock, [id]);
    const { pid } = (await holder.query('select pg_backend_pid() pid')).rows[0];
    const started: Promise<unknown>[] = [];
    for (const call of calls) {
      started.push(call());
      // Whoever fails is looked at below.
      started.at(-1)!.catch(() => {});
      await expect
        .poll(async () => {
          const { rows } = await asOwner(
            `with recursive waiting(pid) as (
             select pid from pg_stat_activity where $1::int=any(pg_blocking_pids(pid))
             union select a.pid from waiting w join pg_stat_activity a on w.pid=any(pg_blocking_pids(a.pid)))
           select count(*)::int count from waiting`,
            [pid],
          );
          return (rows[0] as { count: number }).count;
        })
        .toBe(started.length);
    }
    await holder.query('commit');
    return await Promise.allSettled(started);
  } finally {
    await holder.end();
  }
}
/** Does a part of its work, lets `call` run into it, and goes on. PostgreSQL ends one of the two when each waits for the other. */
async function crossing(
  { id }: { id: string },
  first: [string, unknown[]][],
  call: () => Promise<unknown>,
  then: [string, unknown[]][] = [],
) {
  const pool = poolFor(process.env.CRM_TEST_OWNER_URL!, 1);
  let called: Promise<unknown> = Promise.resolve();
  try {
    await pgTransaction(pool, async (tx) => {
      await tx.query("select set_config('crm.workspace',$1,true)", [id]);
      for (const [sql, values] of first) await tx.query(sql, values);
      const { pid } = (await tx.query<{ pid: number }>('select pg_backend_pid() pid')).rows[0];
      called = call();
      called.catch(() => {});
      await expect
        .poll(
          async () =>
            (await asOwner('select 1 from pg_stat_activity where $1::int=any(pg_blocking_pids(pid))', [pid]))
              .rows.length,
        )
        .toBe(1);
      for (const [sql, values] of then) await tx.query(sql, values);
    });
    return await called;
  } finally {
    await pool.end();
  }
}
/** Which of the two got through, and what the other one heard. */
function settled(results: PromiseSettledResult<unknown>[]) {
  expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  const winner = results.findIndex(({ status }) => status === 'fulfilled');
  return { winner, refused: (results[1 - winner] as PromiseRejectedResult).reason };
}

test('PH-C13 · two people take one chat at the same moment, one gets it and the other hears who', async () => {
  const at = await waitingChat('Take race');
  const before = await at.held();
  expect(before).toMatchObject({ assignee: null, waiting_since: expect.any(Date) });
  const people = [at.one, at.two];
  const take = (user: User) => () =>
    act(user, at.id, { action: 'take', conversation: at.conversation }) as Promise<unknown>;
  const logged = (await at.moves()).length;
  const { winner, refused } = settled(await race(at.conversation, [take(at.one), take(at.two)]));
  expect(refused).toMatchObject({
    status: 409,
    code: 'alreadyTaken',
    detail: { owner: people[winner].name },
  });
  expect(await at.held()).toEqual({ assignee: people[winner].id, waiting_since: before.waiting_since });
  expect(await at.plans()).toEqual({ unanswered: 'staffTook', manual: 'scheduled' });
  expect((await at.moves()).slice(logged)).toEqual([
    {
      actor: people[winner].id,
      detail: { before: { assignee: null }, after: { assignee: people[winner].id } },
    },
  ]);
  expect((await at.transfers()).at(-1)).toEqual({
    cause: 'taken',
    from_user: null,
    to_user: people[winner].id,
  });
  expect((await at.transfers()).filter(({ cause }) => cause === 'taken')).toHaveLength(1);
  expect(await at.refusals()).toEqual([]);
});

test('PH-S7 · the app adds to the log of transfers and can never change it, and the database wants the reason too', async () => {
  const at = await waitingChat('Transfer log');
  await act(at.one, at.id, { action: 'take', conversation: at.conversation });
  const written = await at.transfers();
  expect(written.map(({ cause }) => cause)).toEqual(['returned', 'taken']);
  await expect(at.query("update conversation_transfers set cause='routed'")).rejects.toThrow(
    /permission denied/,
  );
  await expect(at.query('delete from conversation_transfers')).rejects.toThrow(/permission denied/);
  await expect(
    at.query(
      `insert into conversation_transfers (workspace_id,conversation_id,from_user,to_user,by_user,cause)
       values ($1,$2,$3,$4,$3,'handed_over')`,
      [at.id, at.conversation, at.one.id, at.two.id],
    ),
  ).rejects.toThrow(/check constraint/);
  expect(await at.transfers()).toEqual(written);
});

test('PH-S6 PH-S7 · the waits of a whole business are split in seconds, whatever number of chats the planner expects', async () => {
  test.setTimeout(120_000);
  const owner = await person('Busy Owner');
  const at = await shop(owner, 'Busy shop');
  await asOwner(
    `insert into conversations (workspace_id,id,contact_id,channel,created_at)
     select $1,gen_random_uuid(),$2,'Inbox '||n,now()-interval '40 days' from generate_series(1,2000) n`,
    [at.id, at.contact],
  );
  for (let day = 6; day > 0; day--)
    await asOwner(
      `insert into messages (workspace_id,id,conversation_id,direction,text,created_at)
       select $1,gen_random_uuid(),id,$2,'Words',now()-make_interval(days=>$3::int)
       from conversations where workspace_id=$1 and channel<>'Inbox' and channel like 'Inbox %'`,
      [at.id, day % 2 ? 'outgoing' : 'incoming', day],
    );
  // The server does this by itself within a minute of so many changes. Before that, both reads take seconds longer.
  const watched = [
    'messages',
    'conversations',
    'conversation_transfers',
    'inbox_escalations',
    'tenant_audit',
  ];
  const { rows: kept } = await asOwner(
    `select relname from pg_class where relnamespace='public'::regnamespace and relname=any($1)
       and reloptions @> array['autovacuum_analyze_scale_factor=0','autovacuum_analyze_threshold=1000']`,
    [watched],
  );
  expect(kept).toHaveLength(watched.length);
  await asOwner(`analyze ${watched.join(',')}`);
  const from = new Date(Date.now() - 30 * 86_400_000);
  const quickly = <T>(read: (tx: Transaction) => Promise<T>) =>
    scoped(owner.id, at.id, async (tx) => {
      await membership(tx, at.id, owner.id);
      await tx.query("set local statement_timeout='4s'");
      return read(tx);
    });
  const found = await quickly((tx) => stretchesOf(tx, at.id, { from }));
  const days = found.filter(({ open, elapsed }) => !open && Math.abs(elapsed - 86_400) < 60);
  expect(days).toHaveLength(6000);
  const waits = await quickly((tx) => waitsOf(tx, at.id, { from }));
  expect(waits.filter(({ reply, elapsed }) => reply && Math.abs(elapsed - 86_400) < 60)).toHaveLength(6000);
});

test('PH-C13 · two supervisors hand on one chat at the same moment, only the first choice stands', async () => {
  const at = await waitingChat('Assign race');
  await act(at.owner, at.id, {
    action: 'assign',
    conversation: at.conversation,
    member: at.manager.id,
    note: 'Better placed to help',
  });
  const before = await at.held();
  const people = [at.one, at.two];
  const give = (user: User, member: User) => () =>
    act(user, at.id, {
      action: 'assign',
      conversation: at.conversation,
      member: member.id,
      owner: at.manager.id,
      note: 'Better placed to help',
    }) as Promise<unknown>;
  const logged = (await at.moves()).length;
  const { winner, refused } = settled(
    await race(at.conversation, [give(at.owner, at.one), give(at.manager, at.two)]),
  );
  expect(refused).toMatchObject({
    status: 409,
    code: 'alreadyTaken',
    detail: { owner: people[winner].name },
  });
  expect(await at.held()).toEqual({ assignee: people[winner].id, waiting_since: before.waiting_since });
  expect((await at.moves()).slice(logged)).toEqual([
    {
      actor: [at.owner, at.manager][winner].id,
      detail: {
        before: { assignee: at.manager.id },
        after: { assignee: people[winner].id },
        note: expect.any(String),
      },
    },
  ]);
  // The one who came too late left no line, and their reason went with them.
  expect((await at.transfers()).filter(({ cause }) => cause === 'handed_over')).toEqual([
    { cause: 'handed_over', from_user: at.manager.id, to_user: people[winner].id },
  ]);
  expect(
    await at.query("select 1 from messages where text='Better placed to help' and actor=$1", [
      [at.owner, at.manager][1 - winner].id,
    ]),
  ).toHaveLength(winner === 0 ? 0 : 1);
  const { rows } = await asOwner(
    "select user_id from notifications where conversation_id=$1 and kind='assigned' and read_at is null",
    [at.conversation],
  );
  expect(rows).toEqual([{ user_id: people[winner].id }]);
});

test('PH-H4 · two people answer one waiting customer at the same moment, one answer goes and nothing automatic follows', async () => {
  const at = await waitingChat('Reply race');
  const people = [at.one, at.two];
  const { latest } = await at.chat(at.owner);
  const answer = (user: User) => () =>
    act(user, at.id, {
      action: 'reply',
      conversation: at.conversation,
      text: `Hello from ${user.name}`,
      lastMessage: latest,
      request: crypto.randomUUID(),
    }) as Promise<unknown>;
  const { winner, refused } = settled(await race(at.conversation, [answer(at.one), answer(at.two)]));
  expect(refused).toMatchObject({
    status: 409,
    code: 'alreadyTaken',
    detail: { owner: people[winner].name },
  });
  expect((await at.held()).assignee).toBe(people[winner].id);
  expect(
    (await at.query<{ text: string }>("select text from messages where text like 'Hello from %'")).map(
      ({ text }) => text,
    ),
  ).toEqual([`Hello from ${people[winner].name}`]);
  expect(await at.plans()).toEqual({ unanswered: 'staffWrote', manual: 'scheduled' });
  expect(await at.refusals()).toEqual([]);
});

test('PH-H3 · every screen is sent away when the line to the database breaks, and hears again once it is back', async () => {
  const user = await person('Cut line owner');
  const { id: workspace } = (await actWorkspace(user, '', {
    action: 'create',
    name: 'Cut line shop',
    locale: 'en',
    currency: 'GBP',
    timeZone: 'UTC',
    template: 'retail',
  })) as { id: string };
  const runtime = poolFor(process.env.CRM_TEST_DATABASE_URL!, 1);
  const heard: LiveUpdate[] = [];
  const join = (ended: (reason: unknown) => void) =>
    follow(user.id, workspace, (update) => heard.push(update), ended, 10);
  let stop = () => {};
  try {
    let atOnce: Promise<string> | undefined;
    await join(() => {
      // A screen that asks again before the line is back must not be told that all is well.
      atOnce ??= join(() => {}).then(
        () => 'joined',
        () => 'refused',
      );
    });
    const { rowCount } = await runtime.query(
      'select pg_terminate_backend(pid) from pg_stat_activity where datname=current_database() and application_name=$1',
      [`crm-live-${process.pid}`],
    );
    expect(rowCount).toBe(1);
    await expect.poll(() => atOnce).toBeDefined();
    expect(await atOnce).toBe('refused');
    await expect
      .poll(() =>
        join(() => {}).then(
          (leave) => {
            stop = leave;
            return 'joined';
          },
          () => 'refused',
        ),
      )
      .toBe('joined');
    await pgTransaction(runtime, async (tx) => {
      await tx.query("select set_config('crm.workspace',$1,true)", [workspace]);
      await tx.query(
        'update conversations set resolved_at=now() where id=(select id from conversations where resolved_at is null limit 1)',
      );
    });
    await expect.poll(() => heard.length).toBeGreaterThan(0);
  } finally {
    stop();
    await runtime.end();
  }
});

test('PH-D3 · a stage is hidden at the moment somebody uses it, and no deal is left in a hidden one', async () => {
  const owner = await person('Stage race Owner');
  const manager = await person('Stage race Manager');
  const at = await shop(owner, 'Stage race shop');
  await at.join(manager, 'manager');
  const change = (user: User, action: object) =>
    salesStages(user.id, at.id, stageAction.parse(action)).then(({ stages }) => stages);
  const add = async (kind: string, name: string) =>
    (await change(owner, { action: 'add', kind, en: name, ar: name, nextEn: null, nextAr: null })).find(
      ({ en }) => en === name,
    )!.id;
  const usual = async (kind: string) =>
    (await at.query<{ id: string }>('select id from sales_stages where kind=$1 order by position', [kind]))[0]
      .id;
  const lost = () =>
    at.query(
      `select p.name from opportunities p join sales_stages s on (s.workspace_id,s.id)=(p.workspace_id,p.stage_id)
       where s.hidden_at is not null`,
    );
  const holding = 'select 1 from sales_stages where id=$1 for update';

  // Either the deal arrives and the stage stays, or the stage goes and the deal stays where it was.
  const trial = await add('Interested', 'Trial');
  const moving = await at.deal('Moving');
  const { refused } = settled(
    await race(
      trial,
      [
        () => change(owner, { action: 'hide', id: trial }),
        () => act(manager, at.id, { action: 'stage', opportunity: moving, stage: trial }) as Promise<unknown>,
      ],
      holding,
    ),
  );
  expect(refused).toMatchObject({ status: 409, code: expect.stringMatching(/^stage(Hidden|HoldsDeals)$/) });
  expect(await lost()).toEqual([]);

  // A new deal names no stage, so it lands in one that is still in use whoever comes first.
  const [first, second] = [await usual('New'), await add('New', 'Called back')];
  const both = await race(
    first,
    [
      () => change(owner, { action: 'hide', id: first, to: second }),
      () =>
        act(manager, at.id, {
          action: 'opportunity',
          conversation: at.conversation,
          name: 'Arriving',
        }) as Promise<unknown>,
    ],
    holding,
  );
  expect(both.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
  expect(await at.query("select stage_id from opportunities where name='Arriving'")).toEqual([
    { stage_id: second },
  ]);
  expect(await lost()).toEqual([]);

  // Two people cannot each hide the last stage that the other one left.
  const [offered, again] = [await usual('Offer sent'), await add('Offer sent', 'Second offer')];
  const last = settled(
    await race(
      at.id,
      [
        () => change(owner, { action: 'hide', id: offered }),
        () => change(manager, { action: 'hide', id: again }),
      ],
      'select pg_advisory_xact_lock(hashtextextended($1,53053))',
    ),
  );
  expect(last.refused).toMatchObject({ status: 409, code: 'stageNeeded' });
});

test('PH-H4 · somebody is removed while a message for them arrives, and neither is turned back', async () => {
  const at = await waitingChat('Removal race');
  await act(at.owner, at.id, {
    action: 'assign',
    conversation: at.conversation,
    member: at.one.id,
    note: 'Better placed to help',
  });
  await crossing(
    at,
    [['select 1 from conversations where id=$1 for no key update', [at.conversation]]],
    () => act(at.owner, at.id, { action: 'revoke', member: at.one.id }),
    [
      [
        "insert into notifications (workspace_id,user_id,kind,conversation_id) values ($1,$2,'message',$3)",
        [at.id, at.one.id, at.conversation],
      ],
    ],
  );
  expect((await at.held()).assignee).not.toBe(at.one.id);
});

test('PH-H4 · a chat that is being given to somebody at the moment of their removal does not stay with them', async () => {
  const at = await waitingChat('Late gift');
  await crossing(
    at,
    [
      ['select pg_advisory_xact_lock(hashtextextended($1,230024))', [at.id]],
      ['update conversations set assignee=$1,assigned_at=now() where id=$2', [at.one.id, at.conversation]],
    ],
    () => act(at.owner, at.id, { action: 'revoke', member: at.one.id }),
  );
  expect((await at.held()).assignee).not.toBe(at.one.id);
});

test('PH-H4 · a payment and a reply that name one offer at the same moment both go through', async () => {
  const at = await waitingChat('Payment race');
  const [item] = await at.query<{ id: string }>('select id from products where active limit 1');
  const deal = await at.deal('Paid now');
  const quote = await act(at.owner, at.id, { action: 'quote', opportunity: deal, product: item.id });
  await crossing(
    at,
    [['select 1 from opportunities where id=$1 for update', [deal]]],
    () => at.say(`Pay here: ${quote.url}`),
    [
      [
        "insert into notifications (workspace_id,user_id,kind,conversation_id) values ($1,$2,'paid',$3)",
        [at.id, at.owner.id, at.conversation],
      ],
    ],
  );
  expect(await at.query("select 1 from messages where text like 'Pay here%'")).toHaveLength(1);
});

test('S1.05 · an upgrade may take longer than one request of the app is allowed', async () => {
  test.setTimeout(60_000);
  const holder = new Client({ connectionString: process.env.CRM_TEST_OWNER_URL });
  await holder.connect();
  try {
    await holder.query('select pg_advisory_lock(517352981)');
    const upgrade = migratePostgres(process.env.CRM_TEST_OWNER_URL).then(
      () => 'done',
      (error: { code?: string }) => error.code,
    );
    // A request is stopped after twelve seconds.
    await holder.query('select pg_sleep(13)');
    await holder.query('select pg_advisory_unlock(517352981)');
    expect(await upgrade).toBe('done');
  } finally {
    await holder.end();
  }
});

test('PH-W8 · the button in a mail program and the page in the email are pressed together, and it counts once', async () => {
  const at = await waitingChat('Leave race');
  const token = (await leaveLinks({ workspace: at.id, conversation: at.conversation })).click
    .split('/')
    .at(-1)!;
  const press = () => leave(token);
  const results = await race(at.conversation, [press, press]);
  for (const result of results) expect(result).toMatchObject({ status: 'fulfilled', value: { left: true } });
  expect(
    await at.query('select purpose from conversation_consent_events where by_link order by purpose'),
  ).toEqual([{ purpose: 'marketing' }, { purpose: 'sales-followup' }]);
});

test('PH-S8 · two managers approve two corrections at once, and no hour of that person counts twice', async () => {
  const [owner, manager, rep] = await Promise.all(['Hours owner', 'Hours manager', 'Hours rep'].map(person));
  const at = await shop(owner, 'Hours race', 'retail');
  await at.join(manager, 'manager');
  await at.join(rep, 'agent');
  const policy = { shifts: true, idleMinutes: 5, silenceMinutes: 3, longestHours: 14 };
  await act(owner, at.id, { action: 'attendance-policy', policy });
  const asked: string[] = [];
  // Both shifts are said to have been the same hours of the day before.
  const hour = (back: number) => new Date(Date.now() - back * 3_600_000).toISOString();
  for (const from of [30, 29]) {
    await act(rep, at.id, { action: 'start-shift' });
    const { id: shift } = await act(rep, at.id, { action: 'end-shift' });
    const correction = { shift, startedAt: hour(from), endedAt: hour(25), breaks: [], reason: 'Forgot' };
    asked.push((await act(rep, at.id, { action: 'ask-correction', ...correction })).id);
  }
  const approve = (who: User, correction: string) => () =>
    act(who, at.id, {
      action: 'decide-correction',
      correction,
      approve: true,
      reason: 'Fine',
    }) as Promise<unknown>;
  const { refused } = settled(
    await race(
      at.id,
      [approve(owner, asked[0]), approve(manager, asked[1])],
      'select 1 from shifts where workspace_id=$1 for update',
    ),
  );
  expect(refused).toMatchObject({ status: 409, code: 'shiftsOverlap' });
  const shifts = (await readAttendance(rep.id, at.id, {})).rows.flatMap(({ shifts }) => shifts);
  expect(shifts.filter(({ summary }) => summary.grossSeconds > 3600)).toHaveLength(1);
});

test('PH-D2 and PH-D8 · two people change one deal, its tasks and its chat at the same moment, and nobody is turned away', async () => {
  const at = await waitingChat('Deal race');
  await act(at.owner, at.id, {
    action: 'assign',
    conversation: at.conversation,
    member: at.one.id,
    note: 'Better placed to help',
  });
  const holding = 'select 1 from opportunities where id=$1 for update';
  const deal = async (name: string) => {
    const id = await at.deal(name, at.one);
    const { id: task } = await act(at.one, at.id, {
      action: 'followup',
      opportunity: id,
      due: '2040-01-01T10:00:00Z',
      note: 'Call',
    });
    return { id, task };
  };
  const lose = (id: string) => () =>
    act(at.manager, at.id, { action: 'stage', opportunity: id, stage: 'Lost', reason: 'price' });
  const heard = (id: string, source: string) => () =>
    act(at.one, at.id, { action: 'heard-from', conversation: at.conversation, opportunity: id, source });

  // Losing a deal closes its tasks, so whoever moves one of them waits, and hears that the deal is over.
  const moved = await deal('Moved');
  const { refused } = settled(
    await race(
      moved.id,
      [
        lose(moved.id),
        () =>
          act(at.one, at.id, {
            action: 'followup',
            task: moved.task,
            due: '2040-02-01T10:00:00Z',
            note: 'Call',
            reason: 'Asked for it',
          }),
      ],
      holding,
    ),
  );
  expect(refused).toMatchObject({ status: 409 });

  // The reason for giving a deal away is written in the chat, which a colleague holds while saying where it came from.
  const given = await deal('Given');
  const both = await race(
    given.id,
    [
      () =>
        act(at.manager, at.id, {
          action: 'deal-owner',
          opportunity: given.id,
          to: at.owner.id,
          reason: 'Knows the customer',
        }),
      heard(given.id, 'friend'),
    ],
    holding,
  );
  expect(both.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);

  // Somebody leaves while one of their deals is lost.
  const left = await deal('Left');
  const last = await race(
    left.id,
    [lose(left.id), () => act(at.owner, at.id, { action: 'revoke', member: at.one.id })],
    holding,
  );
  expect(last.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
});

test('PH-D9 · two people tap or check one reported payment at the same moment, and it counts once', async () => {
  const at = await waitingChat('Claim race');
  await act(at.owner, at.id, {
    action: 'assign',
    conversation: at.conversation,
    member: at.one.id,
    note: 'Better placed to help',
  });
  const deal = await at.deal('City bike', at.one);
  const [item] = (await readWorkspace(at.owner.id, at.id)).products!;
  const { ref } = await at.offer(deal, { product: item.id }, at.one);
  const holding = 'select 1 from opportunities where id=$1 for update';
  const say = () => sell(at.one, at.id, { action: 'claim-payment', ref });
  const taps = await race(deal, [say, say], holding);
  expect(taps.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
  const claims = await at.query<{ id: string }>('select id from payment_claims');
  expect(claims).toHaveLength(1);

  const settle = (who: User, answer: object) => () =>
    sell(who, at.id, { action: 'settle-claim', claim: claims[0].id, ...answer });
  const paidAt = new Date().toISOString();
  const { winner, refused } = settled(
    await race(
      deal,
      [
        settle(at.owner, { found: { method: 'bank', reference: 'BANK-9', paidAt } }),
        settle(at.manager, { reason: 'Not on the statement' }),
      ],
      holding,
    ),
  );
  expect(refused).toMatchObject({ status: 409, code: 'changed' });
  expect(await at.query('select state from payment_claims')).toEqual([
    { state: winner === 0 ? 'verified' : 'not_found' },
  ]);
  expect(await at.query('select status from orders')).toEqual([
    { status: winner === 0 ? 'paid' : 'awaiting' },
  ]);
});

test('PH-D9 · two people settle the last two payments of one customer at the same moment, and messages go on', async () => {
  const at = await waitingChat('Last payments race');
  await act(at.owner, at.id, {
    action: 'assign',
    conversation: at.conversation,
    member: at.one.id,
    note: 'Knows the customer',
  });
  await asOwner(
    "update outreach set state='scheduled',reason=null where workspace_id=$1 and workflow='manual'",
    [at.id],
  );
  const [item] = (await readWorkspace(at.owner.id, at.id)).products!;
  const claims: string[] = [];
  for (const name of ['City bike', 'Folding bike']) {
    const { ref } = await at.offer(await at.deal(name, at.one), { product: item.id }, at.one);
    claims.push(((await sell(at.one, at.id, { action: 'claim-payment', ref })) as { id: string }).id);
  }
  expect((await at.plans()).manual).toBe('paymentInReview');
  const deny = (who: User, claim: string) => () =>
    sell(who, at.id, { action: 'settle-claim', claim, reason: 'Not on the statement' });
  const both = await race(
    at.contact,
    [deny(at.owner, claims[0]), deny(at.manager, claims[1])],
    'select pg_advisory_xact_lock(hashtextextended($1,72073))',
  );
  expect(both.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
  expect((await at.plans()).manual).toBe('scheduled');
});

test('PH-AI11 · two people close the last two cases of one customer at the same moment, and messages go on', async () => {
  const at = await waitingChat('Case race');
  await act(at.owner, at.id, {
    action: 'assign',
    conversation: at.conversation,
    member: at.one.id,
    note: 'Better placed to help',
  });
  await asOwner(
    "update outreach set state='scheduled',reason=null where workspace_id=$1 and workflow='manual'",
    [at.id],
  );
  const { categories } = await caseCategories(at.owner.id, at.id);
  const change = (who: User, data: object) => actCase(who.id, at.id, caseAction.parse(data));
  const open = async (note: string) =>
    (
      await change(at.one, {
        action: 'open',
        conversation: at.conversation,
        category: categories[0].id,
        note,
        due: '2040-01-01T10:00:00Z',
      })
    ).id;
  const cases = [await open('Bent wheel'), await open('Wrong bell')];
  expect((await at.plans()).manual).toBe('caseOpen');
  const close = (who: User, id: string) => () =>
    change(who, { action: 'update', case: id, status: 'closed', note: 'Solved' });
  const both = await race(
    at.contact,
    [close(at.owner, cases[0]), close(at.manager, cases[1])],
    'select pg_advisory_xact_lock(hashtextextended($1,72073))',
  );
  expect(both.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
  expect((await at.plans()).manual).toBe('scheduled');
});

test('PH-Q5 · an answer pressed twice is one answer, and two supervisors keep a decision once', async () => {
  const [owner, manager, rep] = await Promise.all(['Judge owner', 'Judge manager', 'Judge rep'].map(person));
  const business = await shop(owner, 'Judged twice');
  await business.join(manager, 'manager');
  await business.join(rep, 'agent');
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: rep.id,
    note: 'Yours',
  });
  await asOwner('insert into quality_settings (workspace_id,staff_share,updated_by) values ($1,100,$2)', [
    business.id,
    owner.id,
  ]);
  const { id: message } = await business.say('We open at eight.', rep);
  const settle = (user: User, action: object) => actReview(user.id, business.id, reviewAction.parse(action));
  const { id: review } = await settle(owner, {
    action: 'report',
    message,
    category: 'condition',
    excerpt: 'eight',
    correction: 'At nine.',
    reason: 'We open at nine',
  });
  const lock = 'select 1 from reviews where id=$1 for update';
  const answer = () => settle(rep, { action: 'answer', review, reason: 'The sign says eight' });
  expect(settled(await race(review, [answer, answer], lock)).refused).toMatchObject({
    code: 'answeredAlready',
  });
  const uphold = (user: User) => () => settle(user, { action: 'uphold', review, reason: 'The sign is old' });
  expect(settled(await race(review, [uphold(owner), uphold(manager)], lock)).refused).toMatchObject({
    code: 'alreadySettled',
  });
});

test('PH-D11 · a case that opens, changes or opens again while its customer is erased ends closed and empty', async () => {
  const at = await waitingChat('Erased case');
  const [item] = (await readWorkspace(at.owner.id, at.id)).products!;
  const category = (await readWorkspace(at.owner.id, at.id)).caseCategories![0].id;
  const words = 'My reference is 4471 and nobody answers';
  const change = (data: object) => () => actCase(at.owner.id, at.id, caseAction.parse(data));
  const about = async (conversation: string) => {
    const [{ contact_id: contact }] = await at.query<{ contact_id: string }>(
      'select contact_id from conversations where id=$1',
      [conversation],
    );
    return { conversation, contact };
  };
  /** Another customer of this shop, with a chat of their own. */
  const customer = async (name: string) => {
    const [contact, conversation] = [crypto.randomUUID(), crypto.randomUUID()];
    await at.query('insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [at.id, contact, name]);
    await at.query(
      "insert into conversations (workspace_id,id,contact_id,channel) values ($1,$2,$3,'Demo inbox')",
      [at.id, conversation, contact],
    );
    return about(conversation);
  };
  const open = { action: 'open', category, note: words, due: '2040-01-01T10:00:00Z' };
  const opened = async (chat: { conversation: string }) =>
    (await change({ ...open, conversation: chat.conversation })()).id;
  const locked = 'select 1 from conversations where id=$1 for update';
  const gone = (contact: string) => () => forgetCustomer({ workspace_id: at.id, subject: contact } as never);

  const late = await about(at.conversation);
  const { ref } = await at.offer(await at.deal('City bike', at.owner), { product: item.id }, at.owner);
  await at.event({ event: 'payment', ref, orderId: 'o-1', amount: item.amount, currency: item.currency });
  const byHand = await customer('Mona Adel');
  const again = await customer('Omar Said');
  const working = await customer('Lina Fares');
  const closed = await opened(again);
  await change({ action: 'update', case: closed, status: 'closed', note: words })();
  const current = await opened(working);
  const calls: [{ conversation: string; contact: string }, () => Promise<unknown>][] = [
    [late, () => checkOrder({ workspace_id: at.id, subject: ref } as never)],
    [byHand, change({ ...open, conversation: byHand.conversation })],
    [again, change({ action: 'update', case: closed, status: 'open', note: words })],
    [working, change({ action: 'update', case: current, note: words })],
  ];
  for (const [{ conversation, contact }, call] of calls) {
    // The erasure has done its work and has not said so yet when the other one arrives.
    const pool = poolFor(process.env.CRM_TEST_OWNER_URL!, 1);
    let called: Promise<unknown> = Promise.resolve();
    try {
      await pgTransaction(pool, async (tx) => {
        await tx.query("select set_config('crm.workspace',$1,true)", [at.id]);
        await tx.query('select forget_customer($1)', [contact]);
        const { pid } = (await tx.query<{ pid: number }>('select pg_backend_pid() pid')).rows[0];
        let over = false;
        called = call().finally(() => (over = true));
        called.catch(() => {});
        await expect
          .poll(async () => {
            const waits = 'select 1 from pg_stat_activity where $1::int=any(pg_blocking_pids(pid))';
            return over || (await asOwner(waits, [pid])).rows.length > 0;
          })
          .toBe(true);
      });
      await called.catch((error) => expect(error).toMatchObject({ status: 404 }));
    } finally {
      await pool.end();
    }
    expect(
      await at.query("select 1 from customer_cases where conversation_id=$1 and status<>'closed'", [
        conversation,
      ]),
    ).toEqual([]);
  }

  // The other way round: the erasure comes while somebody writes, waits for them, and takes their words too.
  const last = await customer('Nadia Aziz');
  const both = await race(
    last.conversation,
    [change({ ...open, conversation: last.conversation }), gone(last.contact)],
    locked,
  );
  expect(both.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
  expect(await at.query("select 1 from customer_cases where status<>'closed'")).toEqual([]);
  expect(await at.query('select 1 from case_entries where note is not null')).toEqual([]);
});
