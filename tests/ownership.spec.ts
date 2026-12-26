import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { act } from './commerce';
import { liveShops, planNow, type LiveShop } from './live-shop';
import { asOwner, takesTurns, type User } from './people';
import { activityFilters, readActivity } from '../src/activity';
import { catchUp } from '../src/catch-up';
import { follow, present } from '../src/live';
import { sendOutreach } from '../src/outreach';
import { previewManual, previewMessage } from '../src/outreach-manual';
import { usual } from '../src/outreach-text';
import { outreachSettings, outreachSettingsAction } from '../src/outreach-settings';
import { readConversation } from '../src/records';
import { drainQueue } from '../src/routing';
import { readWorkspace } from '../src/workspace';

takesTurns(test);
const live = liveShops(test);
const { shop, work, now, query, only, reply, state, sentTimes, colleague } = live;

const say = async (at: LiveShop, text: string, fields?: object, contact?: typeof at.customer) =>
  at.deliver((await at.says(text, fields, contact)).event);
const chatOf = async (at: LiveShop) =>
  (
    await query<{ id: string }>(
      at.workspace,
      'select id from conversations where channel_id is not null order by created_at limit 1',
    )
  )[0].id;
const by = (at: LiveShop, user: User, data: object) => act(user, at.workspace, data);
const written = async (at: LiveShop, user: User, conversation: string, text: string, extra: object = {}) =>
  by(at, user, {
    action: 'reply',
    conversation,
    text,
    lastMessage: await latestOf(at, conversation),
    request: crypto.randomUUID(),
    ...extra,
  });
const latestOf = async (at: LiveShop, conversation: string) =>
  (
    await query<{ id: string }>(
      at.workspace,
      'select id from messages where conversation_id=$1 order by arrival desc limit 1',
      [conversation],
    )
  )[0]?.id ?? null;
type Held = { assignee: string | null; waiting_since: Date | null; assigned_at: Date | null };
const held = async (at: LiveShop, conversation: string) =>
  (
    await query<Held>(
      at.workspace,
      'select assignee,waiting_since,assigned_at from conversations where id=$1',
      [conversation],
    )
  )[0];
type Logged = { actor: string; action: string; detail: any };
const moves = (at: LiveShop, conversation: string) =>
  query<Logged>(
    at.workspace,
    `select actor,action,detail from tenant_audit where subject=$1 and action ~ '^conversation\\.(taken|assigned|routed)$'
     order by occurred_at,id`,
    [conversation],
  );
const refusals = async (at: LiveShop, user: User) =>
  (
    await query<{ subject: string }>(
      at.workspace,
      "select subject from tenant_audit where action='access.denied' and actor=$1 order by occurred_at",
      [user.id],
    )
  ).map(({ subject }) => subject);
const plans = (at: LiveShop) =>
  query<{ id: string; workflow: string; state: string; reason: string | null; message_id: string | null }>(
    at.workspace,
    'select id,workflow,state,reason,message_id from outreach order by created_at,id',
  );
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const byHand = (at: LiveShop, user: User, conversation: string, text: string) =>
  by(at, user, {
    action: 'plan-message',
    conversation,
    due: later(60),
    text,
    request: crypto.randomUUID(),
  });

/** Nothing but the test itself keeps a follow-up from going. */
async function relaxed(name: string) {
  const at = await shop(name);
  const set = (data: object) =>
    outreachSettings(at.owner.id, at.workspace, outreachSettingsAction.parse(data));
  await set({
    action: 'save-policy',
    policy: {
      quietFrom: '00:00',
      quietTo: '00:00',
      perDay: 5,
      perWeek: 14,
      perDeal: 1,
      consent: 'wroteFirst',
    },
  });
  return { at, set };
}
/** A customer who was answered two hours ago, with an automatic follow-up waiting to go. */
async function followed(name: string) {
  const { at, set } = await relaxed(name);
  const { en, ar } = usual.unanswered;
  await set({
    action: 'save-workflow',
    on: true,
    kind: 'unanswered',
    delay: 60,
    acts: 'send',
    channels: [],
    en,
    ar,
    templates: {},
  });
  await asOwner("update outreach_workflows set enabled_at=now()-interval '7 days' where workspace_id=$1", [
    at.workspace,
  ]);
  await say(at, 'Do you have a small helmet?');
  await reply(at, 'Yes, in blue and in red.');
  await work();
  await asOwner(
    "update messages set created_at=created_at-interval '2 hours' where workspace_id=$1 and conversation_id=$2",
    [at.workspace, await chatOf(at)],
  );
  await planNow();
  expect(await plans(at)).toMatchObject([{ workflow: 'unanswered', state: 'scheduled' }]);
  return at;
}
const dueNow = (at: LiveShop) =>
  asOwner("update outreach set due_at=now(),first_due_at=now() where workspace_id=$1 and state='scheduled'", [
    at.workspace,
  ]);

