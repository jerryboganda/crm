import { expect, test } from '@playwright/test';
import { type LiveShop, liveShops } from './live-shop';
import { operator, takesTurns } from './people';
import { reasonFor } from '../app/ui/reasons';
import { listAttachments, uploadAttachment } from '../src/attachments';
import { catchUp } from '../src/catch-up';
import { database } from '../src/db';
import { failureOf } from '../src/inbound';
import { readCounts } from '../src/inbox';
import { follow, type LiveUpdate, recordSeen, seenReport } from '../src/live';
import { objectStore } from '../src/object-store';
import { readConsole } from '../src/operators';
import { actWorkspace, readWorkspace } from '../src/workspace';

takesTurns(test);

const live = liveShops(test);
const { shop, work, now, query, only, reply, state, colleague } = live;
let server: typeof live.server;
test.beforeAll(() => void (server = live.server));

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jq8YAAAAASUVORK5CYII=',
  'base64',
);
const pdf = Buffer.from('%PDF-1.4 synthetic price list');
const opus = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(24), Buffer.from('OpusHead synthetic')]);
const webp = (moving: boolean) =>
  Buffer.concat([
    Buffer.from('RIFF\x20\x00\x00\x00WEBPVP8X\x0a\x00\x00\x00', 'latin1'),
    Buffer.from([moving ? 2 : 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  ]);

type File = { name: string; bytes: Buffer; voice?: boolean };
/** `inReply` is how the reply box uploads. Without it a file is only kept with the chat. */
async function upload(at: LiveShop, { name, bytes, voice }: File, inReply = true, chat?: string) {
  const conversation = chat ?? (await only(at)).conversation.id;
  return uploadAttachment(
    new Request('http://127.0.0.1/up', {
      method: 'POST',
      body: new Uint8Array(bytes),
      headers: {
        'x-file-name': name,
        ...(voice && { 'x-voice': '1' }),
        ...(inReply && { 'x-reply': '1' }),
      },
    }),
    at.owner.id,
    at.workspace,
    conversation,
  );
}
const uploads = async (at: LiveShop, files: File[]) => {
  const ids: string[] = [];
  for (const file of files) ids.push((await upload(at, file)).id);
  return ids;
};
const reachedIn = (at: LiveShop) => {
  const chat = server.chat(at.account, at.inbox.id, at.customer);
  return server.reached.filter((one) => one.chat === chat.id).map(({ text, file }) => ({ text, file }));
};
const greeted = async (name: string) => {
  const at = await shop(name);
  await at.deliver((await at.says('Do you have this in blue?')).event);
  return at;
};

test('PH-C3 · each file reaches a WhatsApp customer as its own message, in order, with the words on the first', async () => {
  const at = await greeted('Bicycle shop');
  const files = await uploads(at, [
    { name: 'blue.png', bytes: png },
    { name: 'prices.pdf', bytes: pdf },
    { name: 'note.ogg', bytes: opus, voice: true },
  ]);
  const { conversation, latest } = await only(at);
  const action = {
    action: 'reply' as const,
    conversation: conversation.id,
    text: 'Here is the blue one',
    lastMessage: latest,
    request: crypto.randomUUID(),
    files,
  };
  const { id } = (await actWorkspace(at.owner, at.workspace, action)) as { id: string };
  // One look at the queue after each send is enough, because a finished message calls the next one.
  await work(4);
  expect(reachedIn(at)).toEqual([
    { text: 'Here is the blue one', file: 'blue.png' },
    { text: '', file: 'prices.pdf' },
    { text: '', file: 'note.ogg' },
  ]);
  const after = await only(at);
  const sent = after.messages.filter(({ direction }) => direction === 'outgoing');
  expect(sent.map(({ state, files }) => [state, files.map(({ name }) => name)])).toEqual([
    ['sent', ['blue.png']],
    ['sent', ['prices.pdf']],
    ['sent', ['note.ogg']],
  ]);
  // The next reply names the newest message it has seen, so the answer is the last of the three.
  expect([id, after.latest]).toEqual([sent[2].id, sent[2].id]);

  expect(await actWorkspace(at.owner, at.workspace, action)).toEqual({ id });
  await expect(
    actWorkspace(at.owner, at.workspace, { ...action, files: files.slice(0, 2) }),
  ).rejects.toMatchObject({ code: 'changed' });
  await work();
  expect(reachedIn(at)).toHaveLength(3);
  expect((await only(at)).messages).toHaveLength(4);
});

test('PH-C3 · words beside a voice note, or too long for a caption, arrive as a message of their own', async () => {
  const at = await greeted('Language school');
  const [voice] = await uploads(at, [{ name: 'note.ogg', bytes: opus, voice: true }]);
  await reply(at, 'The next course starts on Sunday', { files: [voice] });
  await work(3);
  expect(reachedIn(at)).toEqual([
    { text: 'The next course starts on Sunday', file: null },
    { text: '', file: 'note.ogg' },
  ]);
  const long = 'Every level has its own book. '.repeat(40).trim();
  const [picture] = await uploads(at, [{ name: 'levels.png', bytes: png }]);
  await reply(at, long, { files: [picture] });
  await work(3);
  expect(reachedIn(at).slice(2)).toEqual([
    { text: long, file: null },
    { text: '', file: 'levels.png' },
  ]);
});

test('PH-C3 · one refused file says so by itself, and an email still carries all its files at once', async () => {
  const at = await greeted('Refused file shop');
  const files = await uploads(at, [
    { name: 'one.png', bytes: png },
    { name: 'two.png', bytes: png },
  ]);
  await reply(at, 'Both sides', { files });
  await work(3);
  const chat = server.chat(at.account, at.inbox.id, at.customer);
  const second = server.messages.at(-1)!;
  await at.deliver(
    server.event('message_updated', chat, {
      ...second,
      status: 'failed',
      content_attributes: { ...second.content_attributes, external_error: '131053: Media upload error' },
    }),
  );
  const states = (await only(at)).messages.slice(1).map(({ state, failure }) => [state, failure]);
  expect(states).toEqual([
    ['sent', null],
    ['failed', 'refused:131053'],
  ]);

  const mailbox = server.addInbox(at.account, {
    name: 'Shop mail',
    channel_type: 'Channel::Email',
    email: `shop-${at.account}@example.test`,
  });
  await catchUp({ workspace_id: at.workspace } as never);
  const thread = server.chat(at.account, mailbox.id, { id: at.customer.id + 1, email: 'sam@example.test' });
  const question = server.addMessage(thread, { content: 'Can you send both?' });
  await at.deliver(server.event('message_created', thread, question));
  const [mail] = await query<{ id: string; latest: string }>(
    at.workspace,
    `select c.id,(select id from messages m where m.conversation_id=c.id) latest from conversations c
       where external_id=$1`,
    [thread.id],
  );
  const both = [];
  for (const name of ['one.png', 'two.png'])
    both.push((await upload(at, { name, bytes: png }, true, mail.id)).id);
  await actWorkspace(at.owner, at.workspace, {
    action: 'reply',
    conversation: mail.id,
    text: 'Attached',
    lastMessage: mail.latest,
    request: crypto.randomUUID(),
    files: both,
  });
  await work(3);
  expect(server.messages.at(-1)).toMatchObject({
    content: 'Attached',
    attachments: [{ name: 'one.png' }, { name: 'two.png' }],
  });
});

test('PH-C3 · a file the channel would refuse is stopped before it is queued', async () => {
  const at = await greeted('Picky channel shop');
  const refused: [File, string][] = [
    [{ name: 'spin.gif', bytes: Buffer.from('GIF89a synthetic') }, 'fileNotCarried'],
    [{ name: 'list.csv', bytes: Buffer.from('size,price\n26,120') }, 'fileNotCarried'],
    [{ name: 'moving.webp', bytes: webp(true) }, 'fileNotCarried'],
    [{ name: 'old.ogg', bytes: Buffer.from('OggS synthetic vorbis') }, 'fileNotCarried'],
    [{ name: 'phone.mov', bytes: Buffer.from('\0\0\0\x14ftypqt  synthetic', 'latin1') }, 'fileNotCarried'],
    [{ name: 'poster.png', bytes: Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024)]) }, 'pictureTooLarge'],
  ];
  const { conversation } = await only(at);
  for (const [file, code] of refused) {
    await expect(upload(at, file)).rejects.toMatchObject({ status: 415, code });
    // The team may still keep it with the chat, where it is not offered for a reply.
    const kept = await upload(at, file, false);
    expect(kept.sendable).toBe(false);
    await expect(reply(at, 'Look', { files: [kept.id] })).rejects.toMatchObject({ status: 409, code });
  }
  const listed = await listAttachments(at.owner.id, at.workspace, conversation.id);
  expect(listed.map(({ sendable }) => sendable)).toEqual(refused.map(() => false));
  expect(await query(at.workspace, "select 1 from jobs where kind='message.send'")).toEqual([]);
  expect((await only(at)).messages).toHaveLength(1);
  expect(await upload(at, { name: 'still.webp', bytes: webp(false) })).toMatchObject({
    media_type: 'image/webp',
    sendable: true,
  });
  await expect(
    upload(at, { name: 'photo.heic', bytes: Buffer.from('\0\0\0\x14ftypheic synthetic', 'latin1') }),
  ).rejects.toMatchObject({ code: 'unsupportedFile' });
});

