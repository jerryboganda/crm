import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { generateVAPIDKeys } from 'web-push';
import { act } from './commerce';
import { fakePush } from './fake-push';
import { cairoToday, liveShops, type LiveShop } from './live-shop';
import { paidShops } from './paid-shop';
import { asOwner, operator, person, takesTurns, type User, withoutMail } from './people';
import { ar, en } from '../app/language';
import { watchHealth } from '../src/care';
import { actCase, caseAction, caseCategories } from '../src/cases';
import { productionProblems, pushKeys } from '../src/config';
import { scoped } from '../src/db';
import { actDevices, deviceAction, devicesOf } from '../src/devices';
import { runJobs } from '../src/jobs';
import { follow, present } from '../src/live';
import { noticeGroups, noticeKinds, type NoticeKind } from '../src/notice-kinds';
import { queueAlerts } from '../src/push';
import { deliverStaffReminders } from '../src/reminders';
import { notify } from '../src/routing';
import { digestOf } from '../src/tokens';
import { handlers, runOnce } from '../src/worker';
import { readWorkspace } from '../src/workspace';

takesTurns(test);
const live = liveShops(test);
const { shop, query, colleague, only } = live;
const { market, price, limits, counts } = paidShops(live);

let push: Awaited<ReturnType<typeof fakePush>>;
const keys = generateVAPIDKeys();
const setKeys = () => {
  process.env.CRM_VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.CRM_VAPID_PRIVATE_KEY = keys.privateKey;
};
const dropKeys = () => {
  delete process.env.CRM_VAPID_PUBLIC_KEY;
  delete process.env.CRM_VAPID_PRIVATE_KEY;
};
test.beforeAll(async () => {
  push = await fakePush();
  setKeys();
});
test.afterAll(async () => {
  dropKeys();
  await push.close();
});
test.afterEach(() => expect(push.faults).toEqual([]));

const iphone =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
async function signIn({ id }: { id: string }) {
  const session = crypto.randomUUID();
  await asOwner(
    `insert into session (id,token,"userId","expiresAt","createdAt","updatedAt")
     values ($1,$1,$2,now()+interval '12 hours',now(),now())`,
    [session, id],
  );
  return { id, sessionId: session };
}
type Signed = Awaited<ReturnType<typeof signIn>>;
const ask = (who: Signed, data: object, { place = null as string | null, agent = iphone } = {}) =>
  actDevices(who, { place, agent }, deviceAction.parse(data));
/** Signs someone in on a phone of their own and turns notifications on there. */
async function phoneOf(user: { id: string }, name: string, extra: { locale?: string; place?: string } = {}) {
  const who = await signIn(user);
  const address = push.phone(name);
  await ask(who, { action: 'on', address, locale: extra.locale ?? 'en' }, { place: extra.place ?? null });
  return { ...who, address };
}
const phones = async (who: Signed) => (await devicesOf(who)).devices;

const pushes = (at: { workspace: string }) =>
  query<{ kind: string; subject: string; run_at: Date; failed_at: Date | null }>(
    at.workspace,
    "select kind,subject,run_at,failed_at from jobs where kind like 'push.%' order by subject",
  );
const send = async (at: { workspace: string }) => {
  await query(at.workspace, "update jobs set run_at=now() where failed_at is null and kind like 'push.%'");
  await runJobs(handlers, 64);
};
const say = async (at: LiveShop, text: string, contact?: typeof at.customer) =>
  at.deliver((await at.says(text, {}, contact)).event);
const chats = async (at: LiveShop) =>
  (
    await query<{ id: string }>(
      at.workspace,
      'select id from conversations where channel_id is not null order by created_at',
    )
  ).map(({ id }) => id);
const second = { id: 901, name: 'Second Customer', phone_number: '+201000000902' };
const noticed = async (at: { workspace: string }, who: { id: string }) =>
  ((await readWorkspace(who.id, at.workspace)) as { notices: { kind: string; conversation: string }[] })
    .notices;

/** A business where one agent holds the only chat, with a phone that is told. */
async function held(name: string) {
  const at = await shop(name);
  const agent = await colleague(at, `${name} agent`);
  await query(at.workspace, 'update workspaces set auto_assign=false');
  await say(at, 'Is the red bicycle still there?');
  const [conversation] = await chats(at);
  await act(agent, at.workspace, { action: 'take', conversation });
  const phone = await phoneOf(agent, name);
  return { at, agent, conversation, phone };
}