test('PH-H4 · whoever comes second hears who has the chat, whatever they try, and no refusal is logged', async () => {
  const at = await shop('Second place shop');
  const [one, two] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Two')];
  await say(at, 'Hello');
  const conversation = await chatOf(at);
  await by(at, one, { action: 'take', conversation });
  const taken = { status: 409, code: 'alreadyTaken', detail: { owner: 'Rana One' } };
  await expect(by(at, two, { action: 'take', conversation })).rejects.toMatchObject(taken);
  await expect(written(at, two, conversation, 'I can help')).rejects.toMatchObject(taken);
  await expect(written(at, two, conversation, 'Note', { private: true })).rejects.toMatchObject(taken);
  await expect(by(at, two, { action: 'resolve', conversation })).rejects.toMatchObject(taken);
  await expect(readConversation(two.id, at.workspace, conversation)).rejects.toMatchObject({
    status: 404,
    code: 'missing',
    detail: { owner: 'Rana One' },
  });
  expect(await refusals(at, two)).toEqual([]);
  expect((await held(at, conversation)).assignee).toBe(one.id);
  expect(sentTimes('I can help')).toBe(0);
});

test('PH-H4 · someone who tries a colleague’s chat long after it was taken is still named and is logged', async () => {
  const at = await shop('Later look shop');
  const [one, two] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Two')];
  await say(at, 'Hello');
  const conversation = await chatOf(at);
  await by(at, one, { action: 'take', conversation });
  await asOwner("update conversations set assigned_at=assigned_at-interval '1 hour' where id=$1", [
    conversation,
  ]);
  await expect(readConversation(two.id, at.workspace, conversation)).rejects.toMatchObject({
    status: 404,
    detail: { owner: 'Rana One' },
  });
  await expect(by(at, two, { action: 'resolve', conversation })).rejects.toMatchObject({
    status: 409,
    code: 'alreadyTaken',
    detail: { owner: 'Rana One' },
  });
  expect(await refusals(at, two)).toEqual([`conversation.read:${conversation}`, `resolve:${conversation}`]);
});

test('PH-H4 · a chat of another team stays hidden, and the attempt is logged', async () => {
  const at = await shop('Two team shop');
  const [inside, outside] = [await colleague(at, 'North Person'), await colleague(at, 'South Person')];
  await say(at, 'Hello');
  const conversation = await chatOf(at);
  const team = await by(at, at.owner, { action: 'team', name: 'North', members: [inside.id] });
  await by(at, at.owner, {
    action: 'assign',
    conversation,
    member: inside.id,
    team: team.id,
    note: 'Better placed to help',
  });
  const refused = await by(at, outside, { action: 'take', conversation }).catch((error: unknown) => error);
  expect(refused).toMatchObject({ status: 404, code: 'missing' });
  expect(JSON.stringify(refused)).not.toContain('North Person');
  await expect(readConversation(outside.id, at.workspace, conversation)).rejects.toMatchObject({
    status: 404,
    detail: { subject: conversation },
  });
  expect(await refusals(at, outside)).toEqual([`take:${conversation}`, `conversation.read:${conversation}`]);
});