test('PH-C3 · an older reply that the channel would cut short is not sent again as it is', async () => {
  const at = await greeted('Older reply shop');
  const files = await uploads(at, [
    { name: 'one.png', bytes: png },
    { name: 'two.png', bytes: png },
  ]);
  const { id } = await reply(at, 'Both sides', { files });
  await work(3);
  const sent = server.messages.length;
  // Before each file had its own message, one reply held them all.
  await query(at.workspace, 'update attachments set message_id=$1 where id=any($2::uuid[])', [id, files]);
  await query(at.workspace, "update messages set state='failed',failure='refused' where id=$1", [id]);
  await expect(
    actWorkspace(at.owner, at.workspace, { action: 'delivery', message: id, step: 'resend' }),
  ).rejects.toMatchObject({ status: 409, code: 'writeAgain' });
  // One that was still waiting when the app was upgraded.
  await query(
    at.workspace,
    "update messages set state='queued',failure=null,external_id=null,attempted_at=null where id=$1",
    [id],
  );
  await query(
    at.workspace,
    "insert into jobs (workspace_id,kind,subject) values ($1::uuid,'message.send',$2) on conflict do nothing",
    [at.workspace, id],
  );
  await work(2);
  expect(await state(at, id)).toEqual({ state: 'failed', failure: 'writeAgain' });
  expect(server.messages).toHaveLength(sent);
});

