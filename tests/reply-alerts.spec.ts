import { expect, test } from '@playwright/test';
import { generateVAPIDKeys } from 'web-push';
import { act } from './commerce';
import { fakePush } from './fake-push';
import { liveShops, type LiveShop } from './live-shop';
import { asOwner, takesTurns, type User } from './people';
import { en } from '../app/language';
import { scoped, type Transaction } from '../src/db';
import { actDevices, deviceAction } from '../src/devices';
import { runJobs } from '../src/jobs';
import { follow } from '../src/live';
import { noticeKind } from '../src/notice-kinds';
import type { Runner } from '../src/postgres';
import { deliverInboxEscalations } from '../src/reminders';
import { readConversation } from '../src/records';
import { handlers } from '../src/worker';
import { readWorkspace } from '../src/workspace';

takesTurns(test);
const live = liveShops(test);
const { query, colleague } = live;

const always = {
  hours: [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, opens: '00:00', closes: '00:00' })),
  holidays: [],
  warningMinutes: 3,
  escalationMinutes: 5,
};
/**
 * What the worker does for this business by the time this many minutes have gone by. On a shared database the chats of
 * other specs wait too, and theirs are left alone.
 */
const after = (at: LiveShop, minutes: number) => {
  const clock = new Date(Date.now() + minutes * 60_000 + 5_000);
  const run = (workspace: string, fn: (tx: Transaction) => Promise<unknown>) =>
    scoped('', workspace || at.workspace, (tx) =>
      workspace
        ? fn(tx)
        : tx.query('select workspace_id,conversation_id from inbox_escalations where due_at<=$1', [clock]),
    );
  return deliverInboxEscalations(run as Runner, clock);
};
const say = async (at: LiveShop, text: string, contact?: typeof at.customer) =>
  at.deliver((await at.says(text, {}, contact)).event);
const kinds = async (at: LiveShop, who: User) =>
  (
    (await readWorkspace(who.id, at.workspace)) as { notices: { kind: string; conversation: string }[] }
  ).notices
    .filter(({ kind }) => kind.startsWith('reply'))
    .map(({ kind, conversation }) => [kind, conversation]);
const holder = async (at: LiveShop, chat: string) =>
  (
    await query<{ assignee: string | null }>(at.workspace, 'select assignee from conversations where id=$1', [
      chat,
    ])
  )[0].assignee;
const answer = async (at: LiveShop, who: User, conversation: string) =>
  act(who, at.workspace, {
    action: 'reply',
    conversation,
    text: 'Here is the answer',
    lastMessage: (await readConversation(who.id, at.workspace, conversation)).latest,
    request: crypto.randomUUID(),
  });

/** A business that never closes, with one customer who waits. */
async function waiting(name: string, policy: object = {}) {
  const at = await live.shop(name);
  await act(at.owner, at.workspace, { action: 'escalation-policy', policy: { ...always, ...policy } });
  await query(at.workspace, 'update workspaces set auto_assign=false');
  // The sample chat of a new business waits as well, and is no part of these stories.
  await query(at.workspace, 'delete from inbox_escalations');
  await query(at.workspace, 'update conversations set waiting_since=null');
  await say(at, 'Is the red bicycle still there?');
  const [{ id: chat }] = await query<{ id: string }>(
    at.workspace,
    'select id from conversations where channel_id is not null',
  );
  return { at, chat };
}
const here = (at: LiveShop, ...people: User[]) =>
  query(at.workspace, 'update memberships set seen_at=now() where user_id=any($1::text[])', [
    people.map(({ id }) => id),
  ]);

test('PH-S9 · a new business answers within five working minutes and is warned before that', async () => {
  const at = await live.shop('Fresh shop');
  const { escalationPolicy } = (await readWorkspace(at.owner.id, at.workspace)) as {
    escalationPolicy: object;
  };
  expect(escalationPolicy).toMatchObject({ warningMinutes: 3, escalationMinutes: 5 });
});

test('PH-S9 · whoever holds the chat is warned before the deadline, and the managers hear at the deadline', async () => {
  const { at, chat } = await waiting('Warned shop');
  const [agent, other] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Two')];
  const manager = await colleague(at, 'Omar Lead', 'manager');
  await act(agent, at.workspace, { action: 'take', conversation: chat });
  await after(at, 2);
  expect(await kinds(at, agent)).toEqual([]);
  await after(at, 3);
  await after(at, 3);
  expect(await kinds(at, agent)).toEqual([['reply-due', chat]]);
  for (const one of [manager, at.owner, other]) expect(await kinds(at, one), one.name).toEqual([]);
  await after(at, 5);
  await after(at, 6);
  for (const one of [manager, at.owner])
    expect(await kinds(at, one), one.name).toEqual([['reply-overdue', chat]]);
  expect(await kinds(at, other)).toEqual([]);
  // Telling is all that was asked for, so the chat stays.
  expect(await holder(at, chat)).toBe(agent.id);

  await answer(at, agent, chat);
  await live.work();
  for (const one of [agent, manager, at.owner]) expect(await kinds(at, one), one.name).toEqual([]);
  expect(
    await query(at.workspace, "select 1 from notifications where read_at is null and kind like 'reply-%'"),
  ).toEqual([]);
  // The next message begins anew.
  await say(at, 'And the blue one?');
  await after(at, 3);
  expect(await kinds(at, agent)).toEqual([['reply-due', chat]]);
  expect(await kinds(at, manager)).toEqual([]);
});

