import { expect, test } from '@playwright/test';
import { act, shop } from './commerce';
import { cairoToday, liveShops, type LiveShop } from './live-shop';
import { asOwner, person, takesTurns, type User } from './people';
import { scoped } from '../src/db';
import { readConversation } from '../src/records';
import { reportFilters } from '../src/reports/filters';
import { overview } from '../src/reports/overview';
import { waitsOf } from '../src/waits';

takesTurns(test);
const live = liveShops(test);
const { query, colleague } = live;

type Written = {
  by?: User | null;
  automated?: boolean;
  byAi?: boolean;
  state?: string | null;
  imported?: boolean;
  needsAnswer?: boolean;
  from?: 'phone';
};
const office = {
  hours: [1, 2, 3, 4, 5].map((day) => ({ day, opens: '09:00', closes: '17:00' })),
  holidays: ['2026-06-03'],
  warningMinutes: 3,
  escalationMinutes: 5,
};

/**
 * A chat in a business that opens from nine to five on weekdays, with its story written by hand. The days lie after those
 * of `3.03` in `postgres.spec.ts`, whose worker would otherwise find these chats too.
 */
async function story(name: string) {
  const owner = await person(`${name} Owner`);
  const at = await shop(owner, name);
  const [one, two] = [await person(`${name} One`), await person(`${name} Two`)];
  await at.join(one, 'agent');
  await at.join(two, 'agent');
  await act(owner, at.id, { action: 'escalation-policy', policy: office });
  await asOwner('delete from reply_policies where workspace_id=$1', [at.id]);
  const chat = crypto.randomUUID();
  await asOwner(
    `insert into conversations (workspace_id,id,contact_id,channel,created_at) values ($1,$2,$3,'Inbox','2026-06-01')`,
    [at.id, chat, at.contact],
  );
  const message = async (time: string, direction: 'incoming' | 'outgoing' | 'note', extra: Written = {}) => {
    const id = crypto.randomUUID();
    const { by = direction === 'incoming' ? null : owner, from = null } = extra;
    await asOwner(
      `insert into messages (workspace_id,id,conversation_id,direction,actor,text,created_at,automated,by_ai,state,imported,needs_answer,sent_from)
       values ($1,$2,$3,$4,$5,'Words',$6,$7,$8,$9,$10,$11,$12)`,
      [
        at.id,
        id,
        chat,
        direction,
        by?.id ?? null,
        time,
        extra.automated ?? false,
        extra.byAi ?? false,
        extra.state ?? null,
        extra.imported ?? false,
        extra.needsAnswer ?? true,
        from,
      ],
    );
    return id;
  };
  const waits = (options: object = {}) =>
    scoped(owner.id, at.id, (tx) => waitsOf(tx, at.id, { chats: [chat], ...options }));
  const row = async () =>
    (await asOwner('select * from inbox_escalations where conversation_id=$1', [chat])) as {
      rows: { waiting_since: Date }[];
    };
  return { at, owner, one, two, chat, message, waits, row };
}

test('PH-S5 · the first reply is timed from the first message until a person’s reply was really sent', async () => {
  const { one, two, message, waits, row } = await story('First');
  // Monday, half an hour before the shop opens. More messages belong to the same wait.
  await message('2026-06-01T08:30:00Z', 'incoming');
  await message('2026-06-01T09:10:00Z', 'incoming');
  // Nothing here has told the customer anything from a person.
  await message('2026-06-01T09:11:00Z', 'outgoing', { by: null, automated: true });
  await message('2026-06-01T09:12:00Z', 'outgoing', { by: null, automated: true, byAi: true });
  await message('2026-06-01T09:12:30Z', 'outgoing', { by: null, byAi: true });
  await message('2026-06-01T09:13:00Z', 'note');
  await message('2026-06-01T09:14:00Z', 'outgoing', { imported: true });
  for (const state of ['failed', 'queued', 'sending', 'unsure'])
    await message('2026-06-01T09:15:00Z', 'outgoing', { state });
  expect(await waits()).toMatchObject([{ open: true, reply: null, first: true }]);
  expect((await row()).rows).toMatchObject([{ waiting_since: new Date('2026-06-01T08:30:00Z') }]);

  const reply = await message('2026-06-01T09:20:00Z', 'outgoing', { by: one, state: 'sent' });
  await message('2026-06-01T09:21:00Z', 'outgoing', { by: two, state: 'delivered' });
  expect(await waits()).toEqual([
    {
      conversation: expect.any(String),
      since: '2026-06-01T08:30:00.000Z',
      until: '2026-06-01T09:20:00.000Z',
      open: false,
      reply,
      by: one.id,
      name: 'First One',
      first: true,
      elapsed: 50 * 60,
      working: 20 * 60,
      target: 5,
      late: true,
      asked: false,
    },
  ]);
  expect((await row()).rows).toEqual([]);
});