test('PH-M6 · a new message reaches the phone of the person who holds the chat, without a word of it', async () => {
  const { at, conversation } = await held('Bicycle shop');
  const bystander = await colleague(at, 'Quiet colleague');
  await phoneOf(bystander, 'quiet colleague');
  await say(at, 'And how much is the blue one?');
  await send(at);
  const [notice, ...more] = push.on('Bicycle shop');
  expect(more).toEqual([]);
  expect(notice).toMatchObject({
    title: en.noticeMessage,
    body: 'Bicycle shop',
    tag: conversation,
    lang: 'en',
    dir: 'ltr',
  });
  const url = new URL(notice.url, 'https://crm.example.test');
  expect(url.origin).toBe('https://crm.example.test');
  expect(url.pathname).toBe(`/inbox/${conversation}`);
  expect(url.searchParams.get('workspace')).toBe(at.workspace);
  expect(url.searchParams.get('message')).toMatch(/^[0-9a-f-]{36}$/);
  expect(JSON.stringify(notice)).not.toMatch(/Mona|blue|2010/);
  expect(push.on('quiet colleague')).toEqual([]);
  const { headers } = push.arrived.find(({ phone }) => phone === 'Bicycle shop')!;
  expect(headers.urgency).toBe('high');
  // The push service can tell two notices about one chat apart from others, and learns nothing else.
  expect(headers.topic).toMatch(/^[0-9a-f]{32}$/);
  expect(conversation).not.toContain(headers.topic.slice(0, 8));
  expect(Number(headers.ttl)).toBeGreaterThan(600);
  expect(await pushes(at)).toEqual([]);
});

test('PH-M6 · one chat never sends two notices at a time, and a second chat has its own', async () => {
  const { at, agent, phone } = await held('Tag shop');
  await say(at, 'One');
  await say(at, 'Two');
  await say(at, 'Three');
  await say(at, 'I am someone else', second);
  const [, other] = await chats(at);
  await act(agent, at.workspace, { action: 'take', conversation: other });
  await say(at, 'Still there?', second);
  expect(await pushes(at)).toHaveLength(2);
  await send(at);
  expect(
    push
      .on('Tag shop')
      .map(({ tag }) => tag)
      .sort(),
  ).toEqual((await chats(at)).sort());
  expect(await phones(phone)).toMatchObject([{ label: 'Safari, iPhone', current: true }]);
});

test('PH-M6 · an owner may allow names, and then a phone shows who wrote and what', async () => {
  const { at, agent, phone } = await held('Naming shop');
  const allow = (who: User, names: boolean) => act(who, at.workspace, { action: 'phone-notices', names });
  await expect(allow(agent, true)).rejects.toMatchObject({ status: 403 });
  expect((await readWorkspace(at.owner.id, at.workspace)).active).toMatchObject({ names_in_notices: false });
  await allow(at.owner, true);
  expect((await readWorkspace(agent.id, at.workspace)).active).toMatchObject({ names_in_notices: true });
  expect(
    await query(at.workspace, "select actor,detail from tenant_audit where action='workspace.phone-notices'"),
  ).toEqual([{ actor: at.owner.id, detail: { before: { names: false }, after: { names: true } } }]);
  await say(at, `The blue one, please. ${'Long '.repeat(80)}`);
  await send(at);
  const [first] = push.on('Naming shop');
  expect(first.title).toBe('Mona Adel');
  expect(first.body).toMatch(/^The blue one, please\. Long/);
  expect(first.body.length).toBeLessThanOrEqual(141);
  // Twelve hours later nobody has signed in on it again, so it may lie anywhere.
  await asOwner('update session set "expiresAt"=now()-interval \'1 minute\' where id=$1', [phone.sessionId]);
  await say(at, 'My address is 5 Garden Street');
  await send(at);
  expect(push.on('Naming shop')[1]).toMatchObject({ title: en.noticeMessage, body: 'Naming shop' });
});