test('PH-C13 · an owner or a manager takes a chat over before writing to its customer', async () => {
  const at = await shop('Take over shop');
  const seller = await colleague(at, 'Rana Seller');
  const manager = await colleague(at, 'Omar Manager', 'manager');
  await say(at, 'Is it open today?');
  const conversation = await chatOf(at);
  await by(at, seller, { action: 'take', conversation });

  for (const lead of [at.owner, manager]) {
    const refused = { status: 409, code: 'ownedByOther', detail: { owner: 'Rana Seller' } };
    await expect(written(at, lead, conversation, 'Yes, until nine.')).rejects.toMatchObject(refused);
    await expect(byHand(at, lead, conversation, 'Still thinking?')).rejects.toMatchObject(refused);
    await expect(
      previewManual(
        lead.id,
        at.workspace,
        previewMessage.parse({
          action: 'preview-message',
          conversation,
          due: later(60),
          text: 'Still thinking?',
        }),
      ),
    ).rejects.toMatchObject(refused);
    await expect(by(at, lead, { action: 'take', conversation })).rejects.toMatchObject({
      code: 'alreadyTaken',
      detail: { owner: 'Rana Seller' },
    });
  }
  expect(sentTimes('Yes, until nine.')).toBe(0);
  await written(at, manager, conversation, 'Say we close at nine', { private: true });
  expect((await held(at, conversation)).assignee).toBe(seller.id);

  await by(at, manager, { action: 'take', conversation, from: seller.id, note: 'Better placed to help' });
  expect((await held(at, conversation)).assignee).toBe(manager.id);
  await written(at, manager, conversation, 'Yes, until nine.');
  await work();
  expect(sentTimes('Yes, until nine.')).toBe(1);
  expect((await moves(at, conversation)).at(-1)).toEqual({
    actor: manager.id,
    action: 'conversation.taken',
    detail: {
      before: { assignee: seller.id },
      after: { assignee: manager.id },
      note: expect.any(String),
    },
  });
  // The one who had it finds out who has it now.
  await expect(written(at, seller, conversation, 'Until nine')).rejects.toMatchObject({
    code: 'alreadyTaken',
    detail: { owner: 'Omar Manager' },
  });
});

test('PH-C13 · sending a failed reply again in a colleague’s chat also needs a take-over', async () => {
  const at = await shop('Send again shop');
  const seller = await colleague(at, 'Rana Seller');
  await say(at, 'Is it open today?');
  const conversation = await chatOf(at);
  const { id } = await written(at, seller, conversation, 'Yes, until nine.');
  await work();
  await asOwner("update messages set state='failed',failure='refused' where id=$1", [id]);
  const again = { action: 'delivery', message: id, step: 'resend' };
  await expect(by(at, at.owner, again)).rejects.toMatchObject({
    status: 409,
    code: 'ownedByOther',
    detail: { owner: 'Rana Seller' },
  });
  expect(await state(at, id)).toEqual({ state: 'failed', failure: 'refused' });
  await by(at, at.owner, { action: 'take', conversation, from: seller.id, note: 'Better placed to help' });
  await by(at, at.owner, again);
  expect((await state(at, id)).state).toBe('sending');
});

test('PH-C13 · a reply that did go out is confirmed when it is repeated, whoever has the chat by then', async () => {
  const at = await shop('Lost answer shop');
  const [seller, manager] = [
    await colleague(at, 'Rana Seller'),
    await colleague(at, 'Omar Manager', 'manager'),
  ];
  await say(at, 'Is it open today?');
  const conversation = await chatOf(at);
  const request = crypto.randomUUID();
  const lastMessage = await latestOf(at, conversation);
  const same = { action: 'reply', conversation, text: 'Yes, we are here until nine.', lastMessage, request };
  const [first, twin] = await Promise.all([by(at, seller, same), by(at, seller, same)]);
  expect(twin).toEqual(first);
  await by(at, manager, { action: 'take', conversation, from: seller.id, note: 'Better placed to help' });
  expect(await by(at, seller, same)).toEqual(first);
  await expect(by(at, seller, { ...same, text: 'Until ten.' })).rejects.toMatchObject({ code: 'changed' });
  await work();
  expect(sentTimes('Yes, we are here until nine.')).toBe(1);
});

test('PH-C13 · planning the same message twice makes one plan, also after the chat has moved on', async () => {
  const at = await followed('Repeated plan shop');
  const conversation = await chatOf(at);
  const [seller, other] = [await colleague(at, 'Rana Seller'), await colleague(at, 'Sami Two')];
  await by(at, at.owner, {
    action: 'assign',
    conversation,
    member: seller.id,
    note: 'Better placed to help',
  });
  const plan = {
    action: 'plan-message',
    conversation,
    due: later(60),
    text: 'Shall I put one aside for you?',
    request: crypto.randomUUID(),
  };
  const [first, twin] = await Promise.all([by(at, seller, plan), by(at, seller, plan)]);
  expect(twin).toEqual(first);
  await by(at, seller, { action: 'assign', conversation, member: other.id, note: 'Better placed to help' });
  expect(await by(at, seller, plan)).toEqual(first);
  await expect(by(at, other, plan)).rejects.toMatchObject({ status: 409, code: 'changed' });
  expect((await plans(at)).filter(({ workflow }) => workflow === 'manual')).toHaveLength(1);
});

