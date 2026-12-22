import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { fakeChatwoot } from './fake-chatwoot';
import { asOwner, person, type User, takesTurns } from './people';
import { readAll } from './records-of';
import { catchUp, scheduleCatchUp } from '../src/catch-up';
import { receiveChatwoot } from '../src/chatwoot-webhook';
import { scoped } from '../src/db';
import { credentialsFor, integrations } from '../src/integrations';
import { runJobs } from '../src/jobs';
import { follow, present, type LiveUpdate } from '../src/live';
import { overview, reportFilters } from '../src/reporting';
import { acknowledge } from '../src/routing';
import { handlers } from '../src/worker';
import { actWorkspace, readWorkspace } from '../src/workspace';

takesTurns(test);

type Fake = Awaited<ReturnType<typeof fakeChatwoot>>;
let server: Fake;
test.beforeAll(async () => {
  server = await fakeChatwoot('messaging-platform-token');
  process.env.CRM_CHATWOOT_URL = server.url;
  process.env.CRM_CHATWOOT_PLATFORM_TOKEN = 'messaging-platform-token';
});
test.afterAll(async () => {
  delete process.env.CRM_CHATWOOT_URL;
  delete process.env.CRM_CHATWOOT_PLATFORM_TOKEN;
  await server.close();
});

const work = async (rounds = 3) => {
  for (let round = 0; round < rounds; round++) await runJobs(handlers, 64);
};
const now = (workspace: string) =>
  scoped('', workspace, (tx) => tx.query('update jobs set run_at=now() where failed_at is null'));
const query = async <T>(workspace: string, sql: string, args: unknown[] = []) =>
  (await scoped('', workspace, (tx) => tx.query<T>(sql, args))).rows;

/** A business with a live WhatsApp number, connected the way the worker does it. */
async function shop(name: string, number = `+2010${Math.floor(1e7 + Math.random() * 8.9e7)}`) {
  const owner = await person(`${name} owner`);
  const { id: workspace } = (await actWorkspace(owner, '', {
    action: 'create',
    name,
    locale: 'en',
    currency: 'GBP',
    timeZone: 'Africa/Cairo',
    template: 'retail',
  })) as { id: string };
  await work();
  const [{ external_id }] = await query<{ external_id: string }>(
    workspace,
    "select external_id from integrations where kind='chatwoot'",
  );
  const account = Number(external_id);
  const inbox = server.addInbox(account, {
    name: `${name} WhatsApp`,
    channel_type: 'Channel::Whatsapp',
    phone_number: number,
  });
  await catchUp({ workspace_id: workspace } as never);
  const deliver = async (event: object, later = 0) => {
    const secret = (await scoped('', workspace, (tx) => credentialsFor(tx, workspace, 'chatwoot')))!
      .secrets[0];
    const body = JSON.stringify(event);
    const stamp = String(Math.floor(Date.now() / 1000) + later);
    return receiveChatwoot(
      workspace,
      new Request('http://127.0.0.1/hook', {
        method: 'POST',
        body,
        headers: {
          'x-chatwoot-timestamp': stamp,
          'x-chatwoot-signature': `sha256=${createHmac('sha256', secret).update(`${stamp}.${body}`).digest('hex')}`,
        },
      }),
    );
  };
  const customer = { id: Math.floor(Math.random() * 1e9), name: 'Mona Adel', phone_number: '+201000000001' };
  const says = async (content: string, fields: object = {}, contact = customer) => {
    const chat = server.chat(account, inbox.id, contact);
    const message = server.addMessage(chat, { content, ...fields });
    return { chat, message, event: server.event('message_created', chat, message) };
  };
  return { owner, workspace, account, inbox, deliver, customer, says };
}
type Shop = Awaited<ReturnType<typeof shop>>;

const only = async ({ owner, workspace }: Shop, by: User = owner) => {
  const records = (await readAll(by.id, workspace)).filter(({ conversation }) => conversation.kind);
  expect(records).toHaveLength(1);
  return records[0];
};
const reply = async (at: Shop, text: string, extra: object = {}) => {
  const { conversation, latest } = await only(at);
  return (await actWorkspace(at.owner, at.workspace, {
    action: 'reply',
    conversation: conversation.id,
    text,
    lastMessage: latest,
    request: crypto.randomUUID(),
    ...extra,
  })) as { id: string };
};
const state = async (at: Shop, id: string) =>
  (
    await query<{ state: string; failure: string | null }>(
      at.workspace,
      'select state,failure from messages where id=$1',
      [id],
    )
  )[0];
