import { expect, test } from '@playwright/test';
import { act, shop, type Shop } from './commerce';
import { asOwner, person, type User } from './people';
import { readContact, readConversation } from '../src/records';
import { scoped } from '../src/db';
import { digestFor } from '../src/digest';
import { inboxFilters, listInbox } from '../src/inbox';
import { follow, type LiveUpdate } from '../src/live';
import { deliverStaffReminders } from '../src/reminders';
import { reportFilters } from '../src/reports/filters';
import { overview } from '../src/reports/overview';
import { type Measure, recordFilters, reportRecords } from '../src/reports/records';
import { readWorkspace } from '../src/workspace';

const missing = { status: 404 };
const denied = { status: 403 };
const far = '2040-01-01T10:00:00Z';
const later = '2040-02-01T10:00:00Z';

/** A language school with an owner, a supervisor and two reps. The first rep holds the only chat. */
async function school() {
  const [owner, lead, sam, kit] = await Promise.all(
    ['Olive Owner', 'Mia Lead', 'Sam Rep', 'Kit Rep'].map(person),
  );
  const business = await shop(owner, 'Language school');
  await business.join(lead, 'manager');
  await business.join(sam, 'agent');
  await business.join(kit, 'agent');
  await asOwner('update workspaces set auto_assign=false where id=$1', [business.id]);
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: sam.id,
    note: 'Better placed to help',
  });
  const deal = await business.deal('Evening class', sam);
  const plan = async (who: User, about: object, extra: object = {}) =>
    (await act(who, business.id, { action: 'followup', due: far, note: 'Call back', ...about, ...extra }))
      .id as string;
  const task = async (id: string, who = owner) =>
    (await business.chat(who)).tasks.find((one) => one.id === id);
  return { ...business, lead, sam, kit, opportunity: deal, plan, task };
}
const queue = async (business: Shop, who: User, name: string) =>
  (await listInbox(who.id, business.id, inboxFilters(new URLSearchParams({ queue: name })))).rows.map(
    ({ key }) => key,
  );
const records = (business: Shop, who: User, measure: Measure) =>
  reportRecords(who.id, business.id, recordFilters.parse({ measure }));

test('PH-D8 · a task ends with what came of it, or is cancelled with a reason, once', async () => {
  const business = await school();
  const { sam, opportunity, plan, task } = business;
  const finish = (data: object) => act(sam, business.id, data);
  const done = await plan(sam, { opportunity });
  expect(() => finish({ action: 'complete', task: done })).toThrow();
  await finish({ action: 'complete', task: done, outcome: 'no_reply', note: 'Rang twice' });
  expect(await task(done)).toMatchObject({
    status: 'done',
    outcome: 'no_reply',
    outcome_note: 'Rang twice',
    closed_by: 'Sam Rep',
  });
  await expect(finish({ action: 'complete', task: done, outcome: 'reached' })).rejects.toMatchObject({
    status: 409,
    code: 'taskClosed',
  });
  const dropped = await plan(sam, { opportunity });
  expect(() => finish({ action: 'cancel-task', task: dropped })).toThrow();
  await finish({ action: 'cancel-task', task: dropped, reason: 'The class is full' });
  expect(await task(dropped)).toMatchObject({
    status: 'cancelled',
    reason: 'The class is full',
    outcome: null,
    closed_by: 'Sam Rep',
  });
  // What the app closes by itself says so with no person and no made-up reason.
  const stopped = await plan(sam, { opportunity });
  await finish({ action: 'stage', opportunity, stage: 'Lost', reason: 'price' });
  expect(await task(stopped)).toMatchObject({ status: 'cancelled', reason: null, closed_by: null });
  await finish({ action: 'undo-stage', opportunity });
  expect(await task(stopped)).toMatchObject({ status: 'scheduled', closed_at: null });
  const log = await business.query<{ action: string; detail: unknown }>(
    "select action,detail from tenant_audit where action like 'task.%' order by occurred_at",
  );
  expect(log).toMatchObject([
    { action: 'task.completed', detail: { after: { outcome: 'no_reply' } } },
    { action: 'task.cancelled' },
  ]);
  expect(JSON.stringify(log)).not.toMatch(/Rang|full/);
});