test('PH-C3 · a reply that never left says so, and does not blame the channel', async () => {
  const at = await greeted('Lost file shop');
  const [file] = await uploads(at, [{ name: 'one.png', bytes: png }]);
  const { id } = await reply(at, 'The front', { files: [file] });
  await objectStore().remove(`${at.workspace}/${file}`);
  for (let turn = 0; turn < 6; turn++) {
    await now(at.workspace);
    await work(1);
  }
  expect(await state(at, id)).toEqual({ state: 'failed', failure: 'neverLeft' });
  expect(reachedIn(at)).toEqual([]);
});

test('PH-C3 · every reason the app or a provider can give has words of its own', () => {
  const own = ['channelOff', 'windowClosed', 'heldBack', 'neverLeft', 'writeAgain', 'agentOff'];
  for (const code of own) expect(reasonFor(code)).toEqual({ label: code });
  expect(reasonFor('suspended')).toEqual({ label: 'heldSuspended' });
  for (const code of ['134100', '134101', '134102', '132001'])
    expect(reasonFor(`refused:${code}`)).toEqual({ label: 'refusedTemplate', code });
  // The other codes that Messenger and Instagram use.
  for (const [code, label] of [
    ['1545041', 'refusedAway'],
    ['2018108', 'refusedAway'],
    ['2018278', 'windowClosed'],
    ['2534022', 'windowClosed'],
    ['2018028', 'refusedReview'],
  ])
    expect(reasonFor(`refused:${code}`)).toEqual({ label, code });
  expect(reasonFor('refused:999999')).toEqual({ label: 'refusedCode', code: '999999' });
  expect(reasonFor('refused')).toEqual({ label: 'refusedPlain' });
});