const sentTimes = (text: string) => server.messages.filter(({ content }) => content === text).length;

async function colleague(at: Shop, name: string, role = 'agent') {
  const user = await person(name);
  await asOwner('insert into memberships (workspace_id,user_id,role,name) values ($1,$2,$3,$4)', [
    at.workspace,
    user.id,
    role,
    name,
  ]);
  return user;
}

test('1.01 · one signed delivery makes one contact, one chat and one message, however often it is repeated', async () => {
  const at = await shop('Replay shop');
  const { event } = await at.says('مرحبا، كم سعر الحقيبة؟');
  expect(await at.deliver(event)).toEqual({ status: 'received' });
  expect(await at.deliver(event)).toEqual({ status: 'duplicate' });
  await catchUp({ workspace_id: at.workspace } as never);
  const { conversation, contact, messages } = await only(at);
  expect(messages).toMatchObject([{ text: 'مرحبا، كم سعر الحقيبة؟', direction: 'incoming', state: null }]);
  expect(contact).toMatchObject({
    name: 'Mona Adel',
    identities: [{ kind: 'phone', value: '+201000000001', verified: true }],
  });
  expect(conversation).toMatchObject({ kind: 'whatsapp', channel: 'Replay shop WhatsApp', live: true });
  const second = await at.says('And delivery?');
  await Promise.all([at.deliver(second.event), at.deliver({ ...second.event, status: 'delivered' })]);
  expect((await only(at)).messages).toHaveLength(2);
});

test('1.01 · two staff see the same shared queue, and a manager limited to teams does not', async () => {
  const at = await shop('Queue shop');
  const [one, two] = [await colleague(at, 'Agent One'), await colleague(at, 'Agent Two')];
  await at.deliver((await at.says('Hello')).event);
  expect((await only(at, one)).conversation.assignee).toBeNull();
  expect((await only(at, two)).conversation.id).toBe((await only(at, one)).conversation.id);
  await actWorkspace(one, at.workspace, { action: 'take', conversation: (await only(at)).conversation.id });
  await expect(
    actWorkspace(at.owner, at.workspace, { action: 'take', conversation: (await only(at)).conversation.id }),
  ).rejects.toMatchObject({ code: 'alreadyTaken' });
  expect((await readAll(two.id, at.workspace)).filter(({ conversation }) => conversation.kind)).toEqual([]);
});

test('0.03 · a reply from the business phone appears once, unattributed, and answers the customer', async () => {
  const at = await shop('Phone shop');
  await at.deliver((await at.says('Is it in stock?')).event);
  const echo = await at.says('Yes it is', {
    message_type: 'outgoing',
    status: 'delivered',
    source_id: `wamid.${crypto.randomUUID()}`,
    content_attributes: { external_echo: true },
  });
  await at.deliver(echo.event);
  await catchUp({ workspace_id: at.workspace } as never);
  const { messages } = await only(at);
  expect(messages).toHaveLength(2);
  expect(messages[1]).toMatchObject({ sent_from: 'phone', author: null, state: 'delivered' });
  expect((await readWorkspace(at.owner.id, at.workspace)).active).toBeTruthy();
  const [chat] = await query<{ waiting_since: Date | null }>(
    at.workspace,
    'select waiting_since from conversations where channel_id is not null',
  );
  expect(chat.waiting_since).toBeNull();
  const report = await overview(at.owner.id, at.workspace, reportFilters(new URLSearchParams()));
  expect(report.staffReplies).toEqual([expect.objectContaining({ staffId: null, replies: 1 })]);
});