test('PH-M6 · a phone speaks the language its owner uses', async () => {
  const { at, agent, conversation } = await held('Language school');
  await phoneOf(agent, 'arabic phone', { locale: 'ar' });
  await say(at, 'مرحبا');
  await send(at);
  expect(push.on('arabic phone')).toMatchObject([
    { title: ar.noticeMessage, body: 'Language school', lang: 'ar', dir: 'rtl', tag: conversation },
  ]);
});

test('PH-M6 · signing out, a new password and losing access each end a phone at once', async () => {
  const { at, agent, phone } = await held('Ending shop');
  const other = await phoneOf(agent, 'ending tablet');
  expect(await phones(phone)).toHaveLength(2);

  // A session that ran out is not a sign-out: the person signs in again tomorrow.
  await asOwner('update session set "expiresAt"=now()-interval \'1 minute\' where id=$1', [other.sessionId]);
  await asOwner('delete from session where id=$1', [other.sessionId]);
  expect(await phones(phone)).toHaveLength(2);
  await asOwner('delete from session where id=$1', [phone.sessionId]);
  expect((await phones(phone)).map(({ current }) => current)).toEqual([false]);

  await asOwner(
    `insert into account (id,"accountId","providerId","userId",password,"createdAt","updatedAt")
     values ($1,$2,'credential',$2,'first',now(),now())`,
    [crypto.randomUUID(), agent.id],
  );
  await asOwner('update account set "updatedAt"=now() where "userId"=$1', [agent.id]);
  expect(await phones(phone)).toHaveLength(1);
  await asOwner('update account set password=$2 where "userId"=$1', [agent.id, 'second']);
  expect(await phones(phone)).toEqual([]);

  const again = await phoneOf(agent, 'ending again');
  await say(at, 'Hello again');
  await act(at.owner, at.workspace, { action: 'revoke', member: agent.id });
  expect(await phones(again)).toEqual([]);
  await send(at);
  for (const name of ['Ending shop', 'ending tablet', 'ending again']) expect(push.on(name)).toEqual([]);
});

test('PH-M6 · a phone that its push service no longer knows is forgotten', async () => {
  for (const status of [404, 410]) {
    const { at, phone } = await held(`Gone shop ${status}`);
    push.answer(`Gone shop ${status}`, status);
    await say(at, 'Anyone?');
    await send(at);
    expect(await phones(phone)).toEqual([]);
    expect(await pushes(at)).toEqual([]);
  }
});

test('PH-M6 · a push service in trouble is tried again, then left, and never looks like our own fault', async () => {
  const { at, phone } = await held('Patient shop');
  push.answer('Patient shop', 503);
  await say(at, 'Anyone?');
  await send(at);
  expect(await pushes(at)).toMatchObject([{ failed_at: null }]);
  push.answer('Patient shop', 201);
  await send(at);
  expect(push.on('Patient shop')).toHaveLength(1);

  push.answer('Patient shop', 503);
  await say(at, 'Hello?');
  for (let turn = 0; turn < 8; turn++) await send(at);
  expect(await pushes(at)).toEqual([]);
  // A refusal for this one message does not take the phone away either.
  push.answer('Patient shop', 400);
  await say(at, 'Hello??');
  await send(at);
  expect(await pushes(at)).toEqual([]);
  expect(await phones(phone)).toHaveLength(1);
});

test('PH-M6 · what changed since is checked again before a phone rings', async () => {
  const { at, agent, conversation } = await held('Checking shop');
  await say(at, 'First');
  await act(agent, at.workspace, { action: 'read-notices', conversation });
  await send(at);
  await say(at, 'Second');
  await act(at.owner, at.workspace, { action: 'take', conversation, from: agent.id, note: 'I know them' });
  await send(at);
  expect(push.on('Checking shop')).toEqual([]);

  await act(at.owner, at.workspace, {
    action: 'assign',
    conversation,
    member: agent.id,
    note: 'Yours again',
  });
  await act(agent, at.workspace, { action: 'read-notices' });
  await query(at.workspace, "delete from jobs where kind='push.send'");
  // The chat is open in front of this person, so the phone waits for them to leave it.
  await present(agent.id, at.workspace, conversation, false);
  await say(at, 'Third');
  await send(at);
  expect(push.on('Checking shop')).toEqual([]);
  const [waits] = await pushes(at);
  expect(waits.run_at.getTime()).toBeGreaterThan(Date.now() + 10_000);
  await query(at.workspace, "update conversation_presence set here_until=now()-interval '1 second'");
  await send(at);
  expect(push.on('Checking shop')).toHaveLength(1);
});