test('PH-C13 · a decision made on an old screen is refused and names the person who has the chat', async () => {
  const at = await shop('Old screen shop');
  const [one, two] = [await colleague(at, 'First Person'), await colleague(at, 'Next Person')];
  const manager = await colleague(at, 'Lead Person', 'manager');
  await say(at, 'Hello');
  const conversation = await chatOf(at);
  await by(at, one, { action: 'take', conversation });
  // Both leads saw First Person. The first of them moves it on.
  await by(at, at.owner, {
    action: 'assign',
    conversation,
    member: two.id,
    owner: one.id,
    note: 'Better placed to help',
  });
  const late = { status: 409, code: 'alreadyTaken', detail: { owner: 'Next Person' } };
  await expect(
    by(at, manager, { action: 'assign', conversation, member: manager.id, owner: one.id }),
  ).rejects.toMatchObject(late);
  await expect(by(at, manager, { action: 'take', conversation, from: one.id })).rejects.toMatchObject(late);
  await expect(
    by(at, one, { action: 'assign', conversation, member: manager.id, owner: one.id }),
  ).rejects.toMatchObject(late);
  expect((await held(at, conversation)).assignee).toBe(two.id);
  await by(at, at.owner, {
    action: 'assign',
    conversation,
    member: null,
    owner: two.id,
    note: 'Better placed to help',
  });
  await expect(
    by(at, manager, { action: 'assign', conversation, member: one.id, owner: two.id }),
  ).rejects.toMatchObject({ status: 409, code: 'changed' });
  expect((await held(at, conversation)).assignee).toBeNull();
  // A colleague's chat is still not theirs to give away.
  await by(at, one, { action: 'take', conversation });
  await expect(
    by(at, two, { action: 'assign', conversation, member: two.id, owner: one.id }),
  ).rejects.toMatchObject({ status: 403 });
});

test('PH-H4 · the customer’s waiting time survives every change of owner', async () => {
  const at = await shop('Waiting shop');
  const [one, two] = [await colleague(at, 'Waiting One'), await colleague(at, 'Waiting Two')];
  const manager = await colleague(at, 'Waiting Lead', 'manager');
  await say(at, 'Can someone help me?');
  const conversation = await chatOf(at);
  const since = (await held(at, conversation)).waiting_since;
  expect(since).not.toBeNull();
  const clock = () =>
    query(
      at.workspace,
      'select waiting_since,due_at,warned_at from inbox_escalations where conversation_id=$1',
      [conversation],
    );
  const counted = await clock();
  const steps: [User, object][] = [
    [one, { action: 'take', conversation }],
    [one, { action: 'assign', conversation, member: two.id, note: 'He asked about sizes' }],
    [manager, { action: 'take', conversation, from: two.id, note: 'Better placed to help' }],
    [at.owner, { action: 'assign', conversation, member: one.id, note: 'Better placed to help' }],
    [at.owner, { action: 'assign', conversation, member: null, note: 'Better placed to help' }],
  ];
  for (const [who, step] of steps) {
    await by(at, who, step);
    expect((await held(at, conversation)).waiting_since, JSON.stringify(step)).toEqual(since);
  }
  await by(at, at.owner, {
    action: 'routing',
    autoAssign: true,
    awayReply: { on: false, en: '', ar: '' },
  });
  await query(at.workspace, 'update memberships set seen_at=now() where user_id=$1', [one.id]);
  await drainQueue({ workspace_id: at.workspace } as never);
  expect(await held(at, conversation)).toMatchObject({ assignee: one.id, waiting_since: since });
  expect(await clock()).toEqual(counted);
  await written(at, one, conversation, 'Yes, I am here.');
  expect((await held(at, conversation)).waiting_since).toBeNull();
});