test('3.08 · a reply is sent once and its state moves from sent to read, never backwards', async () => {
  const at = await shop('Delivery shop');
  await at.deliver((await at.says('Hi')).event);
  const { id } = await reply(at, 'Welcome to Delivery shop');
  expect(await state(at, id)).toMatchObject({ state: 'queued' });
  await work();
  expect(await state(at, id)).toMatchObject({ state: 'sent' });
  const message = server.messages.at(-1)!;
  const chat = server.chat(at.account, at.inbox.id, at.customer);
  const report = (status: string) =>
    at.deliver(server.event('message_updated', chat, { ...message, status }));
  await report('delivered');
  await report('read');
  await report('sent');
  expect(await state(at, id)).toMatchObject({ state: 'read' });
  expect((await only(at)).messages).toHaveLength(2);
  expect(sentTimes('Welcome to Delivery shop')).toBe(1);
});

test('3.08 · a lost answer never sends twice, and a send that never happened is tried again', async () => {
  const at = await shop('Uncertain shop');
  await at.deliver((await at.says('Hi')).event);
  server.failNextSend('lose-answer');
  const lost = await reply(at, 'Lost answer');
  await work(1);
  expect(await state(at, lost.id)).toMatchObject({ state: 'sending' });
  await now(at.workspace);
  await work(1);
  expect(await state(at, lost.id)).toMatchObject({ state: 'sent' });
  expect(sentTimes('Lost answer')).toBe(1);

  server.failNextSend('refuse');
  const never = await reply(at, 'Never arrived');
  await work(1);
  await now(at.workspace);
  await work(1);
  expect(sentTimes('Never arrived')).toBe(0);
  await query(at.workspace, "update messages set attempted_at=now()-interval '1 minute' where id=$1", [
    never.id,
  ]);
  await now(at.workspace);
  await work(1);
  expect(await state(at, never.id)).toMatchObject({ state: 'sent' });
  expect(sentTimes('Never arrived')).toBe(1);
});

test('3.08 · a person settles a reply whose fate is unknown, and a refusal offers a new try', async () => {
  const at = await shop('Resolve shop');
  await at.deliver((await at.says('Hi')).event);
  const { id } = await reply(at, 'In doubt');
  await query(at.workspace, "update messages set state='unsure',attempted_at=now() where id=$1", [id]);
  const settle = (step: 'check' | 'arrived' | 'resend', message = id) =>
    actWorkspace(at.owner, at.workspace, { action: 'delivery', message, step });
  expect((await readWorkspace(at.owner.id, at.workspace)).notices).toMatchObject([
    { kind: 'failed', name: 'Mona Adel' },
  ]);
  await query(at.workspace, "delete from jobs where kind='message.send'");
  await settle('check');
  await work();
  expect(await state(at, id)).toMatchObject({ state: 'unsure' });
  await settle('arrived');
  expect(await state(at, id)).toMatchObject({ state: 'sent' });
  await expect(settle('resend')).rejects.toMatchObject({ code: 'alreadySettled' });

  const refused = await reply(at, 'Refused by the provider');
  await work();
  const message = server.messages.at(-1)!;
  const chat = server.chat(at.account, at.inbox.id, at.customer);
  const refuse = (later = 0) => {
    Object.assign(message, {
      status: 'failed',
      content_attributes: { ...message.content_attributes, external_error: '131026: Message undeliverable' },
    });
    return at.deliver(server.event('message_updated', chat, message), later);
  };
  await refuse();
  expect(await state(at, refused.id)).toEqual({ state: 'failed', failure: 'refused:131026' });
  await settle('resend', refused.id);
  await work();
  expect(await state(at, refused.id)).toEqual({ state: 'sent', failure: null });
  expect(sentTimes('Refused by the provider')).toBe(1);
  // The second refusal is worded exactly like the first and must still be seen.
  expect(await refuse(5)).toEqual({ status: 'received' });
  expect(await refuse(5)).toEqual({ status: 'duplicate' });
  expect(await state(at, refused.id)).toEqual({ state: 'failed', failure: 'refused:131026' });
});