test('PH-M6 · each person has quiet hours and chooses the kinds, for every phone they use', async () => {
  const { at, conversation, phone } = await held('Night shop');
  const minute = (from: number) => new Date(Date.now() + from * 60_000).toISOString().slice(11, 16);
  const quiet = { from: minute(-60), until: minute(60), timeZone: 'UTC' };
  expect((await devicesOf(phone)).choices).toEqual({ muted: [], quiet: null });
  await ask(phone, { action: 'choose', muted: [], quiet });
  expect((await devicesOf(phone)).choices).toEqual({ muted: [], quiet });
  await say(at, 'Are you awake?');
  await send(at);
  expect(push.on('Night shop')).toEqual([]);
  const [later] = await pushes(at);
  expect(later.subject).toContain(conversation);
  expect(Math.abs(later.run_at.getTime() - Date.now() - 60 * 60_000)).toBeLessThan(2 * 60_000);

  await ask(phone, { action: 'choose', muted: ['messages'], quiet: null });
  await send(at);
  expect(push.on('Night shop')).toEqual([]);
  await ask(phone, { action: 'choose', muted: ['due'], quiet: null });
  await say(at, 'Good morning');
  await send(at);
  expect(push.on('Night shop')).toHaveLength(1);
  for (const wrong of [
    { action: 'choose', muted: ['weather'], quiet: null },
    { action: 'choose', muted: [], quiet: { ...quiet, from: '25:00' } },
    { action: 'choose', muted: [], quiet: { ...quiet, timeZone: 'Moon/Base' } },
    // No time at all, or a whole day. The screen asks for two different times.
    { action: 'choose', muted: [], quiet: { ...quiet, until: quiet.from } },
  ])
    expect(deviceAction.safeParse(wrong).success).toBe(false);
});

test('PH-M6 · every kind of notice reaches a phone from one table, with words in both languages', async () => {
  const { at, agent, conversation } = await held('Kinds shop');
  for (const [kind, { words, group }] of Object.entries(noticeKinds) as [
    NoticeKind,
    (typeof noticeKinds)[NoticeKind],
  ][]) {
    expect([en[words], ar[words]].every((text) => typeof text === 'string' && !text.includes('{'))).toBe(
      true,
    );
    expect(Object.keys(noticeGroups)).toContain(group);
    // These stand for a state of the chat, and have tests of their own.
    if (['message', 'task', 'handover', 'reply-due', 'reply-overdue'].includes(kind)) continue;
    await act(agent, at.workspace, { action: 'read-notices' });
    await scoped('', at.workspace, (tx) => notify(tx, at.workspace, [agent.id], kind, conversation));
    await send(at);
    expect(push.on('Kinds shop').at(-1), kind).toMatchObject({ title: en[words], body: 'Kinds shop' });
  }
});

test('PH-AI16 · a chat that the agent gave up rings for its supervisor until somebody has it', async () => {
  const at = await shop('Handover shop');
  await phoneOf(at.owner, 'handover shop');
  await query(at.workspace, 'update workspaces set auto_assign=false');
  await say(at, 'Can somebody help me?');
  const [conversation] = await chats(at);
  const tell = () =>
    scoped('', at.workspace, (tx) => notify(tx, at.workspace, [at.owner.id], 'handover', conversation));
  await act(at.owner, at.workspace, { action: 'read-notices' });
  await tell();
  await send(at);
  expect(push.on('handover shop').at(-1)).toMatchObject({ title: en.noticeHandover, body: 'Handover shop' });
  const rang = push.on('handover shop').length;
  await tell();
  await act(await colleague(at, 'Handover helper'), at.workspace, { action: 'take', conversation });
  await send(at);
  expect(push.on('handover shop')).toHaveLength(rang);
});