test('PH-C3 · a refusal is known by its code, and the provider’s own words are never kept', () => {
  const reasons = {
    '131047: Re-engagement message': 'windowClosed',
    'Message failed to send because more than 24 hours have passed': 'windowClosed',
    '63016 - Failed to send freeform message because you are outside the allowed window': 'windowClosed',
    '131026: Message undeliverable': 'refused:131026',
    '(#131042) Business eligibility payment issue': 'refused:131042',
    '(#100) Invalid parameter': 'refused:100',
    '551 - This person isn’t available right now.': 'refused:551',
    '403, Forbidden: bot was blocked by the user': 'refused:403',
    'Error validating access token: Session has expired on Friday': 'refused:190',
    'Authentication Error': 'refused:190',
    'Template not found or invalid template name': 'refused:132001',
    'Something went wrong near 10 Downing Street': 'refused',
    '': 'refused',
  };
  for (const [detail, reason] of Object.entries(reasons))
    expect([detail, failureOf({ content_attributes: { external_error: detail } } as never)]).toEqual([
      detail,
      reason,
    ]);
});

test('PH-H3 · catch-up reads on to the end, however many messages were missed, and adds each one once', async () => {
  const at = await shop('Long outage shop');
  await at.deliver((await at.says('Before the break')).event);
  const began = Date.now() - 9 * 60_000;
  for (let turn = 1; turn <= 430; turn++)
    await at.says(`Missed ${turn}`, { created_at: new Date(began + turn * 1000) });
  // One of them did arrive by itself, and nothing is added twice when both ways find it.
  const chat = server.chat(at.account, at.inbox.id, at.customer);
  const alone = server.messages.find(({ content }) => content === 'Missed 200')!;
  await at.deliver(server.event('message_created', chat, alone));
  await catchUp({ workspace_id: at.workspace } as never);
  const texts = async () =>
    (
      await query<{ text: string }>(
        at.workspace,
        "select text from messages where external_id is not null and text like 'Missed%' order by created_at,external_id",
      )
    ).map(({ text }) => text);
  const all = Array.from({ length: 430 }, (_, turn) => `Missed ${turn + 1}`);
  expect(await texts()).toEqual(all);
  const marks = () =>
    query<{ read_to: string }>(
      at.workspace,
      'select read_to::text from conversations where read_to is not null',
    );
  const [{ read_to }] = await marks();
  server.requests.length = 0;
  await at.says('One more');
  await catchUp({ workspace_id: at.workspace } as never);
  // The second read starts from the mark instead of the beginning.
  expect(server.requests.filter(({ call }) => call.includes('/messages'))).toHaveLength(1);
  expect(await texts()).toEqual(all);
  expect(Number((await marks())[0].read_to)).toBeGreaterThanOrEqual(Number(read_to));
});