test('5.09 · a webhook that never arrived is recovered, and older messages do not count as new work', async () => {
  const at = await shop('Recovery shop');
  await at.says('Sent long ago', { created_at: new Date(Date.now() - 86_400_000) });
  await catchUp({ workspace_id: at.workspace } as never);
  const before = await only(at);
  expect(before.messages).toMatchObject([{ imported: true }]);
  const waiting = () =>
    query<{ waiting: boolean }>(
      at.workspace,
      'select waiting_since is not null waiting from conversations where channel_id is not null',
    );
  expect(await waiting()).toEqual([{ waiting: false }]);
  for (let turn = 1; turn <= 45; turn++) await at.says(`Missed ${turn}`);
  await query(at.workspace, "delete from jobs where kind='inbox.catch-up'");
  await scheduleCatchUp();
  expect(await query(at.workspace, "select subject from jobs where kind='inbox.catch-up'")).toEqual([
    { subject: at.workspace },
  ]);
  await work();
  const { messages } = await only(at);
  expect(messages.map(({ text }) => text)).toEqual([
    'Sent long ago',
    ...Array.from({ length: 45 }, (_, turn) => `Missed ${turn + 1}`),
  ]);
  expect(await waiting()).toEqual([{ waiting: true }]);
});

test('S1.07 · one number belongs to one business, and disconnecting one leaves the other working', async () => {
  const number = `+2011${Math.floor(1e7 + Math.random() * 8.9e7)}`;
  const first = await shop('First holder', number);
  const second = await shop('Second holder', number);
  const held = async (at: Shop) =>
    (await query(at.workspace, "select id from channels where kind='whatsapp' and asset is not null")).length;
  expect([await held(first), await held(second)]).toEqual([1, 0]);
  await expect(second.deliver((await second.says('Wrong door')).event)).rejects.toMatchObject({
    status: 403,
  });
  const crossed = (await first.says('Mine')).event;
  await expect(second.deliver(crossed)).rejects.toMatchObject({ status: 403 });

  const third = await shop('Third holder');
  const { connected } = await integrations(first.owner.id, first.workspace);
  await first.deliver(crossed);
  await integrations(first.owner.id, first.workspace, { action: 'disconnect', id: connected[0].id });
  await expect(reply(first, 'Too late')).rejects.toMatchObject({ code: 'channelOff' });
  await third.deliver((await third.says('Still open')).event);
  await reply(third, 'Yes, still open');
  await work();
  expect(sentTimes('Yes, still open')).toBe(1);
  await catchUp({ workspace_id: second.workspace } as never);
  expect(await held(second)).toBe(1);

  await integrations(first.owner.id, first.workspace, { action: 'provision-chatwoot' });
  await work();
  expect(
    (await readAll(first.owner.id, first.workspace)).filter(({ conversation }) => conversation.kind),
  ).toHaveLength(1);
  expect(await held(first)).toBe(0);
});

test('1.02 · WhatsApp refuses a free reply a day after the customer wrote', async () => {
  const at = await shop('Window shop');
  await at.deliver((await at.says('Hi')).event);
  await asOwner(
    `update messages set created_at=now()-interval '25 hours' where workspace_id=$1 and external_id is not null`,
    [at.workspace],
  );
  await expect(reply(at, 'Are you there?')).rejects.toMatchObject({ code: 'windowClosed' });
  await reply(at, 'Internal thought', { private: true });
  expect(sentTimes('Internal thought')).toBe(0);
});