test('PH-M6, PH-D9 and PH-AI11 · a reported payment and a case ring too, and open the page where the work is', async () => {
  const { at, agent, conversation } = await held('Desk shop');
  await query(at.workspace, 'update workspaces set names_in_notices=true');
  const finance = await colleague(at, 'Desk finance', 'finance');
  const helper = await colleague(at, 'Desk helper');
  await phoneOf(finance, 'desk finance');
  await phoneOf(helper, 'desk helper');
  const tell = (who: { id: string }, kind: NoticeKind) =>
    scoped('', at.workspace, (tx) => notify(tx, at.workspace, [who.id], kind, conversation));
  await tell(finance, 'claim');
  await tell(finance, 'paid');
  const [{ id: category }] = (await caseCategories(at.owner.id, at.workspace)).categories;
  const problem = { category, note: 'The bell came loose', due: 'tomorrow', owner: helper.id };
  await actCase(agent.id, at.workspace, caseAction.parse({ action: 'open', conversation, ...problem }));
  await send(at);
  const place = ({ url }: { url: string }) => new URL(url, 'https://crm.example.test').pathname;
  // Whoever only checks payments may not open the chat, so the phone does not name the customer either.
  const checks = push.on('desk finance');
  expect(checks).toMatchObject([{ title: en.noticeClaim, body: 'Desk shop' }]);
  expect(place(checks[0])).toBe('/sales/review');
  const helps = push.on('desk helper');
  expect(helps).toMatchObject([{ body: en.noticeCase }]);
  expect(place(helps[0])).toBe('/cases');
});

test('PH-M7 · one line stands for each chat that waits for its holder, and goes when it is answered', async () => {
  const { at, agent, conversation } = await held('Waiting shop');
  expect(await noticed(at, agent)).toEqual([]);
  await say(at, 'One');
  await say(at, 'Two');
  expect(await noticed(at, agent)).toMatchObject([{ kind: 'message', conversation }]);
  await act(agent, at.workspace, { action: 'read-notices', conversation });
  expect(await noticed(at, agent)).toEqual([]);
  await say(at, 'Three');
  expect(await noticed(at, agent)).toHaveLength(1);
  const rows = await query(at.workspace, "select 1 from notifications where kind='message'");
  expect(rows).toHaveLength(1);
  const { latest } = await only(at);
  await act(agent, at.workspace, {
    action: 'reply',
    conversation,
    text: 'Yes, it is',
    lastMessage: latest,
    request: crypto.randomUUID(),
  });
  expect(await noticed(at, agent)).toEqual([]);
});

test('PH-M7 · a new chat that was dealt out shows once, also after the customer writes again', async () => {
  const at = await shop('Dealing shop');
  const agent = await colleague(at, 'Dealt agent');
  await readWorkspace(agent.id, at.workspace);
  await say(at, 'Hello');
  expect(await noticed(at, agent)).toMatchObject([{ kind: 'assigned' }]);
  await say(at, 'Hello?');
  expect(await noticed(at, agent)).toMatchObject([{ kind: 'message' }]);
});

test('PH-M7 · a chat that comes back says it was handed over, and not that an old message is new', async () => {
  const { at, agent, conversation } = await held('Returning shop');
  await say(at, 'One');
  expect(await noticed(at, agent)).toMatchObject([{ kind: 'message' }]);
  await act(at.owner, at.workspace, { action: 'take', conversation, from: agent.id, note: 'I know them' });
  await act(at.owner, at.workspace, {
    action: 'assign',
    conversation,
    member: agent.id,
    note: 'Yours again',
  });
  expect(await noticed(at, agent)).toMatchObject([{ kind: 'assigned' }]);
  await send(at);
  expect(push.on('Returning shop')).toMatchObject([{ title: en.noticeAssigned }]);
});

test('PH-M7 · a page behind another tab hears when less waits too, and not only when more does', async () => {
  const { at, agent, conversation } = await held('Counting shop');
  const counts: number[] = [];
  const stop = await follow(
    agent.id,
    at.workspace,
    ({ waiting }) => waiting !== undefined && counts.push(waiting),
    () => {},
    10,
  );
  try {
    await say(at, 'One');
    await expect.poll(() => counts.at(-1)).toBe(1);
    // Answered on the phone, while the page on the laptop stays hidden.
    const { latest } = await only(at);
    await act(agent, at.workspace, {
      action: 'reply',
      conversation,
      text: 'Yes, it is',
      lastMessage: latest,
      request: crypto.randomUUID(),
    });
    await expect.poll(() => counts.at(-1)).toBe(0);
    await say(at, 'Two');
    await expect.poll(() => counts.at(-1)).toBe(1);
    await act(at.owner, at.workspace, { action: 'take', conversation, from: agent.id, note: 'I know them' });
    await expect.poll(() => counts.at(-1)).toBe(0);
  } finally {
    stop();
  }
});