test('PH-H4 · taking or being given a chat stops its automatic follow-up and keeps what a person planned', async () => {
  for (const [name, hand] of [
    [
      'Given shop',
      (at, conversation, seller) =>
        by(at, at.owner, {
          action: 'assign',
          conversation,
          member: seller.id,
          note: 'Better placed to help',
        }) as Promise<unknown>,
    ],
    [
      'Taken over shop',
      async (at, conversation) => {
        const manager = await colleague(at, 'Omar Lead', 'manager');
        await by(at, manager, {
          action: 'take',
          conversation,
          from: at.owner.id,
          note: 'Better placed to help',
        });
      },
    ],
  ] as [string, (at: LiveShop, conversation: string, seller: User) => Promise<unknown>][]) {
    const at = await followed(name);
    const conversation = await chatOf(at);
    const seller = await colleague(at, 'Rana Seller');
    await byHand(at, at.owner, conversation, 'Shall I put one aside for you?');
    // Back in the shared queue, nobody has it yet, so both messages stay.
    await by(at, at.owner, { action: 'assign', conversation, member: null, note: 'Better placed to help' });
    expect((await plans(at)).map(({ state: kept }) => kept)).toEqual(['scheduled', 'scheduled']);
    await by(at, at.owner, { action: 'take', conversation });
    expect(await plans(at)).toMatchObject([
      { workflow: 'unanswered', state: 'stopped', reason: 'staffTook' },
      { workflow: 'manual', state: 'scheduled', reason: null },
    ]);
    await hand(at, conversation, seller);
    const [{ assignee }] = await query<{ assignee: string }>(
      at.workspace,
      'select assignee from conversations where id=$1',
      [conversation],
    );
    expect(assignee).not.toBe(at.owner.id);
    const seen = await readConversation(assignee, at.workspace, conversation);
    expect(seen.outreach.find(({ workflow }) => workflow === 'manual')).toMatchObject({
      state: 'scheduled',
      planned_by: at.owner.name,
    });
    await planNow();
    expect(await plans(at), 'the same silence is not followed up again').toHaveLength(2);
  }
});

test('PH-H4 · an automatic follow-up that is already on its way out is held back when someone takes the chat', async () => {
  const at = await followed('On its way shop');
  const conversation = await chatOf(at);
  const seller = await colleague(at, 'Rana Seller');
  await dueNow(at);
  const [{ id }] = await plans(at);
  await sendOutreach({ workspace_id: at.workspace, subject: id } as never);
  expect(await plans(at)).toMatchObject([{ state: 'sent' }]);
  const outside = live.server.messages.length;
  await by(at, at.owner, {
    action: 'assign',
    conversation,
    member: seller.id,
    note: 'Better placed to help',
  });
  await now(at.workspace);
  await work();
  const [row] = await plans(at);
  expect(row).toMatchObject({ state: 'stopped', reason: 'staffTook' });
  expect(await state(at, row.message_id!)).toEqual({ state: 'failed', failure: 'heldBack' });
  expect(live.server.messages).toHaveLength(outside);
});

test('PH-C13 · a message planned by somebody who may no longer write to customers does not go', async () => {
  for (const [name, change] of [
    ['Leaver shop', { action: 'revoke' }],
    ['Bookkeeper shop', { action: 'member', role: 'finance' }],
  ] as const) {
    const { at } = await relaxed(name);
    const [seller, other] = [await colleague(at, 'Rana Seller'), await colleague(at, 'Sami Two')];
    await say(at, 'Do you have a small helmet?');
    const conversation = await chatOf(at);
    await by(at, seller, { action: 'take', conversation });
    await byHand(at, seller, conversation, `My own offer from ${name}`);
    await by(at, seller, { action: 'assign', conversation, member: other.id, note: 'Off for the day' });
    await byHand(at, other, conversation, `Our offer from ${name}`);
    await by(at, at.owner, { ...change, member: seller.id });
    const reasons = (await plans(at)).map(({ state: now, reason }) => [now, reason]);
    expect(reasons).toEqual([
      ['task', 'staffLeft'],
      ['scheduled', null],
    ]);
    // It waits as a task without the words going out in that name.
    expect(await query(at.workspace, 'select owner_id,note from tasks')).toEqual([
      { owner_id: other.id, note: expect.stringContaining(`My own offer from ${name}`) },
    ]);
    await dueNow(at);
    await now(at.workspace);
    await work();
    expect(sentTimes(`My own offer from ${name}`)).toBe(0);
  }
});