test('1.03 · chats go by presence, team, language and load, and wait visibly when everyone is away', async () => {
  const at = await shop('Routing shop');
  const [arabic, english] = [await colleague(at, 'Arabic Agent'), await colleague(at, 'English Agent')];
  await actWorkspace(at.owner, at.workspace, { action: 'languages', member: arabic.id, languages: ['ar'] });
  await actWorkspace(at.owner, at.workspace, { action: 'languages', member: english.id, languages: ['en'] });
  const arrive = async (text: string) => {
    const contact = { id: Math.floor(Math.random() * 1e9), name: text, phone_number: undefined };
    const { chat, event } = await at.says(text, {}, contact as never);
    await at.deliver(event);
    return chat.id as number;
  };
  const owner = async (chat: number) =>
    (
      await query<{ assignee: string | null }>(
        at.workspace,
        'select assignee from conversations where external_id=$1',
        [chat],
      )
    )[0].assignee;

  const early = await arrive('مساء الخير');
  expect(await owner(early)).toBeNull();
  const alerts = (await readWorkspace(at.owner.id, at.workspace)).notices;
  expect(alerts).toMatchObject([{ kind: 'unassigned', name: 'مساء الخير' }]);

  await readWorkspace(arabic.id, at.workspace);
  await work();
  expect(await owner(early)).toBe(arabic.id);
  expect((await readWorkspace(at.owner.id, at.workspace)).notices).toEqual([]);
  expect((await readWorkspace(arabic.id, at.workspace)).notices).toMatchObject([{ kind: 'assigned' }]);
  await readWorkspace(english.id, at.workspace);
  expect(await owner(await arrive('Good evening'))).toBe(english.id);
  expect(await owner(await arrive('كم السعر'))).toBe(arabic.id);

  await actWorkspace(english, at.workspace, { action: 'away', away: true });
  expect(await owner(await arrive('Anyone there?'))).toBe(arabic.id);
  await actWorkspace(arabic, at.workspace, { action: 'away', away: true });
  const waiting = await arrive('Nobody here');
  expect(await owner(waiting)).toBeNull();
  await actWorkspace(english, at.workspace, { action: 'away', away: false });
  await work();
  expect(await owner(waiting)).toBe(english.id);

  const { id: team } = (await actWorkspace(at.owner, at.workspace, {
    action: 'team',
    name: 'Returns',
    members: [arabic.id],
  })) as { id: string };
  await query(at.workspace, "update channels set team_id=$1 where kind='whatsapp'", [team]);
  expect(await owner(await arrive('Returns please'))).toBeNull();
  await actWorkspace(arabic, at.workspace, { action: 'away', away: false });
  expect(await owner(await arrive('Another return'))).toBe(arabic.id);
});

test('1.03 · two arrivals at the same moment are shared out, not given to one person', async () => {
  const at = await shop('Even shop');
  for (const name of ['Even One', 'Even Two'])
    await readWorkspace((await colleague(at, name)).id, at.workspace);
  const arrivals = await Promise.all(
    ['One', 'Two', 'Three', 'Four'].map((name) =>
      at.says(name, {}, { id: Math.floor(Math.random() * 1e9), name, phone_number: '' }),
    ),
  );
  await Promise.all(arrivals.map(({ event }) => at.deliver(event)));
  const shares = await query<{ total: number }>(
    at.workspace,
    'select count(*)::int total from conversations where channel_id is not null group by assignee',
  );
  expect(shares).toEqual([{ total: 2 }, { total: 2 }]);
});

test('1.04 · a hand-over carries a private note and a mention that never reach the customer', async () => {
  const at = await shop('Transfer shop');
  const [from, to] = [await colleague(at, 'Giver'), await colleague(at, 'Taker')];
  await at.deliver((await at.says('I need a refund')).event);
  const conversation = (await only(at)).conversation.id;
  await actWorkspace(from, at.workspace, { action: 'take', conversation });
  await expect(
    actWorkspace(to, at.workspace, { action: 'assign', conversation, member: to.id }),
  ).rejects.toMatchObject({ status: 403 });
  const outside = server.messages.length;
  await actWorkspace(from, at.workspace, {
    action: 'assign',
    conversation,
    member: to.id,
    note: 'Customer paid twice, please check',
  });
  await work();
  const seen = await only(at, to);
  expect(seen.conversation.assignee).toBe(to.id);
  expect(seen.messages.at(-1)).toMatchObject({
    direction: 'note',
    author: 'Giver',
    mentions: ['Taker'],
    text: 'Customer paid twice, please check',
  });
  expect((await readWorkspace(to.id, at.workspace)).notices).toMatchObject([
    { kind: 'assigned', by: 'Giver', name: 'Mona Adel' },
  ]);
  expect(server.messages).toHaveLength(outside);
  expect((await readAll(from.id, at.workspace)).filter(({ conversation: { kind } }) => kind)).toEqual([]);
  const mention = (member: string) => reply(at, 'Look at this', { private: true, mentions: [member] });
  await expect(mention(from.id)).rejects.toMatchObject({ code: 'cannotOpen' });
  await mention(to.id);
  expect((await readWorkspace(to.id, at.workspace)).notices!.map(({ kind }) => kind)).toEqual([
    'mention',
    'assigned',
  ]);
  await actWorkspace(to, at.workspace, { action: 'read-notices', conversation });
  expect((await readWorkspace(to.id, at.workspace)).notices).toEqual([]);
});