test('PH-M6 · a due follow-up task rings once for its owner, and not after it is done', async () => {
  const { at, agent, conversation } = await held('Task shop');
  const run = (workspace: string, fn: Parameters<typeof scoped>[2]) => scoped('', workspace, fn) as never;
  const { id: opportunity } = await act(agent, at.workspace, {
    action: 'opportunity',
    conversation,
    name: 'Blue bicycle',
  });
  await act(agent, at.workspace, {
    action: 'followup',
    opportunity,
    note: 'Call about the blue bicycle',
    due: new Date(Date.now() + 3_600_000).toISOString(),
  });
  await asOwner("update tasks set due_at=now()-interval '1 minute' where workspace_id=$1", [at.workspace]);
  await deliverStaffReminders(run);
  await deliverStaffReminders(run);
  expect(await noticed(at, agent)).toMatchObject([{ kind: 'task', conversation }]);
  await send(at);
  expect(push.on('Task shop')).toMatchObject([{ title: en.noticeTask, body: 'Task shop' }]);
  await asOwner("update tasks set status='done' where workspace_id=$1", [at.workspace]);
  expect(await noticed(at, agent)).toEqual([]);
});

test('PH-M6 and PH-D8 · a due follow-up about a chat or a customer rings too, and one that nobody has rings for a supervisor', async () => {
  const { at, agent, conversation } = await held('Chat task shop');
  const run = (workspace: string, fn: Parameters<typeof scoped>[2]) => scoped('', workspace, fn) as never;
  const [{ contact_id: contact }] = await query<{ contact_id: string }>(
    at.workspace,
    'select contact_id from conversations where id=$1',
    [conversation],
  );
  const about = async (subject: object) => {
    const { id } = await act(agent, at.workspace, {
      action: 'followup',
      ...subject,
      note: 'Ask about the helmet',
      due: new Date(Date.now() + 3_600_000).toISOString(),
    });
    await asOwner("update tasks set due_at=now()-interval '1 minute' where id=$1", [id]);
    await deliverStaffReminders(run);
    return id;
  };
  for (const subject of [{ conversation }, { contact }]) {
    const id = await about(subject);
    expect(await noticed(at, agent)).toMatchObject([{ kind: 'task', conversation }]);
    await act(agent, at.workspace, { action: 'complete', task: id, outcome: 'reached' });
    expect(await noticed(at, agent)).toEqual([]);
  }
  // Nobody has it: whoever holds the chat hears of it, and in the shared queue a supervisor does.
  const nobodys = async () => {
    const id = await about({ conversation });
    await asOwner('delete from notifications where workspace_id=$1', [at.workspace]);
    await asOwner(
      "update tasks set owner_id=null,notified_at=null,due_at=now()-interval '1 second' where id=$1",
      [id],
    );
    await deliverStaffReminders(run);
    return id;
  };
  const alone = await nobodys();
  expect(await noticed(at, agent)).toMatchObject([{ kind: 'task', conversation }]);
  expect((await noticed(at, at.owner)).filter(({ kind }) => kind === 'task')).toEqual([]);
  await act(agent, at.workspace, { action: 'complete', task: alone, outcome: 'reached' });
  await act(at.owner, at.workspace, {
    action: 'assign',
    conversation,
    member: null,
    note: 'Anyone can take it',
  });
  await nobodys();
  expect((await noticed(at, agent)).filter(({ kind }) => kind === 'task')).toEqual([]);
  expect((await noticed(at, at.owner)).filter(({ kind }) => kind === 'task')).toMatchObject([
    { conversation },
  ]);
});