test('PH-C13 · staff see that a website visitor is typing, until the message comes or the typing stops', async () => {
  const at = await shop('Typing shop');
  const seller = await colleague(at, 'Rana Seller');
  const inbox = live.server.addInbox(at.account, { name: 'Website', channel_type: 'Channel::WebWidget' });
  await catchUp({ workspace_id: at.workspace } as never);
  const chat = live.server.chat(at.account, inbox.id, at.customer);
  // Someone who has not written yet is nobody's customer, so typing alone opens no chat.
  await at.deliver(live.server.typing(true, chat));
  expect(await query(at.workspace, 'select 1 from conversations where external_id=$1', [chat.id])).toEqual(
    [],
  );
  const writes = (content: string) =>
    at.deliver(live.server.event('message_created', chat, live.server.addMessage(chat, { content })));
  await writes('Hello');
  const [{ id }] = await query<{ id: string }>(
    at.workspace,
    'select id from conversations where external_id=$1',
    [chat.id],
  );
  const seen = async () => (await present(seller.id, at.workspace, id, false)).customer;
  const heard: string[] = [];
  const stop = await follow(
    seller.id,
    at.workspace,
    ({ presence }) => heard.push(...presence),
    () => {},
    10,
  );
  try {
    expect(await seen()).toBe(false);
    await at.deliver(live.server.typing(true, chat));
    expect(await seen()).toBe(true);
    await expect.poll(() => heard).toEqual([id]);
    await at.deliver(live.server.typing(false, chat));
    expect(await seen()).toBe(false);
    // Staff and bots who type in the message server are not the customer.
    for (const type of ['user', 'agent_bot'])
      await at.deliver(live.server.typing(true, chat, { ...at.customer, type }));
    expect(await seen()).toBe(false);
    await at.deliver(live.server.typing(true, chat));
    await writes('Do you open on Friday?');
    expect(await seen()).toBe(false);
    // A visitor who closes the page never says that the typing stopped.
    await at.deliver(live.server.typing(true, chat));
    await query(
      at.workspace,
      "update conversations set customer_typing_until=customer_typing_until-interval '30 seconds'",
    );
    expect(await seen()).toBe(false);
    expect(await query(at.workspace, "select 1 from chatwoot_events where event_name ~ 'typing'")).toEqual(
      [],
    );
  } finally {
    stop();
  }
  const other = await shop('Other typing shop');
  await expect(other.deliver(live.server.typing(true, chat))).rejects.toMatchObject({ status: 403 });
});

test('PH-C13 · when someone leaves, each of their chats keeps a record of who had it and who has it now', async () => {
  const at = await shop('Leaving shop');
  const seller = await colleague(at, 'Leaving Person');
  const other = { ...at.customer, id: 77, name: 'Yara Nabil', phone_number: '+201000000077' };
  await say(at, 'Hello');
  await say(at, 'Hi there', {}, other);
  const chats = await query<{ id: string; name: string }>(
    at.workspace,
    `select c.id,p.name from conversations c join contacts p on p.id=c.contact_id where c.channel_id is not null order by p.name`,
  );
  for (const { id } of chats) await by(at, seller, { action: 'take', conversation: id });
  await written(at, seller, chats[1].id, 'How can I help?');
  await by(at, at.owner, { action: 'revoke', member: seller.id });
  const [waiting, answered] = chats;
  expect((await held(at, waiting.id)).assignee).toBeNull();
  expect((await held(at, answered.id)).assignee).toBe(at.owner.id);
  for (const [{ id }, after] of [
    [waiting, null],
    [answered, at.owner.id],
  ] as const)
    expect((await moves(at, id)).at(-1)).toEqual({
      actor: at.owner.id,
      action: 'conversation.assigned',
      detail: { before: { assignee: seller.id }, after: { assignee: after } },
    });
});

test('PH-C2 · every message says who or what sent it', async () => {
  const at = await shop('Sender shop');
  await say(at, 'Is it in stock?');
  await reply(at, 'Yes, two are left.');
  await work();
  await say(at, 'I will bring it out', {
    message_type: 'outgoing',
    status: 'delivered',
    content_attributes: { external_echo: true },
  });
  await say(at, 'It is by the door', {
    message_type: 'outgoing',
    sender: { id: 7, type: 'user', name: 'Nour Hassan' },
  });
  await say(at, 'Thanks for writing', {
    message_type: 'outgoing',
    sender: { id: 9, type: 'agent_bot', name: 'Greeter' },
  });
  const { messages } = await only(at);
  expect(messages.map(({ sender, author, scheduled }) => ({ sender, author, scheduled }))).toEqual([
    { sender: null, author: null, scheduled: false },
    { sender: 'person', author: at.owner.name, scheduled: false },
    { sender: 'phone', author: null, scheduled: false },
    { sender: 'external', author: 'Nour Hassan', scheduled: false },
    { sender: 'automation', author: null, scheduled: false },
  ]);
  // Nothing sets this yet. A later agent that answers by itself will.
  await asOwner('update messages set by_ai=true where id=$1', [messages[4].id]);
  expect((await only(at)).messages[4].sender).toBe('ai');
});

