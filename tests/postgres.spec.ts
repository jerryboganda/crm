import { expect, test } from '@playwright/test';
import { poolFor, pgTransaction, openPostgres } from '../src/postgres';
import { deliverStaffReminders } from '../src/reminders';

test('S1.05 and S1.06 · PostgreSQL rejects cross-workspace ownership and clears a reused connection after rollback', async ({
  request,
}) => {
  const runtimeUrl = process.env.CRM_TEST_DATABASE_URL!;
  const identityUrl = process.env.CRM_TEST_AUTH_DATABASE_URL!;
  expect(await (await request.get('/api/health')).json()).toEqual({
    status: 'ready',
    mode: 'postgres-fixture',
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

test('3.01 and 3.02 · a durable reminder alerts each workspace once, skips cancelled work and requeues a reschedule', async ({
  request,
}) => {
  const origin = 'http://127.0.0.1:3101';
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
    const state = await (
      await request.get('/api/workspace', { headers: { 'x-workspace': workspace } })
    ).json();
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
  const state = async (workspace: string) => {
    const response = await request.get('/api/workspace', { headers: { 'x-workspace': workspace } });
    expect(response.ok()).toBeTruthy();
    return (await response.json()).tasks as { id: string; notified_at: string | null }[];
  };
  try {
    const first = await setup('First reminder workspace');
    const second = await setup('Second reminder workspace');
    expect((await runtime.query('select task_id from reminder_jobs')).rows).toEqual([]);
    const counts = await Promise.all([deliverStaffReminders(runtime), deliverStaffReminders(other)]);
    expect(counts[0] + counts[1]).toBe(2);
    for (const workspace of [first, second]) {
      const tasks = await state(workspace);
      expect(tasks.find(({ id }) => id === sharedTask)?.notified_at).toEqual(expect.any(String));
      expect(tasks.find(({ id }) => id === cancelledTask)?.notified_at).toBeNull();
    }
    expect(await deliverStaffReminders(runtime)).toBe(0);
    await pgTransaction(runtime, async (tx) => {
      await tx.query("select set_config('crm.workspace',$1,true)", [first]);
      await tx.query("update tasks set due_at=now()-interval '1 minute' where id=$1", [sharedTask]);
    });
    expect((await state(first)).find(({ id }) => id === sharedTask)?.notified_at).toBeNull();
    expect(await deliverStaffReminders(runtime)).toBe(1);
    expect(await deliverStaffReminders(runtime)).toBe(0);
  } finally {
    await Promise.all([runtime.end(), other.end()]);
  }
});