test('PH-M6 · trouble rings for the service operator, and for an owner who can fix it', async () => {
  const staff = await operator('Phone operator');
  const at = await shop('Broken shop');
  const [phone] = [await phoneOf(staff, 'operator phone'), await phoneOf(at.owner, 'owner phone')];
  await phoneOf(await colleague(at, 'Broken agent'), 'agent phone');
  // At a client's own address nothing of the service behind it may show.
  await phoneOf(staff, 'operator at client', { place: at.workspace });
  await query(at.workspace, "update channels set state='attention'");
  await watchHealth(Date.now() + 90 * 86_400_000);
  await query(at.workspace, "update jobs set run_at=now() where kind='health.tell'");
  await runJobs(handlers, 64);
  await send(at);
  const alert = { title: 'Broken shop', body: en.trouble_channel };
  expect(push.on('operator phone').filter(({ title }) => title === 'Broken shop')).toMatchObject([
    { ...alert, url: '/operator' },
  ]);
  expect(push.on('owner phone')).toMatchObject([{ ...alert, url: `/today?workspace=${at.workspace}` }]);
  expect(push.on('agent phone')).toEqual([]);
  expect(push.on('operator at client').filter(({ title }) => title === 'Broken shop')).toEqual([]);
  expect(await phones(phone)).toHaveLength(2);
});

test('PH-Q6 · without mail the phones of everyone who may change the limit ring about costs, and the log says it only then', async () => {
  const at = await market('Costly shop', ['+201000000043']);
  const [lead, muted, narrow] = [
    await colleague(at, 'Whole lead', 'manager'),
    await colleague(at, 'Muted lead', 'manager'),
    await colleague(at, 'Narrow lead', 'manager'),
  ];
  await asOwner("update memberships set scope='teams' where workspace_id=$1 and user_id=$2", [
    at.workspace,
    narrow.id,
  ]);
  const day = cairoToday();
  const look = () =>
    withoutMail(async () => {
      await asOwner(
        "insert into jobs (workspace_id,kind,subject) values ($1::uuid,'charges.watch',$1::text) on conflict do nothing",
        [at.workspace],
      );
      for (let round = 0; round < 3; round++) await runJobs(handlers, 64);
    });
  const logged = async () =>
    (
      await query<{ subject: string }>(
        at.workspace,
        "select subject from tenant_audit where action='spending.told' order by occurred_at",
      )
    ).map(({ subject }) => subject.split(':')[0]);
  await price(at, 'EG', 'marketing', '0.6');
  await limits(at, { cap: 100, currency: 'USD', warnShare: 50 });
  await counts(at, [{ day, country: 'EG', category: 'marketing' }]);
  await look();
  // Nobody has a phone, and no mail leaves, so nobody was told outside the app. Today still says it.
  expect(await logged()).toEqual([]);
  expect((await readWorkspace(lead.id, at.workspace)).spending).toMatchObject({ level: 1 });

  await phoneOf(at.owner, 'costly owner');
  await phoneOf(lead, 'costly lead', { locale: 'ar' });
  const quiet = await phoneOf(muted, 'costly muted');
  await ask(quiet, { action: 'choose', muted: ['trouble'], quiet: null });
  await phoneOf(narrow, 'costly narrow');
  await counts(at, [{ day, country: 'EG', category: 'marketing' }]);
  await look();
  const url = `/settings/costs?workspace=${at.workspace}`;
  expect(push.on('costly owner')).toMatchObject([{ title: 'Costly shop', body: en.spendingFull, url }]);
  expect(push.on('costly lead')).toMatchObject([{ title: 'Costly shop', body: ar.spendingFull, url }]);
  expect([...push.on('costly muted'), ...push.on('costly narrow')]).toEqual([]);
  expect(await logged()).toEqual(['full']);

  // The job waits through quiet hours. By then the limit may be higher, or the person may have left.
  await limits(at, { cap: 1000, currency: 'USD', warnShare: 50 });
  const month = `${day.slice(0, 7)}-01`;
  await scoped('', at.workspace, (tx) =>
    queueAlerts(tx, at.workspace, `full:${month}`, [at.owner.id, lead.id], 'push.spending'),
  );
  await send(at);
  expect(push.on('costly owner')).toHaveLength(1);
});