test('PH-C2 · a message planned by hand names its planner, stays out of the figures, and tells people when it fails', async () => {
  const at = await followed('Planned by hand shop');
  const conversation = await chatOf(at);
  const [planner, seller] = [
    await colleague(at, 'Dana Planner', 'manager'),
    await colleague(at, 'Rana Seller'),
  ];
  await by(at, planner, { action: 'take', conversation, from: at.owner.id, note: 'Better placed to help' });
  await byHand(at, planner, conversation, 'Shall I put one aside for you?');
  await by(at, planner, { action: 'assign', conversation, member: seller.id, note: 'Better placed to help' });
  await dueNow(at);
  await now(at.workspace);
  await work();
  const { messages } = await only(at, seller);
  const last = messages.at(-1)!;
  expect(last).toMatchObject({
    text: 'Shall I put one aside for you?',
    sender: 'person',
    author: 'Dana Planner',
    scheduled: true,
    automated: true,
  });
  // Messages sent before their planner was kept get it from the plan.
  await asOwner('update messages set actor=null where id=$1', [last.id]);
  const upgrade = readFileSync('migrations/035-owner-trail.sql', 'utf8');
  const from = upgrade.indexOf('alter table messages no force');
  for (const step of upgrade.slice(from, upgrade.indexOf('-- A follow-up that did not')).split(';'))
    if (step.trim()) await asOwner(step);
  expect((await only(at, seller)).messages.at(-1)).toMatchObject({
    sender: 'person',
    author: 'Dana Planner',
  });
  await asOwner("update messages set state='failed',failure='refused' where id=$1", [last.id]);
  for (const who of [planner, seller])
    expect((await readWorkspace(who.id, at.workspace)).notices, who.name).toContainEqual(
      expect.objectContaining({ kind: 'failed', conversation }),
    );
  expect((await readWorkspace(at.owner.id, at.workspace)).notices).toEqual([]);
});

test('PH-C2 · a reply that began as a suggestion is marked, and says whether it was changed', async () => {
  const at = await shop('Suggestion shop');
  await say(at, 'When do you close?');
  const conversation = await chatOf(at);
  const suggest = async (text: string) => {
    const id = crypto.randomUUID();
    await query(
      at.workspace,
      "insert into ai_drafts (workspace_id,id,conversation_id,asked_by,language,text) values ($1,$2,$3,$4,'en',$5)",
      [at.workspace, id, conversation, at.owner.id, text],
    );
    return id;
  };
  await reply(at, 'We close at nine.', { draft: await suggest('We close at nine.') });
  await reply(at, 'Ten on Fridays.', { draft: await suggest('Ten on Friday.') });
  await reply(at, 'See you soon.');
  expect((await only(at)).messages.map(({ drafted }) => drafted)).toEqual([
    null,
    'unchanged',
    'edited',
    null,
  ]);
});

test('PH-C2 · the thread shows who took, gave, closed and reopened the chat, in its place among the messages', async () => {
  const at = await shop('Trail shop');
  const [one, two] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Two')];
  await say(at, 'First question');
  const conversation = await chatOf(at);
  await written(at, one, conversation, 'First answer');
  await by(at, one, { action: 'assign', conversation, member: two.id, note: 'He knows the frame' });
  const team = await by(at, at.owner, { action: 'team', name: 'Repairs', members: [two.id] });
  await by(at, at.owner, {
    action: 'assign',
    conversation,
    member: two.id,
    team: team.id,
    note: 'Better placed to help',
  });
  await by(at, at.owner, { action: 'take', conversation, from: two.id, note: 'He is at lunch' });
  await by(at, at.owner, { action: 'assign', conversation, member: null, note: 'Whoever is free' });
  await written(at, two, conversation, 'Second answer');
  await by(at, two, { action: 'resolve', conversation });
  await by(at, two, { action: 'reopen', conversation });
  await by(at, two, { action: 'resolve', conversation });
  await say(at, 'One more thing');
  await by(at, two, { action: 'resolve', conversation });

  const record = await readConversation(two.id, at.workspace, conversation);
  const told = (events: typeof record.events) =>
    events.map(({ kind, by: who, from, to, team: moved, because }) =>
      [kind, who, from, to, moved && `${moved.from}>${moved.to}`, because]
        .map((part) => part ?? '-')
        .join(' '),
    );
  const lines = [
    ...record.messages.flatMap(({ events, text }) => [...told(events), `"${text}"`]),
    ...told(record.events),
  ];
  // The message carries the time of the server it came from, so these two can stand either way round.
  const opened = lines.indexOf('reopened - - - - customerWrote');
  expect(Math.abs(opened - lines.indexOf('"One more thing"'))).toBe(1);
  lines.splice(opened, 1);
  expect(lines).toEqual([
    '"First question"',
    'taken Rana One - Rana One - -',
    '"First answer"',
    'given Rana One Rana One Sami Two - -',
    '"He knows the frame"',
    `moved ${at.owner.name} Sami Two Sami Two null>Repairs -`,
    '"Better placed to help"',
    `takenOver ${at.owner.name} Sami Two ${at.owner.name} - -`,
    '"He is at lunch"',
    `returned ${at.owner.name} ${at.owner.name} - - -`,
    '"Whoever is free"',
    'taken Sami Two - Sami Two - -',
    '"Second answer"',
    'closed Sami Two - - - -',
    'reopened Sami Two - - - -',
    'closed Sami Two - - - -',
    '"One more thing"',
    'closed Sami Two - - - -',
  ]);
});