test('PH-D8 · another date or another person needs a reason, and the task keeps every earlier one', async () => {
  const business = await school();
  const { lead, sam, opportunity, plan, task } = business;
  const id = await plan(sam, { opportunity });
  const change = (who: User, data: object) =>
    act(who, business.id, {
      action: 'followup',
      opportunity,
      task: id,
      due: far,
      note: 'Call back',
      ...data,
    });
  await expect(change(sam, { due: later })).rejects.toMatchObject({ status: 400 });
  await expect(change(lead, { assignedTo: lead.id })).rejects.toMatchObject({ status: 400 });
  expect((await task(id))!.changes).toEqual([]);
  await change(sam, { due: later, reason: 'On holiday' });
  await change(lead, { due: later, assignedTo: lead.id, reason: 'Asked for a supervisor' });
  // Other words for the same task change neither its date nor its person.
  await change(lead, { due: later, note: 'Call back about the level' });
  const now = (await task(id))!;
  expect(now).toMatchObject({ owner: 'Mia Lead', note: 'Call back about the level' });
  expect(now.changes).toMatchObject([
    { by: 'Mia Lead', owner: ['Sam Rep', 'Mia Lead'], reason: 'Asked for a supervisor' },
    { by: 'Sam Rep', owner: ['Sam Rep', 'Sam Rep'], reason: 'On holiday' },
  ]);
  expect(now.changes[1].due.map((time) => new Date(time).toISOString())).toEqual([
    '2040-01-01T10:00:00.000Z',
    '2040-02-01T10:00:00.000Z',
  ]);
  // The task of somebody else is out of a rep's reach, and so is one that is over.
  await expect(change(sam, { due: far, reason: 'Sooner' })).rejects.toMatchObject(missing);
  await act(lead, business.id, { action: 'complete', task: id, outcome: 'handled' });
  await expect(change(lead, { due: far, reason: 'Again' })).rejects.toMatchObject(missing);
  const [{ detail }] = await business.query<{ detail: object }>(
    "select detail from tenant_audit where action='task.rescheduled' order by occurred_at limit 1",
  );
  expect(detail).toMatchObject({ before: { owner: sam.id }, after: { owner: sam.id } });
  expect(JSON.stringify(detail)).not.toContain('holiday');
});

test('PH-D8 · a task about a chat or a customer is seen everywhere a task about a deal is', async () => {
  const business = await school();
  const { owner, sam, kit, contact, conversation, plan } = business;
  const [chat, customer] = [await plan(sam, { conversation }), await plan(sam, { contact })];
  await expect(plan(sam, {})).rejects.toThrow();
  await expect(plan(sam, { conversation, contact })).rejects.toThrow();
  for (const about of [{ conversation }, { contact }])
    await expect(plan(kit, about)).rejects.toMatchObject({ status: /404|409/ });
  const both = [chat, customer].sort();
  const seen = (await readContact(sam.id, business.id, contact)).tasks;
  expect(seen.map(({ id }) => id).sort()).toEqual(both);
  expect((await readConversation(sam.id, business.id, conversation)).tasks).toHaveLength(2);
  expect((await queue(business, sam, 'scheduled')).sort()).toEqual(both);
  expect(await queue(business, kit, 'scheduled')).toEqual([]);

  await asOwner("update tasks set due_at=now()-interval '2 hours' where workspace_id=$1", [business.id]);
  await deliverStaffReminders((workspace, work) => scoped('', workspace, work));
  expect((await queue(business, sam, 'overdue')).sort()).toEqual(both);
  const { reminderAlerts, counts } = await readWorkspace(sam.id, business.id);
  expect(reminderAlerts).toHaveLength(2);
  expect(reminderAlerts![0]).toMatchObject({ opportunity_id: null, conversation_id: conversation });
  expect(counts!.overdue).toBe(2);
  expect((await digestFor(sam.id, business.id)).lines).toContainEqual({ name: 'overdue', count: 2 });
  const report = await overview(owner.id, business.id, reportFilters(new URLSearchParams()));
  expect(report.pending.overdueTasks).toBe(2);
  const { rows } = await records(business, owner, 'overdue');
  expect(rows).toMatchObject([
    { deal_id: null, label: 'Call back', conversation_id: conversation, staff: 'Sam Rep' },
    { deal_id: null, label: 'Call back' },
  ]);

  // Two chats with one customer show one task about the customer, and the queue counts it once.
  const second = crypto.randomUUID();
  await asOwner(
    `insert into conversations (workspace_id,id,contact_id,channel,assignee,last_message_at) values ($1,$2,$3,'Second line',$4,now())`,
    [business.id, second, contact, sam.id],
  );
  expect((await readConversation(sam.id, business.id, second)).tasks.map(({ id }) => id)).toEqual([customer]);
  expect((await queue(business, sam, 'overdue')).sort()).toEqual(both);
  await act(sam, business.id, { action: 'complete', task: customer, outcome: 'reached' });
  await act(sam, business.id, { action: 'complete', task: chat, outcome: 'reached' });
  expect(await queue(business, sam, 'overdue')).toEqual([]);
});