test('1.08 · an out-of-hours acknowledgement goes once in the customer’s language and is not a human reply', async () => {
  const at = await shop('Night shop');
  await actWorkspace(at.owner, at.workspace, {
    action: 'routing',
    autoAssign: true,
    awayReply: { on: true, en: 'We open at nine.', ar: 'نفتح في التاسعة.' },
  });
  await at.deliver((await at.says('هل أنتم متاحون الآن؟')).event);
  const { conversation } = await only(at);
  const job = { workspace_id: at.workspace, subject: conversation.id } as never;
  await query(at.workspace, "delete from jobs where kind='away.reply'");
  // Monday noon and Monday night in Cairo, inside and outside the default hours.
  await acknowledge(job, new Date('2026-12-21T10:00:00Z'));
  expect((await only(at)).messages).toHaveLength(1);
  const night = new Date('2026-12-21T20:00:00Z');
  await acknowledge(job, night);
  await acknowledge(job, new Date(night.getTime() + 60_000));
  await work();
  const { messages } = await only(at);
  expect(messages).toHaveLength(2);
  expect(messages[1]).toMatchObject({
    text: 'نفتح في التاسعة.',
    automated: true,
    author: null,
    state: 'sent',
  });
  const [chat] = await query<{ waiting: boolean; replied: boolean }>(
    at.workspace,
    'select waiting_since is not null waiting,first_reply_at is not null replied from conversations where channel_id is not null',
  );
  expect(chat).toEqual({ waiting: true, replied: false });
  const { firstReply } = await overview(at.owner.id, at.workspace, reportFilters(new URLSearchParams()));
  expect(firstReply.replies).toBe(0);
});

test('1.05 · a phone reply that arrives late still stops the draft that did not see it', async () => {
  const at = await shop('Collision shop');
  await at.deliver((await at.says('Hello?')).event);
  const { conversation, latest } = await only(at);
  await at.deliver(
    (
      await at.says('Answered from the phone', {
        message_type: 'outgoing',
        created_at: new Date(Date.now() - 30_000),
        content_attributes: { external_echo: true },
      })
    ).event,
  );
  const draft = {
    action: 'reply' as const,
    conversation: conversation.id,
    text: 'My own answer',
    request: crypto.randomUUID(),
  };
  await expect(actWorkspace(at.owner, at.workspace, { ...draft, lastMessage: latest })).rejects.toMatchObject(
    { code: 'changed' },
  );
  await actWorkspace(at.owner, at.workspace, { ...draft, lastMessage: (await only(at)).latest });
});

test('1.05 · colleagues see who is writing, and live updates name only chats a person may open', async () => {
  const at = await shop('Live shop');
  const [one, two] = [await colleague(at, 'Live One'), await colleague(at, 'Live Two')];
  await at.deliver((await at.says('Hello')).event);
  const { id } = (await only(at)).conversation;
  await actWorkspace(one, at.workspace, { action: 'take', conversation: id });
  const heard: Record<string, LiveUpdate[]> = { one: [], two: [] };
  const ended: unknown[] = [];
  const stops = [
    await follow(
      one.id,
      at.workspace,
      (update) => heard.one.push(update),
      () => {},
      10,
    ),
    await follow(
      two.id,
      at.workspace,
      (update) => heard.two.push(update),
      (reason) => ended.push(reason),
      10,
    ),
  ];
  try {
    await at.deliver((await at.says('Still there?')).event);
    await expect.poll(() => heard.one.some(({ messages }) => messages.includes(id))).toBe(true);
    await present(at.owner.id, at.workspace, id, true);
    await expect.poll(() => heard.one.some(({ presence }) => presence.includes(id))).toBe(true);
    expect(await present(one.id, at.workspace, id, false)).toEqual([
      { user_id: at.owner.id, name: at.owner.name, replying: true },
    ]);
    await expect(present(two.id, at.workspace, id, true)).rejects.toMatchObject({ status: 404 });
    expect(JSON.stringify(heard.two)).not.toContain(id);

    // Losing access reaches an open screen at once and ends its stream.
    const before = heard.two.length;
    await actWorkspace(at.owner, at.workspace, { action: 'revoke', member: two.id });
    await expect.poll(() => ended).toMatchObject([{ status: 403 }]);
    expect(heard.two.slice(before)).toContainEqual({
      messages: [],
      presence: [],
      lists: true,
      notices: false,
    });
  } finally {
    stops.forEach((stop) => stop());
  }
});