test('PH-C2 · older pages of a long chat bring their own events, each exactly once', async () => {
  const at = await shop('Long trail shop');
  const one = await colleague(at, 'Rana One');
  await say(at, 'First question');
  const conversation = await chatOf(at);
  await written(at, one, conversation, 'First answer');
  await asOwner(
    "update tenant_audit set occurred_at=occurred_at-interval '2 days' where workspace_id=$1 and subject=$2",
    [at.workspace, conversation],
  );
  await asOwner(
    "update messages set created_at=created_at-interval '2 days' where workspace_id=$1 and conversation_id=$2",
    [at.workspace, conversation],
  );
  await asOwner(
    `insert into messages (workspace_id,id,conversation_id,direction,actor,text,created_at)
     select $1,gen_random_uuid(),$2,'note',$3,'Note '||n,now()-interval '1 day'+make_interval(mins=>n) from generate_series(1,100) n`,
    [at.workspace, conversation, one.id],
  );
  await by(at, one, { action: 'resolve', conversation });
  const newest = await readConversation(one.id, at.workspace, conversation);
  expect(newest).toMatchObject({ earlier: true });
  expect(newest.messages.flatMap(({ events }) => events)).toEqual([]);
  expect(newest.events.map(({ kind }) => kind)).toEqual(['closed']);
  const older = await readConversation(one.id, at.workspace, conversation, newest.messages[0].id);
  expect(older.messages.map(({ text, events }) => [text, events.map(({ kind }) => kind)])).toEqual([
    ['First question', []],
    ['First answer', ['taken']],
  ]);
  expect(older.events).toEqual([]);
});

test('PH-C2 · the activity log tells a private note from a reply to the customer', async () => {
  const at = await shop('Noted shop');
  await say(at, 'Hello');
  const conversation = await chatOf(at);
  await by(at, at.owner, { action: 'take', conversation });
  await written(at, at.owner, conversation, 'Ask about the size', { private: true });
  await by(at, at.owner, {
    action: 'assign',
    conversation,
    member: at.owner.id,
    note: 'Mine until Friday',
  });
  await written(at, at.owner, conversation, 'Which size?');
  const { rows } = await readActivity(
    at.owner.id,
    at.workspace,
    activityFilters.parse({ topic: 'customers' }),
  );
  expect(rows.map(({ did }) => did)).toEqual(['reply', 'note', 'note', 'assigned']);
});

test('PH-C2 · the activity log says who had a chat and who has it now', async () => {
  const at = await shop('Logged shop');
  const [one, two] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Two')];
  await say(at, 'Hello');
  const conversation = await chatOf(at);
  await by(at, one, { action: 'take', conversation });
  await by(at, one, { action: 'assign', conversation, member: two.id, note: 'Speaks French' });
  await by(at, at.owner, { action: 'assign', conversation, member: null, note: 'Better placed to help' });
  // Written before changes were kept.
  await query(
    at.workspace,
    "insert into tenant_audit (workspace_id,id,actor,action,subject) values ($1,gen_random_uuid(),$2,'conversation.assigned',$3)",
    [at.workspace, at.owner.id, conversation],
  );
  const { rows } = await readActivity(
    at.owner.id,
    at.workspace,
    activityFilters.parse({ topic: 'customers' }),
  );
  const changes = rows.filter(({ did }) => did === 'assigned');
  expect(changes.map(({ person, change }) => [person, change && { ...change, team: undefined }])).toEqual([
    [at.owner.name, null],
    [at.owner.name, { from: 'Sami Two', to: null }],
    ['Rana One', { from: 'Rana One', to: 'Sami Two' }],
    ['Rana One', { from: null, to: 'Rana One' }],
  ]);
  const [{ note }] = await query<{ note: string }>(
    at.workspace,
    "select id note from messages where direction='note' and text='Speaks French'",
  );
  expect((await moves(at, conversation))[1].detail).toEqual({
    before: { assignee: one.id },
    after: { assignee: two.id },
    note,
  });
});