test('PH-D8 · a manager hands many tasks to somebody who can open every chat, all at once or not at all', async () => {
  const business = await school();
  const { owner, lead, sam, kit, opportunity, contact, conversation, plan, task } = business;
  const mine = [
    await plan(sam, { opportunity }),
    await plan(sam, { conversation }),
    await plan(sam, { contact }),
  ];
  const give = (who: User, to: User, tasks = mine) =>
    act(who, business.id, { action: 'reassign-tasks', tasks, to: to.id, reason: 'Sam is ill' });
  await expect(give(sam, lead)).rejects.toMatchObject(denied);
  await expect(give(lead, kit)).rejects.toMatchObject({ status: 409, code: 'cannotOpenAll' });
  await expect(give(lead, await person('Stranger'))).rejects.toMatchObject(missing);
  await expect(give(lead, owner, [...mine, crypto.randomUUID()])).rejects.toMatchObject(missing);
  expect((await task(mine[0]))!.owner_id).toBe(sam.id);

  expect(await give(lead, owner)).toMatchObject({ moved: 3 });
  for (const id of mine)
    expect(await task(id)).toMatchObject({
      owner: 'Olive Owner',
      changes: [{ by: 'Mia Lead', owner: ['Sam Rep', 'Olive Owner'], reason: 'Sam is ill' }],
    });
  expect(new Date((await task(mine[0]))!.due_at).toISOString()).toBe('2040-01-01T10:00:00.000Z');
  // Twice is once.
  expect(await give(lead, owner)).toMatchObject({ moved: 0 });
  // A chat that waits for anyone can be opened by any rep, so its tasks can go to one.
  await act(lead, business.id, {
    action: 'assign',
    conversation,
    member: null,
    note: 'Better placed to help',
  });
  expect(await give(lead, kit)).toMatchObject({ moved: 3 });
  expect((await queue(business, kit, 'scheduled')).sort()).toEqual([...mine].sort());
  await act(kit, business.id, { action: 'complete', task: mine[0], outcome: 'handled' });
  await expect(give(lead, owner)).rejects.toMatchObject({ status: 409, code: 'taskClosed' });
  expect((await task(mine[1]))!.owner_id).toBe(kit.id);
});

test('PH-D2 and PH-D8 · open screens hear of a task that changed hands and of a corrected source', async () => {
  const business = await school();
  const { lead, sam, kit, opportunity, conversation, plan } = business;
  const heard: LiveUpdate[] = [];
  const leave = await follow(
    kit.id,
    business.id,
    (update) => heard.push(update),
    () => {},
  );
  const hears = async (work: () => Promise<unknown>) => {
    heard.length = 0;
    await work();
    await expect.poll(() => heard.some(({ all }) => all)).toBe(true);
    // The chat is not theirs, so nothing says which one it was.
    expect(heard.flatMap(({ messages }) => messages)).toEqual([]);
  };
  let task = '';
  await hears(async () => (task = await plan(sam, { opportunity })));
  await hears(() =>
    act(lead, business.id, { action: 'reassign-tasks', tasks: [task], to: lead.id, reason: 'Sam is ill' }),
  );
  await hears(() => act(lead, business.id, { action: 'complete', task, outcome: 'reached' }));
  await hears(() => act(sam, business.id, { action: 'heard-from', conversation, source: 'friend' }));
  leave();
});