test('PH-S9 · a chat that nobody holds warns the supervisors of its team, and no other team', async () => {
  const { at, chat } = await waiting('Team shop');
  const [agent, north, south] = [
    await colleague(at, 'Rana One'),
    await colleague(at, 'Omar North', 'manager'),
    await colleague(at, 'Huda South', 'manager'),
  ];
  const team = await act(at.owner, at.workspace, {
    action: 'team',
    name: 'North',
    members: [north.id, agent.id],
  });
  const other = await act(at.owner, at.workspace, { action: 'team', name: 'South', members: [south.id] });
  await query(at.workspace, "update memberships set scope='teams' where user_id=any($1::text[])", [
    [north.id, south.id],
  ]);
  await query(at.workspace, 'update conversations set team_id=$2 where id=$1', [chat, team.id]);
  await after(at, 3);
  for (const one of [north, at.owner]) expect(await kinds(at, one), one.name).toEqual([['reply-due', chat]]);
  for (const one of [agent, south]) expect(await kinds(at, one), one.name).toEqual([]);
  // Whoever gets the chat is warned in their place.
  await act(at.owner, at.workspace, {
    action: 'assign',
    conversation: chat,
    member: agent.id,
    note: 'Better placed to help',
  });
  expect(await kinds(at, agent)).toEqual([['reply-due', chat]]);
  expect(await kinds(at, north)).toEqual([]);
  await act(at.owner, at.workspace, { action: 'assign', conversation: chat, member: null, note: 'Not hers' });
  expect(await kinds(at, agent)).toEqual([]);
  expect(await kinds(at, north)).toEqual([['reply-due', chat]]);
  // Another team has to answer it now.
  await act(at.owner, at.workspace, {
    action: 'assign',
    conversation: chat,
    member: null,
    team: other.id,
    note: 'Lives in the south',
  });
  expect(await kinds(at, north)).toEqual([]);
  expect(await kinds(at, south)).toEqual([['reply-due', chat]]);
});

test('PH-S9 · a business can pass a late chat to the next free person, once, and the manager still hears', async () => {
  const { at, chat } = await waiting('Passing shop', { reassign: true });
  const [slow, free, gone] = [
    await colleague(at, 'Rana Slow'),
    await colleague(at, 'Sami Free'),
    await colleague(at, 'Nada Gone'),
  ];
  const manager = await colleague(at, 'Omar Lead', 'manager');
  await act(slow, at.workspace, { action: 'take', conversation: chat });
  await here(at, slow, free);
  const { waiting_since: since } = (
    await query<{ waiting_since: Date }>(
      at.workspace,
      'select waiting_since from conversations where id=$1',
      [chat],
    )
  )[0];
  await after(at, 3);
  await after(at, 5);
  expect(await holder(at, chat)).toBe(free.id);
  expect(await kinds(at, slow)).toEqual([]);
  expect(await kinds(at, gone)).toEqual([]);
  expect(await kinds(at, free)).toEqual([['reply-overdue', chat]]);
  expect(await kinds(at, manager)).toEqual([['reply-overdue', chat]]);
  const { handling, waiting: clock } = await readConversation(free.id, at.workspace, chat);
  expect(handling.transfers[0]).toMatchObject({
    cause: 'overdue',
    from: 'Rana Slow',
    to: 'Sami Free',
    by: null,
  });
  // The customer has waited all along.
  expect(clock!.since).toBe(since.toISOString());
  await here(at, slow, free);
  await after(at, 20);
  expect(await holder(at, chat)).toBe(free.id);
});

test('PH-S9 · with nobody free a late chat stays where it is, and the manager hears', async () => {
  const { at, chat } = await waiting('Alone shop', { reassign: true });
  const slow = await colleague(at, 'Rana Slow');
  await act(slow, at.workspace, { action: 'take', conversation: chat });
  await here(at, slow);
  await after(at, 3);
  await after(at, 5);
  expect(await holder(at, chat)).toBe(slow.id);
  expect(await kinds(at, at.owner)).toEqual([['reply-overdue', chat]]);
});