test('PH-S5 · a message that needs nobody starts no wait until a person is asked for', async () => {
  const { at, owner, one, chat, message, waits, row } = await story('Asked');
  await message('2026-06-01T10:00:00Z', 'incoming', { needsAnswer: false });
  await message('2026-06-01T10:01:00Z', 'outgoing', { by: null, automated: true, byAi: true, state: 'sent' });
  const asks = await message('2026-06-01T10:30:00Z', 'incoming', { needsAnswer: false });
  expect(await waits()).toEqual([]);
  expect((await row()).rows).toEqual([]);

  await scoped('', at.id, (tx) => tx.query('update messages set needs_answer=true where id=$1', [asks]));
  expect((await row()).rows).toMatchObject([{ waiting_since: new Date('2026-06-01T10:30:00Z') }]);
  expect(await asOwner('select waiting_since from conversations where id=$1', [chat])).toMatchObject({
    rows: [{ waiting_since: new Date('2026-06-01T10:30:00Z') }],
  });
  await message('2026-06-01T10:34:00Z', 'outgoing', { by: one });
  // Working time runs from the request. The whole time runs from the first thing the customer wrote.
  expect(await waits()).toMatchObject([{ first: true, working: 4 * 60, elapsed: 34 * 60, late: false }]);
  // The opening hours before the request were not a wait for a person, and the thread must not say so.
  const { messages } = await readConversation(owner.id, at.id, chat);
  expect(messages.at(-1)!.waited).toMatchObject({ asked: true });
});

test('PH-S5 · asking for a person in a closed chat opens it, unless the question is older than the closing', async () => {
  const { at, chat, message } = await story('Closed and asked');
  const early = await message('2026-06-01T10:00:00Z', 'incoming', { needsAnswer: false });
  await asOwner(
    `update conversations set resolved_at='2026-06-01T10:01:00Z',
       resolved_arrival=(select max(arrival) from messages where conversation_id=$1) where id=$1`,
    [chat],
  );
  const late = await message('2026-06-01T11:00:00Z', 'incoming', { needsAnswer: false });
  const ask = async (id: string) => {
    await scoped('', at.id, (tx) => tx.query('update messages set needs_answer=true where id=$1', [id]));
    const { rows } = await asOwner(
      'select resolved_at is null open,waiting_since from conversations where id=$1',
      [chat],
    );
    return rows[0];
  };
  expect(await ask(early)).toEqual({ open: false, waiting_since: null });
  expect(await ask(late)).toEqual({ open: true, waiting_since: new Date('2026-06-01T11:00:00Z') });
});