test('PH-H3 · the catch-up mark stays put while one chat cannot be read, and the other chats still arrive', async () => {
  const at = await shop('Half read shop');
  const other = { id: at.customer.id + 7, name: 'Omar Said', phone_number: '+201000000007' };
  const blocked = await at.says('Cannot be read yet');
  await at.says('Can be read', {}, other);
  const mark = () =>
    query(at.workspace, "select caught_up_at from integrations where kind='chatwoot'").then(([row]) => row);
  const before = await mark();
  const arrived = async () =>
    (
      await query<{ text: string }>(
        at.workspace,
        'select text from messages where external_id is not null order by arrival',
      )
    ).map(({ text }) => text);
  server.unreadable.add(blocked.chat.id);
  try {
    await expect(catchUp({ workspace_id: at.workspace } as never)).rejects.toThrow();
    expect(await arrived()).toEqual(['Can be read']);
    expect(await mark()).toEqual(before);
  } finally {
    server.unreadable.delete(blocked.chat.id);
  }
  await catchUp({ workspace_id: at.workspace } as never);
  expect(await arrived()).toEqual(['Can be read', 'Cannot be read yet']);
  expect(await mark()).not.toEqual(before);
});

test('PH-H3 · a lost answer is looked for until the first try, however busy the chat became', async () => {
  const at = await greeted('Busy chat shop');
  server.failNextSend('lose-answer');
  const { id } = await reply(at, 'Sent, but the answer was lost');
  await work(1);
  for (let turn = 0; turn < 230; turn++) await at.says(`Meanwhile ${turn}`);
  await query(at.workspace, "update messages set attempted_at=now()-interval '1 minute' where id=$1", [id]);
  await now(at.workspace);
  await work(1);
  expect(await state(at, id)).toMatchObject({ state: 'sent' });
  expect(live.sentTimes('Sent, but the answer was lost')).toBe(1);
});

test('PH-H3 · the operator sees the delay to the screen apart from the delay outside', async () => {
  const at = await shop('Measured shop');
  const staff = await colleague(at, 'Measured Agent');
  const outsider = await colleague(at, 'Measured Finance', 'finance');
  const person = await operator('Delay operator');
  const day = async () => (await readConsole(person.id)).delays[0];
  const before = await day();
  for (let turn = 0; turn < 4; turn++)
    await at.deliver((await at.says(`Timed ${turn}`, { created_at: new Date(Date.now() - 3000) })).event);
  await at.says('Found later');
  await catchUp({ workspace_id: at.workspace } as never);
  const { messages } = await only(at);
  const ids = messages.map(({ id }) => id);
  await expect(
    recordSeen(outsider.id, at.workspace, [{ id: ids[0], ago: 0, watched: 60 }]),
  ).rejects.toMatchObject({ status: 403 });
  await recordSeen(
    staff.id,
    at.workspace,
    // The last timed one was already waiting when this screen opened, so it says nothing about the delay.
    ids.map((id, turn) => ({ id, ago: 0, watched: turn === 3 ? 0 : 600 })),
  );
  // Seen again on another screen. The first time counts.
  await recordSeen(at.owner.id, at.workspace, [{ id: ids[0], ago: 0, watched: 600 }]);
  const after = await day();
  expect([
    after.seen - before.seen,
    after.arrived - before.arrived,
    after.recovered - before.recovered,
  ]).toEqual([3, 4, 1]);
  expect(after.seen_most).toBeGreaterThanOrEqual(after.seen_half!);
  const [row] = await query<{ shown: number; outside: number }>(
    at.workspace,
    `select max(extract(epoch from seen_at-received_at))::float8 shown,
       min(extract(epoch from received_at-source_created_at))::float8 outside
     from chatwoot_events where seen_at is not null`,
  );
  expect(row.outside).toBeGreaterThanOrEqual(2.9);
  expect(row.shown).toBeLessThan(row.outside + 60);
  const { scoped } = await import('../src/db');
  const direct = await scoped(at.owner.id, at.workspace, (tx) => tx.query('select * from operator_delays()'));
  expect(direct.rows).toEqual([]);
});