test('PH-M6 · a phone belongs to one person: the next one to sign in there starts without it', async () => {
  const { at, phone } = await held('Shared phone shop');
  const next = await signIn(await colleague(at, 'Next person'));
  const { endpoint } = phone.address;
  const later = await signIn(phone);
  expect(await ask(later, { action: 'seen', endpoint, locale: 'ar' })).toEqual({ known: true });
  expect(await phones(later)).toMatchObject([{ current: true }]);
  expect(await ask(next, { action: 'seen', endpoint, locale: 'en' })).toEqual({ known: false });
  expect([await phones(later), await phones(next)]).toEqual([[], []]);

  await ask(later, { action: 'on', address: phone.address, locale: 'en' });
  await ask(next, { action: 'on', address: phone.address, locale: 'en' });
  expect([await phones(later), await phones(next)]).toMatchObject([[], [{ current: true }]]);
  const [{ id }] = await phones(next);
  // A browser may give itself a new address. Only the person whose device it is can say so.
  const address = push.phone('moved phone');
  expect(await ask(later, { action: 'moved', from: endpoint, address })).toEqual({ known: false });
  expect(await ask(next, { action: 'moved', from: endpoint, address })).toEqual({ known: true });
  expect(await phones(next)).toMatchObject([{ id }]);
  await expect(ask(later, { action: 'remove', device: id })).rejects.toMatchObject({ status: 404 });
  await ask(next, { action: 'remove', device: id });
  expect(await phones(next)).toEqual([]);
});

test('PH-M6 · a browser that got a new address stays one device in the list', async () => {
  const user = await person('Same browser');
  const other = await phoneOf(user, 'other browser');
  const who = await phoneOf(user, 'before the reset');
  await ask(who, { action: 'on', address: push.phone('after the reset'), locale: 'en' });
  expect((await phones(who)).map(({ current }) => current)).toEqual([true, false]);
  expect(await phones(other)).toHaveLength(2);
});

test('PH-M6 · a person keeps ten phones, an address is checked, and what is stored opens nothing by itself', async () => {
  const user = await person('Many phones');
  for (let count = 0; count < 12; count++) await phoneOf(user, `many ${count}`);
  const who = await signIn(user);
  expect(await phones(who)).toHaveLength(10);
  const { rows } = await asOwner('select * from push_devices where user_id=$1', [user.id]);
  expect(JSON.stringify(rows)).not.toContain('/send/');
  const good = push.phone('good');
  for (const address of [
    { ...good, endpoint: 'http://192.168.1.5/push' },
    { ...good, endpoint: 'https://user:pass@push.example.test/x' },
    { ...good, endpoint: `https://push.example.test/${'x'.repeat(1100)}` },
    { ...good, keys: { ...good.keys, p256dh: randomBytes(33).toString('base64url') } },
    { ...good, keys: { ...good.keys, auth: randomBytes(8).toString('base64url') } },
  ])
    expect(deviceAction.safeParse({ action: 'on', address, locale: 'en' }).success).toBe(false);
  // Nobody opened the app there for a fortnight, so nothing is kept about it.
  await ask(who, { action: 'on', address: good, locale: 'en' });
  await asOwner(
    "update push_devices set seen_at=now()-interval '15 days' where user_id=$1 and endpoint_digest<>$2",
    [user.id, digestOf(good.endpoint)],
  );
  await runOnce(['devices']);
  expect(await phones(who)).toHaveLength(1);
});

test('PH-M6 · without keys the server says so, and with half of them it does not start', async () => {
  const user = await signIn(await person('No keys'));
  dropKeys();
  try {
    await expect(
      ask(user, { action: 'on', address: push.phone('no keys'), locale: 'en' }),
    ).rejects.toMatchObject({ status: 404 });
  } finally {
    setKeys();
  }
  const problem = 'CRM_VAPID_PUBLIC_KEY and CRM_VAPID_PRIVATE_KEY';
  const pair = { CRM_VAPID_PUBLIC_KEY: keys.publicKey, CRM_VAPID_PRIVATE_KEY: keys.privateKey };
  expect(productionProblems(pair)).not.toContain(problem);
  expect(productionProblems({})).not.toContain(problem);
  for (const wrong of [
    { CRM_VAPID_PUBLIC_KEY: keys.publicKey },
    { ...pair, CRM_VAPID_PRIVATE_KEY: 'short' },
    { ...pair, CRM_VAPID_PRIVATE_KEY: generateVAPIDKeys().privateKey },
  ])
    expect(productionProblems(wrong)).toContain(problem);
  // What the operator runs to make a pair prints two settings that the server accepts.
  const made = execFileSync(process.execPath, ['scripts/phone-keys.mjs'], { encoding: 'utf8' });
  expect(
    pushKeys(
      Object.fromEntries(
        made
          .trim()
          .split('\n')
          .map((line) => line.split('=')),
      ),
    ),
  ).not.toBeNull();
});