test('PH-S6 · every later reply has a wait of its own, and handing the chat over keeps the clock running', async () => {
  const { at, one, two, chat, message, waits } = await story('Later');
  await message('2026-06-01T10:00:00Z', 'incoming');
  await message('2026-06-01T10:02:00Z', 'outgoing', { by: one });
  await message('2026-06-01T11:00:00Z', 'incoming');
  await message('2026-06-01T11:03:00Z', 'incoming');
  await asOwner(
    `insert into conversation_transfers (workspace_id,conversation_id,at,from_user,to_user,cause)
     values ($1,$2,'2026-06-01T11:05:00Z',$3,$4,'routed')`,
    [at.id, chat, one.id, two.id],
  );
  await message('2026-06-01T11:10:00Z', 'outgoing', { by: two });
  // Written after closing time on Tuesday. Wednesday is a holiday.
  await message('2026-06-02T16:58:00Z', 'incoming');
  await message('2026-06-04T09:02:00Z', 'outgoing', { by: null, from: 'phone' });
  const found = await waits();
  expect(
    found.map(({ by, first, elapsed, working, late }) => [by, first, elapsed / 60, working / 60, late]),
  ).toEqual([
    [one.id, true, 2, 2, false],
    [two.id, false, 10, 10, true],
    [null, false, 2 * 1440 - 7 * 60 - 56, 4, false],
  ]);
  // A report asks for the waits that began in its own days.
  expect(await waits({ from: new Date('2026-06-02T00:00:00Z') })).toHaveLength(1);
  expect(await waits({ until: new Date('2026-06-02T00:00:00Z') })).toHaveLength(2);
});

test('PH-S6 · closing a chat ends the wait without a reply, and the next answer is still the first', async () => {
  const { at, owner, one, chat, message, waits } = await story('Closed');
  await message('2026-06-01T10:00:00Z', 'incoming');
  await asOwner(
    `insert into tenant_audit (workspace_id,id,actor,action,subject,occurred_at)
     values ($1,gen_random_uuid(),$2,'conversation.resolved',$3,'2026-06-01T10:01:00Z')`,
    [at.id, owner.id, chat],
  );
  await asOwner(
    `update conversations set resolved_at='2026-06-01T10:01:00Z',waiting_since=null,
       resolved_arrival=(select max(arrival) from messages where conversation_id=$1) where id=$1`,
    [chat],
  );
  await message('2026-06-02T10:00:00Z', 'incoming');
  await message('2026-06-02T10:04:00Z', 'outgoing', { by: one });
  expect(await waits()).toMatchObject([
    { reply: null, open: false, by: null, elapsed: 60 },
    { by: one.id, first: true, open: false, elapsed: 240, working: 240 },
  ]);
});

test('PH-S6 · new opening hours or a new target leave finished waits as they were', async () => {
  const { at, owner, one, message, waits } = await story('Changed');
  await message('2026-06-01T16:58:00Z', 'incoming');
  await message('2026-06-02T09:02:00Z', 'outgoing', { by: one });
  const before = await waits();
  expect(before).toMatchObject([{ working: 240, target: 5, late: false }]);
  const always = [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, opens: '00:00', closes: '00:00' }));
  const policy = { ...office, hours: always, warningMinutes: 1, escalationMinutes: 2 };
  await act(owner, at.id, { action: 'escalation-policy', policy });
  expect(await waits()).toEqual(before);
  // What is answered from now on follows the new settings, also when the customer began to wait before.
  const now = Date.now();
  await message(new Date(now - 180_000).toISOString(), 'incoming');
  await message(new Date(now + 60_000).toISOString(), 'outgoing', { by: one });
  expect((await waits()).at(-1)).toMatchObject({ working: 240, target: 2, late: true });
});

test('PH-S6 · the thread says for every reply how long the customer waited, and shows a wait that still runs', async () => {
  const { at, owner, one, two, chat, message } = await story('Thread');
  await message('2026-06-01T08:30:00Z', 'incoming');
  const first = await message('2026-06-01T09:03:00Z', 'outgoing', { by: one });
  const extra = await message('2026-06-01T09:04:00Z', 'outgoing', { by: one });
  await message('2026-06-01T10:00:00Z', 'incoming');
  const second = await message('2026-06-01T10:10:00Z', 'outgoing', { by: two });
  const read = async () => readConversation(owner.id, at.id, chat);
  const { messages, waiting } = await read();
  expect(waiting).toBeNull();
  const said = Object.fromEntries(
    messages.map(({ id, waited, author }) => [id, waited && { ...waited, author }]),
  );
  expect(said[first]).toEqual({
    first: true,
    elapsed: 33 * 60,
    working: 3 * 60,
    late: false,
    asked: false,
    author: 'Thread One',
  });
  expect(said[second]).toEqual({
    first: false,
    elapsed: 600,
    working: 600,
    late: true,
    asked: false,
    author: 'Thread Two',
  });
  // Nobody was waiting for this one.
  expect(said[extra]).toBeNull();
  await message('2026-06-02T16:58:00Z', 'incoming');
  // Three of the five minutes fall on the next working day, after the holiday.
  expect((await read()).waiting).toEqual({
    since: '2026-06-02T16:58:00.000Z',
    due: '2026-06-04T09:03:00Z',
  });
});