test('0.05 · incoming and outgoing files are copied privately, and failures say why', async () => {
  const at = await shop('Files shop');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jq8YAAAAASUVORK5CYII=',
    'base64',
  );
  const picture = { ...server.addFile('bag.png', png), file_type: 'image' };
  const voice = { ...server.addFile('note.ogg', Buffer.from('OggS synthetic sound')), file_type: 'audio' };
  const huge = { id: 5, file_type: 'video', data_url: `${server.url}/x.mp4`, file_size: 17 * 1024 * 1024 };
  const gone = { id: 6, file_type: 'file', data_url: `${server.url}/gone.pdf`, file_size: 10 };
  const inside = { id: 7, file_type: 'file', data_url: 'http://127.0.0.1:1/secret.pdf', file_size: 10 };
  const place = {
    id: 8,
    file_type: 'location',
    coordinates_lat: 30.04,
    coordinates_long: 31.23,
    fallback_title: 'Shop',
  };
  await at.deliver(
    (await at.says('Look', { attachments: [picture, voice, huge, gone, inside, place] })).event,
  );
  for (let attempt = 0; attempt < 6; attempt++) {
    await work(1);
    await now(at.workspace);
  }
  const [message] = (await only(at)).messages;
  expect(message.text).toBe('Look\nShop https://maps.google.com/?q=30.04,31.23');
  expect(
    Object.fromEntries(message.files.map((file) => [file.name, [file.media_type, file.ready, file.failure]])),
  ).toEqual({
    'bag.png': ['image/png', true, null],
    'note.ogg': ['audio/ogg', true, null],
    'x.mp4': [null, false, 'fileTooLarge'],
    'gone.pdf': [null, false, 'fileUnavailable'],
    'secret.pdf': [null, false, 'fileUnavailable'],
  });
  expect(message.files.find(({ name }) => name === 'note.ogg')!.voice).toBe(true);

  const { uploadAttachment, viewAttachment } = await import('../src/attachments');
  const { id: conversation } = (await only(at)).conversation;
  const file = await uploadAttachment(
    new Request('http://127.0.0.1/up', {
      method: 'POST',
      body: png,
      headers: { 'x-file-name': 'reply.png' },
    }),
    at.owner.id,
    at.workspace,
    conversation,
  );
  await reply(at, '', { files: [file.id] });
  await work();
  expect(server.messages.at(-1)!.attachments).toMatchObject([
    { name: 'reply.png', type: 'image/png', file_size: png.length },
  ]);
  const part = await viewAttachment(at.owner.id, at.workspace, file.id, 'bytes=1-3');
  expect([part.status, part.headers.get('content-range'), await part.text()]).toEqual([
    206,
    `bytes 1-3/${png.length}`,
    'PNG',
  ]);
});

test('B · outside addresses cannot make this server call its own network', async () => {
  const { isPublicAddress, download } = await import('../src/outbound');
  for (const address of [
    '127.0.0.1',
    '10.1.2.3',
    '169.254.169.254',
    '192.168.1.1',
    '100.64.0.1',
    '::1',
    'fd00::1',
    '::ffff:10.0.0.1',
    '2002:7f00:1::',
  ])
    expect(isPublicAddress(address), address).toBe(false);
  for (const address of ['1.1.1.1', '2606:4700::1111']) expect(isPublicAddress(address), address).toBe(true);
  for (const address of [
    'https://localhost/x',
    'https://[::1]/x',
    'https://2130706433/',
    'http://example.com/',
    'file:///etc/passwd',
  ])
    await expect(download(address, { maximum: 10 }), address).rejects.toThrow();
});