test('PH-H3 · the counts that change with each message can be read alone, by the people who may see chats', async () => {
  const at = await greeted('Counting shop');
  const { conversation } = await only(at);
  const [first, second, books] = [
    await colleague(at, 'First seller'),
    await colleague(at, 'Second seller'),
    await colleague(at, 'Bookkeeper', 'finance'),
  ];
  await actWorkspace(first, at.workspace, { action: 'take', conversation: conversation.id });
  const [own, other] = [await readCounts(first.id, at.workspace), await readCounts(second.id, at.workspace)];
  expect(own).toEqual((await readWorkspace(first.id, at.workspace)).counts);
  expect([own.unanswered, other.unanswered]).toEqual([1, 0]);
  await expect(readCounts(books.id, at.workspace)).rejects.toMatchObject({ status: 403 });
  const stranger = await shop('Another shop');
  await expect(readCounts(stranger.owner.id, at.workspace)).rejects.toMatchObject({ status: 403 });
});

test('PH-H3 · fifty open screens hear about one message with a single check of who may see it', async () => {
  const at = await greeted('Fifty screens shop');
  const { conversation } = await only(at);
  const people = [];
  for (let turn = 0; turn < 50; turn++) people.push(await colleague(at, `Screen ${turn}`));
  await actWorkspace(people[0], at.workspace, { action: 'take', conversation: conversation.id });
  const heard = people.map((): LiveUpdate[] => []);
  const stops = [];
  for (const [turn, user] of people.entries())
    stops.push(
      await follow(
        user.id,
        at.workspace,
        (update) => heard[turn].push(update),
        () => {},
      ),
    );
  const connection = await database();
  let transactions = 0;
  const restore = countTransactions(connection, () => transactions++);
  try {
    const { event } = await at.says('Hello again');
    transactions = 0;
    await at.deliver(event);
    const own = transactions;
    await expect.poll(() => heard[0].some(({ messages }) => messages.includes(conversation.id))).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(transactions - own).toBeLessThanOrEqual(2);
    // The chat belongs to the first person now, so nobody else learns which chat it was.
    expect(JSON.stringify(heard.slice(1))).not.toContain(conversation.id);
  } finally {
    restore();
    stops.forEach((stop) => stop());
  }
});

test('PH-H3 · a screen that cannot be written to leaves, and the others keep hearing', async () => {
  const at = await greeted('Broken screen shop');
  const heard: LiveUpdate[] = [];
  const ended: unknown[] = [];
  const stops = [
    await follow(
      at.owner.id,
      at.workspace,
      () => {
        throw new Error('The stream is gone');
      },
      (reason) => ended.push(reason),
      10,
    ),
    await follow(
      at.owner.id,
      at.workspace,
      (update) => heard.push(update),
      () => {},
      10,
    ),
  ];
  try {
    await at.deliver((await at.says('First')).event);
    await expect.poll(() => ended.length).toBe(1);
    await expect.poll(() => heard.length).toBeGreaterThan(0);
    // PostgreSQL may still announce what happened before, so only what comes from here on counts.
    heard.length = 0;
    await at.deliver((await at.says('Second')).event);
    await expect.poll(() => heard.some(({ messages }) => messages.length)).toBe(true);
    expect(ended).toHaveLength(1);
  } finally {
    stops.forEach((stop) => stop());
  }
});

test('PH-H3 · a computer that slept while it had something to report still reports it', () => {
  const id = crypto.randomUUID();
  expect(seenReport.safeParse({ messages: [{ id, ago: 8 * 3600, watched: 60 }] }).success).toBe(true);
  expect(seenReport.safeParse({ messages: [{ id, ago: -1, watched: 60 }] }).success).toBe(false);
});

function countTransactions(connection: Awaited<ReturnType<typeof database>>, note: () => void) {
  if (connection.mode === 'postgres') {
    connection.db.on('acquire', note);
    return () => void connection.db.off('acquire', note);
  }
  const { db } = connection;
  const real = db.transaction.bind(db);
  db.transaction = ((work: never) => {
    note();
    return real(work);
  }) as typeof db.transaction;
  return () => void (db.transaction = real);
}