test('PH-S9 · a reply on its way holds the alarm back for a minute, and one that is stuck does not', async () => {
  const { at, chat } = await waiting('Stuck shop', { reassign: true });
  const [agent, free] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Free')];
  await act(agent, at.workspace, { action: 'take', conversation: chat });
  await here(at, agent, free);
  await after(at, 3);
  await answer(at, agent, chat);
  await asOwner(
    "update messages set created_at=now()+interval '4 minutes 50 seconds' where conversation_id=$1 and direction='outgoing'",
    [chat],
  );
  await after(at, 5);
  expect(await kinds(at, at.owner)).toEqual([]);
  // The customer still has nothing. The person did answer, so the chat stays with them.
  await after(at, 7);
  expect(await kinds(at, at.owner)).toEqual([['reply-overdue', chat]]);
  expect(await holder(at, chat)).toBe(agent.id);
  await live.work();
  expect(await kinds(at, at.owner)).toEqual([]);
});

test('PH-S9 · opening a chat again brings back the alarm for a reply that never arrived for sure', async () => {
  const { at, chat } = await waiting('Reopened shop');
  const agent = await colleague(at, 'Rana One');
  await act(agent, at.workspace, { action: 'take', conversation: chat });
  await answer(at, agent, chat);
  await asOwner("update messages set state='unsure' where conversation_id=$1 and direction='outgoing'", [
    chat,
  ]);
  const clock = () => query(at.workspace, 'select waiting_since from inbox_escalations');
  const before = await clock();
  expect(before).toHaveLength(1);
  await act(agent, at.workspace, { action: 'resolve', conversation: chat });
  expect(await clock()).toEqual([]);
  await act(agent, at.workspace, { action: 'reopen', conversation: chat });
  expect(await clock()).toEqual(before);
});

test('PH-S9 · open screens hear at once when a reply is due and when the wait is over', async () => {
  const { at, chat } = await waiting('Listening shop');
  const agent = await colleague(at, 'Rana One');
  await act(agent, at.workspace, { action: 'take', conversation: chat });
  const heard: { notices: boolean; waiting?: number }[] = [];
  const stop = await follow(
    agent.id,
    at.workspace,
    (update) => heard.push(update),
    () => {},
    10,
  );
  try {
    await after(at, 3);
    await expect.poll(() => heard.at(-1)).toMatchObject({ notices: true, waiting: 1 });
    await act(agent, at.workspace, { action: 'resolve', conversation: chat });
    await expect.poll(() => heard.at(-1)?.waiting).toBe(0);
  } finally {
    stop();
  }
});

test('PH-M6 · a phone rings for a reply that is due or overdue, opens the chat, and stays silent once answered', async () => {
  const push = await fakePush();
  const keys = generateVAPIDKeys();
  process.env.CRM_VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.CRM_VAPID_PRIVATE_KEY = keys.privateKey;
  try {
    const { at, chat } = await waiting('Ringing shop');
    const agent = await colleague(at, 'Rana One');
    await act(agent, at.workspace, { action: 'take', conversation: chat });
    const phone = async (user: User, name: string) => {
      const session = crypto.randomUUID();
      await asOwner(
        `insert into session (id,token,"userId","expiresAt","createdAt","updatedAt")
         values ($1,$1,$2,now()+interval '12 hours',now(),now())`,
        [session, user.id],
      );
      await actDevices(
        { id: user.id, sessionId: session },
        { place: null, agent: 'Phone' },
        deviceAction.parse({ action: 'on', address: push.phone(name), locale: 'en' }),
      );
    };
    await phone(agent, 'agent');
    await phone(at.owner, 'owner');
    const ring = async () => {
      await query(at.workspace, "update jobs set run_at=now() where kind='push.send'");
      await runJobs(handlers, 64);
    };
    await after(at, 3);
    await ring();
    expect(push.on('agent')).toMatchObject([{ title: en[noticeKind('reply-due').words], tag: chat }]);
    expect(push.on('agent')[0].url).toContain(`/inbox/${chat}?`);
    expect(push.on('owner')).toEqual([]);
    await after(at, 5);
    await ring();
    expect(push.on('owner')).toMatchObject([{ title: en[noticeKind('reply-overdue').words], tag: chat }]);

    await say(at, 'Hello?');
    await answer(at, agent, chat);
    await live.work();
    await say(at, 'Thank you. One more thing.');
    await after(at, 3);
    await answer(at, agent, chat);
    await live.work();
    const before = push.on('agent').length;
    await ring();
    expect(push.on('agent')).toHaveLength(before);
  } finally {
    delete process.env.CRM_VAPID_PUBLIC_KEY;
    delete process.env.CRM_VAPID_PRIVATE_KEY;
    await push.close();
  }
});