test('PH-D8 · the tasks of somebody who is removed wait for anyone, and whoever takes one owns it', async () => {
  const business = await school();
  const { owner, sam, kit, conversation, opportunity, plan, task } = business;
  const id = await plan(sam, { opportunity });
  const other = await plan(sam, { conversation });
  await act(owner, business.id, { action: 'revoke', member: sam.id });
  expect(await task(id)).toMatchObject({
    owner_id: null,
    owner: null,
    changes: [{ by: 'Olive Owner', owner: ['Sam Rep', null], reason: null }],
  });
  const report = await overview(owner.id, business.id, reportFilters(new URLSearchParams()));
  expect(report.pending.unownedTasks).toBe(2);
  expect((await records(business, owner, 'unowned')).rows.map((row) => row.id).sort()).toEqual(
    [id, other].sort(),
  );
  expect(await queue(business, kit, 'scheduled')).toEqual([]);
  await act(owner, business.id, {
    action: 'assign',
    conversation,
    member: null,
    note: 'Better placed to help',
  });
  expect(await queue(business, kit, 'scheduled')).toHaveLength(2);
  await act(kit, business.id, {
    action: 'followup',
    task: id,
    due: later,
    note: 'Call back',
    reason: 'My day',
  });
  expect(await task(id)).toMatchObject({ owner: 'Kit Rep' });
  await act(kit, business.id, { action: 'complete', task: other, outcome: 'reached' });
  expect(await task(other)).toMatchObject({ owner: 'Kit Rep', closed_by: 'Kit Rep' });
});

test('PH-D8 · a list of tasks says who is away or gone', async () => {
  const business = await school();
  const { owner, lead, sam, opportunity, plan } = business;
  await plan(sam, { opportunity });
  await plan(lead, { opportunity });
  await act(sam, business.id, { action: 'away', away: true });
  const { rows } = await records(business, owner, 'planned');
  expect(new Map(rows.map(({ staff, absent }) => [staff, absent]))).toEqual(
    new Map([
      ['Sam Rep', 'away'],
      ['Mia Lead', null],
    ]),
  );
  // Where shifts are used, whoever hands work over at the end of one sees who has gone home.
  await act(owner, business.id, {
    action: 'attendance-policy',
    policy: { shifts: true, idleMinutes: 5, silenceMinutes: 3, longestHours: 14 },
  });
  await act(sam, business.id, { action: 'start-shift' });
  const absences = async () =>
    new Map((await records(business, owner, 'planned')).rows.map(({ staff, absent }) => [staff, absent]));
  expect(await absences()).toEqual(
    new Map([
      ['Sam Rep', null],
      ['Mia Lead', 'off'],
    ]),
  );
  await act(sam, business.id, { action: 'end-shift' });
  expect((await absences()).get('Sam Rep')).toBe('off');
  // What has to be done comes first, because one deal can have several.
  expect(new Set(rows.map(({ label }) => label))).toEqual(new Set(['Call back · Evening class']));
});

test('PH-D8 · erasing a customer empties their tasks and why they were moved', async () => {
  const business = await school();
  const { owner, sam, opportunity, contact, conversation, plan } = business;
  const [one, two, three] = [
    await plan(sam, { opportunity }, { note: 'Secret deal' }),
    await plan(sam, { conversation }, { note: 'Secret chat' }),
    await plan(sam, { contact }, { note: 'Secret customer' }),
  ];
  for (const task of [one, two, three])
    await act(sam, business.id, {
      action: 'followup',
      task,
      due: later,
      note: 'Secret',
      reason: 'Secret trip',
    });
  await act(sam, business.id, { action: 'complete', task: two, outcome: 'other', note: 'Secret words' });
  await act(sam, business.id, { action: 'cancel-task', task: one, reason: 'Secret reason' });
  await scoped(owner.id, business.id, (tx) => tx.query('select forget_customer($1)', [contact]));
  const kept = await business.query(
    'select status,note,outcome,outcome_note,reason,due_at,owner_id from tasks order by status',
  );
  expect(JSON.stringify(kept)).not.toContain('Secret');
  expect(kept).toMatchObject([
    { status: 'cancelled' },
    { status: 'cancelled' },
    { status: 'done', outcome: 'other' },
  ]);
  const changes = await business.query<{ reason: string | null }>(
    'select reason,new_due_at from task_changes',
  );
  expect(changes.map(({ reason }) => reason)).toEqual([null, null, null]);
  await expect(plan(owner, { contact })).rejects.toMatchObject(missing);
  await expect(plan(owner, { conversation })).rejects.toMatchObject(missing);
});