const say = async (at: LiveShop, text: string) => at.deliver((await at.says(text)).event);
test('PH-S5 · a reply counts from the moment it left, and one that failed never counted', async () => {
  const at = await live.shop('Leaving shop');
  const agent = await colleague(at, 'Rana One');
  await query(at.workspace, 'update workspaces set auto_assign=false');
  await say(at, 'Is it ready?');
  const { conversation, latest } = await live.only(at);
  await act(agent, at.workspace, {
    action: 'reply',
    conversation: conversation.id,
    text: 'It is.',
    lastMessage: latest,
    request: crypto.randomUUID(),
  });
  const waits = () =>
    scoped(agent.id, at.workspace, (tx) => waitsOf(tx, at.workspace, { chats: [conversation.id] }));
  const clock = () =>
    query(at.workspace, 'select 1 from inbox_escalations where conversation_id=$1', [conversation.id]);
  expect(await waits()).toMatchObject([{ open: true }]);
  expect(await clock()).toHaveLength(1);
  await live.work();
  expect(await waits()).toMatchObject([{ open: false, by: agent.id, first: true }]);
  expect(await clock()).toEqual([]);
  await asOwner("update messages set state='failed' where conversation_id=$1 and direction='outgoing'", [
    conversation.id,
  ]);
  expect(await waits()).toMatchObject([{ open: true }]);
  expect(await clock()).toHaveLength(1);
});

test('PH-S5 · a reply that the provider refused counts from the moment it was sent again', async () => {
  const at = await live.shop('Refused shop');
  await query(at.workspace, 'update workspaces set auto_assign=false');
  await say(at, 'Is it ready?');
  const { id } = await live.reply(at, 'Ready since noon');
  await live.work();
  const sent = live.server.messages.find(({ content }) => content === 'Ready since noon')!;
  sent.status = 'failed';
  const chat = live.server.chat(at.account, at.inbox.id, at.customer);
  await at.deliver(live.server.event('message_updated', chat, sent));
  expect(await live.state(at, id)).toMatchObject({ state: 'failed' });
  // An hour goes by before somebody sees it.
  await asOwner(
    `update messages set created_at=created_at-interval '1 hour',attempted_at=attempted_at-interval '1 hour'
     where workspace_id=$1`,
    [at.workspace],
  );
  await act(at.owner, at.workspace, { action: 'delivery', message: id, step: 'resend' });
  await live.work();
  expect(await live.state(at, id)).toMatchObject({ state: 'sent' });
  const { conversation } = await live.only(at);
  const [wait] = await scoped(at.owner.id, at.workspace, (tx) =>
    waitsOf(tx, at.workspace, { chats: [conversation.id] }),
  );
  expect(wait).toMatchObject({ reply: id, open: false });
  expect(wait.elapsed).toBeGreaterThanOrEqual(3600);
});

test('PH-S5 · the report takes a reply for the first one only when it has left', async () => {
  const at = await live.shop('Report shop');
  await query(at.workspace, 'update workspaces set auto_assign=false');
  await say(at, 'Is it ready?');
  await live.reply(at, 'It is.');
  const replies = async () => {
    const today = new URLSearchParams({ from: cairoToday(), through: cairoToday() });
    const report = await overview(at.owner.id, at.workspace, reportFilters(today));
    return report.staff.reduce((sum, row) => sum + row.replies, 0);
  };
  expect(await replies()).toBe(0);
  await live.work();
  expect(await replies()).toBe(1);
});
