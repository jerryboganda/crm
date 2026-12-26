import { expect, test } from '@playwright/test';
import { act, shop } from './commerce';
import { liveShops, type LiveShop } from './live-shop';
import { asOwner, person, takesTurns, type User } from './people';
import { scoped } from '../src/db';
import { openUntil } from '../src/calendar.mjs';
import { sharesOf, stretchesOf } from '../src/handling';
import { readConversation } from '../src/records';
import { changeHands, drainQueue } from '../src/routing';
import { waitsOf } from '../src/waits';

takesTurns(test);
const live = liveShops(test);
const { query, colleague } = live;

const by = (at: LiveShop, user: User, data: object) => act(user, at.workspace, data);
const say = async (at: LiveShop, text: string, contact?: typeof at.customer) =>
  at.deliver((await at.says(text, {}, contact)).event);
const chatOf = async (at: LiveShop) =>
  (await query<{ id: string }>(at.workspace, 'select id from conversations where channel_id is not null'))[0]
    .id;
const noted = { note: 'She is off tomorrow' };
type Line = {
  cause: string;
  from_user: string | null;
  to_user: string | null;
  from_team: string | null;
  to_team: string | null;
  by_user: string | null;
  reason: string | null;
  at: Date;
};
const lines = (at: { workspace: string }, conversation: string) =>
  query<Line>(
    at.workspace,
    `select l.cause,l.from_user,l.to_user,l.from_team,l.to_team,l.by_user,m.text reason,l.at from conversation_transfers l
     left join messages m on (m.workspace_id,m.id)=(l.workspace_id,l.note_id) where l.conversation_id=$1 order by l.at`,
    [conversation],
  );

test('PH-S7 · every change of owner leaves a line with who had it, who has it, who decided, why and when', async () => {
  const at = await live.shop('Transfer shop');
  const [one, two] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Two')];
  const manager = await colleague(at, 'Omar Lead', 'manager');
  await say(at, 'Is the frame in stock?');
  const conversation = await chatOf(at);
  const { waiting_since: since } = (
    await query<{ waiting_since: Date }>(
      at.workspace,
      'select waiting_since from conversations where id=$1',
      [conversation],
    )
  )[0];

  const start = Date.now();
  await by(at, one, { action: 'take', conversation });
  await by(at, one, { action: 'assign', conversation, member: two.id, ...noted });
  await by(at, manager, { action: 'take', conversation, from: two.id, note: 'He asked for a lead' });
  const team = await by(at, at.owner, { action: 'team', name: 'Repairs', members: [one.id] });
  await by(at, at.owner, {
    action: 'assign',
    conversation,
    member: manager.id,
    team: team.id,
    note: 'It is a repair',
  });
  await by(at, at.owner, { action: 'assign', conversation, member: null, note: 'For whoever is free' });
  await query(at.workspace, 'update memberships set seen_at=now() where user_id=$1', [one.id]);
  await drainQueue({ workspace_id: at.workspace } as never);
  await by(at, at.owner, { action: 'assign', conversation, member: null, team: null, note: 'Not a repair' });
  await by(at, at.owner, { action: 'assign', conversation, member: two.id, note: 'He knows frames' });
  await by(at, at.owner, { action: 'revoke', member: two.id });
  await by(at, one, {
    action: 'reply',
    conversation,
    text: 'Yes, two are left.',
    lastMessage: (await readConversation(one.id, at.workspace, conversation)).latest,
    request: crypto.randomUUID(),
  });

  const found = await lines(at, conversation);
  const names = new Map([
    [one.id, 'one'],
    [two.id, 'two'],
    [manager.id, 'manager'],
    [at.owner.id, 'owner'],
  ]);
  const name = (id: string | null) => (id ? names.get(id) : null);
  expect(
    found.map(({ cause, from_user, to_user, by_user, reason }) => [
      cause,
      name(from_user),
      name(to_user),
      name(by_user),
      reason,
    ]),
  ).toEqual([
    ['taken', null, 'one', 'one', null],
    ['handed_over', 'one', 'two', 'one', 'She is off tomorrow'],
    ['taken_over', 'two', 'manager', 'manager', 'He asked for a lead'],
    ['team', 'manager', 'manager', 'owner', 'It is a repair'],
    ['returned', 'manager', null, 'owner', 'For whoever is free'],
    // The app did this one, so nobody stands behind it.
    ['routed', null, 'one', null, null],
    ['returned', 'one', null, 'owner', 'Not a repair'],
    ['assigned', null, 'two', 'owner', 'He knows frames'],
    ['staff_left', 'two', null, 'owner', null],
    ['replied', null, 'one', 'one', null],
  ]);
  const teams = found.map(({ from_team, to_team }) => [from_team, to_team]);
  expect(teams.slice(2, 7)).toEqual([
    [null, null],
    [null, team.id],
    [team.id, team.id],
    [team.id, team.id],
    [team.id, null],
  ]);
  const times = found.map((line) => line.at.getTime());
  expect(times).toEqual([...times].sort((left, right) => left - right));
  expect(times[0]).toBeGreaterThan(start - 60_000);

  // The customer waited all along, whoever had the chat.
  const stretches = await scoped(at.owner.id, at.workspace, (tx) =>
    stretchesOf(tx, at.workspace, { chats: [conversation] }),
  );
  expect(new Set(stretches.map(({ wait }) => wait))).toEqual(new Set([since.toISOString()]));
});

test('PH-S7 · nobody moves a chat to a person, a team or the queue without a reason, and taking a free one needs none', async () => {
  const at = await live.shop('Reason shop');
  const [one, two] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Two')];
  const manager = await colleague(at, 'Omar Lead', 'manager');
  await say(at, 'Hello');
  const conversation = await chatOf(at);
  const refused = { status: 409, code: 'reasonNeeded' };
  const team = await by(at, at.owner, { action: 'team', name: 'North', members: [one.id, two.id] });
  for (const step of [
    { action: 'assign', conversation, member: two.id },
    { action: 'assign', conversation, member: null, team: team.id },
    // Taking it is no reason to move it to another team as well.
    { action: 'assign', conversation, member: at.owner.id, team: team.id },
  ])
    await expect(by(at, at.owner, step), JSON.stringify(step)).rejects.toMatchObject(refused);
  await by(at, one, { action: 'take', conversation });
  for (const [who, step] of [
    [one, { action: 'assign', conversation, member: two.id }],
    [at.owner, { action: 'assign', conversation, member: two.id }],
    [at.owner, { action: 'assign', conversation, member: null }],
    [manager, { action: 'take', conversation, from: one.id }],
    [manager, { action: 'assign', conversation, member: manager.id }],
    [at.owner, { action: 'assign', conversation, member: one.id, team: team.id }],
  ] as const)
    await expect(by(at, who, step), JSON.stringify(step)).rejects.toMatchObject(refused);
  expect(() => by(at, one, { action: 'assign', conversation, member: two.id, note: '  ' })).toThrow();
  expect((await lines(at, conversation)).map(({ cause }) => cause)).toEqual(['taken']);

  await by(at, at.owner, { action: 'assign', conversation, member: one.id, team: team.id, ...noted });
  // Choosing the person who has it anyway moves nothing and asks for nothing.
  await by(at, at.owner, { action: 'assign', conversation, member: one.id });
  await by(at, one, { action: 'take', conversation });
  await by(at, one, { action: 'assign', conversation, member: two.id, ...noted });
  expect((await lines(at, conversation)).map(({ cause }) => cause)).toEqual(['taken', 'team', 'handed_over']);
  // No later caller can leave the reason out either.
  await expect(
    scoped(at.owner.id, at.workspace, (tx) =>
      changeHands(tx, at.workspace, {
        chats: [conversation],
        to: one.id,
        by: at.owner.id,
        action: 'conversation.assigned',
      }),
    ),
  ).rejects.toMatchObject(refused);
});

/** A chat in a business that opens from nine to five on weekdays, with its whole story written by hand. */
async function story(name: string) {
  const owner = await person(`${name} Owner`);
  const at = await shop(owner, name);
  const [one, two] = [await person(`${name} One`), await person(`${name} Two`)];
  await at.join(one, 'agent');
  await at.join(two, 'agent');
  await asOwner('update workspaces set escalation_policy=escalation_policy||$2::jsonb where id=$1', [
    at.id,
    JSON.stringify({
      hours: [1, 2, 3, 4, 5].map((day) => ({ day, opens: '09:00', closes: '17:00' })),
      holidays: ['2026-01-07'],
    }),
  ]);
  const chat = crypto.randomUUID();
  await asOwner(
    `insert into conversations (workspace_id,id,contact_id,channel,created_at) values ($1,$2,$3,'Inbox','2026-01-05')`,
    [at.id, chat, at.contact],
  );
  const message = (
    time: string,
    direction: 'incoming' | 'outgoing' | 'note',
    { automated = false, state = null as string | null, imported = false } = {},
  ) =>
    asOwner(
      `insert into messages (workspace_id,id,conversation_id,direction,actor,text,created_at,automated,state,imported)
       values ($1,gen_random_uuid(),$2,$3,$4,'Words',$5,$6,$7,$8)`,
      [at.id, chat, direction, direction === 'incoming' ? null : owner.id, time, automated, state, imported],
    );
  const log = (time: string, action: string, reason?: string) =>
    asOwner(
      `insert into tenant_audit (workspace_id,id,actor,action,subject,occurred_at,detail)
       values ($1,gen_random_uuid(),$2,$3,$4,$5,$6)`,
      [at.id, owner.id, action, chat, time, reason ? JSON.stringify({ reason }) : null],
    );
  const note = (await asOwner(
    `insert into messages (workspace_id,id,conversation_id,direction,actor,text,created_at)
     values ($1,gen_random_uuid(),$2,'note',$3,'Why','2026-01-05') returning id`,
    [at.id, chat, owner.id],
  )) as { rows: { id: string }[] };
  const move = (time: string, cause: string, from: User | null, to: User | null) =>
    asOwner(
      `insert into conversation_transfers (workspace_id,conversation_id,at,from_user,to_user,by_user,cause,note_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [at.id, chat, time, from?.id ?? null, to?.id ?? null, owner.id, cause, note.rows[0].id],
    );
  const read = async (options: object = {}) =>
    scoped(owner.id, at.id, (tx) => stretchesOf(tx, at.id, { chats: [chat], ...options }));
  const hours = async (options: object = {}) => {
    const { queue, unknown, people } = sharesOf(await read(options));
    const size = ({ elapsed, working }: { elapsed: number; working: number }) =>
      [elapsed, working].map((seconds) => seconds / 3600);
    return {
      queue: size(queue),
      unknown: size(unknown),
      people: Object.fromEntries(people.map((one) => [one.name.split(' ').at(-1), size(one)])),
    };
  };
  return { at, owner, one, two, chat, message, log, move, read, hours };
}

test('PH-S7 · a reason left while taking over says which message it follows, so a reply that was started can go on', async () => {
  const at = await live.shop('Started reply shop');
  const one = await colleague(at, 'Rana One');
  await say(at, 'Hello');
  const conversation = await chatOf(at);
  await by(at, one, { action: 'take', conversation });
  const { latest } = await readConversation(at.owner.id, at.workspace, conversation);
  const taken = await by(at, at.owner, { action: 'take', conversation, from: one.id, note: 'She is out' });
  expect(taken).toEqual({ id: conversation, note: expect.any(String), after: latest });
  // The same request again, after its answer was lost, moves nothing and leaves no second note.
  const again = await by(at, at.owner, { action: 'take', conversation, from: one.id, note: 'She is out' });
  expect(again).toEqual({ id: conversation });
  expect(await query(at.workspace, "select text from messages where text='She is out'")).toHaveLength(1);
  await by(at, at.owner, {
    action: 'reply',
    conversation,
    text: 'Hello, this is Nour.',
    lastMessage: taken.note,
    request: crypto.randomUUID(),
  });
});

test('PH-S7 · time in the queue and time with each person are counted apart, inside each wait only', async () => {
  const { one, two, chat, message, log, move, read, hours } = await story('Stopwatch');
  // Monday. The shop opens at nine and closes at five.
  await message('2026-01-05T08:30:00Z', 'incoming');
  await move('2026-01-05T10:00:00Z', 'taken', null, one);
  await message('2026-01-05T11:00:00Z', 'incoming');
  await move('2026-01-05T16:00:00Z', 'handed_over', one, two);
  await message('2026-01-06T10:00:00Z', 'outgoing');
  // Tuesday. Nothing that no person sent to the customer ends the second wait. Closing the chat does.
  await message('2026-01-06T12:00:00Z', 'incoming');
  await message('2026-01-06T12:10:00Z', 'outgoing', { automated: true });
  await message('2026-01-06T12:15:00Z', 'note');
  await message('2026-01-06T12:20:00Z', 'outgoing', { state: 'failed' });
  await message('2026-01-06T12:30:00Z', 'incoming');
  await move('2026-01-06T13:00:00Z', 'returned', two, null);
  await log('2026-01-06T14:00:00Z', 'conversation.resolved');
  await asOwner(
    `update conversations set resolved_at='2026-01-06T14:00:00Z',waiting_since=null,
       resolved_arrival=(select max(arrival) from messages where conversation_id=$1) where id=$1`,
    [chat],
  );
  // Wednesday is a holiday. This wait is not over.
  await message('2026-01-07T10:00:00Z', 'incoming');
  await log('2026-01-07T10:00:00Z', 'conversation.reopened', 'customerWrote');
  await move('2026-01-07T11:00:00Z', 'assigned', null, one);

  const until = new Date('2026-01-07T12:00:00Z');
  expect(await hours({ until })).toEqual({
    queue: [1.5 + 1 + 1, 1 + 1],
    unknown: [0, 0],
    people: { One: [6 + 1, 6], Two: [18 + 1, 2 + 1] },
  });
  const waits = await read({ until });
  expect([...new Set(waits.map(({ wait }) => wait))]).toEqual([
    '2026-01-05T08:30:00.000Z',
    '2026-01-06T12:00:00.000Z',
    '2026-01-07T10:00:00.000Z',
  ]);
  expect(waits.filter(({ open }) => open).map(({ holder }) => holder)).toEqual([null, one.id]);
  expect(waits[0]).toEqual({
    conversation: chat,
    wait: '2026-01-05T08:30:00.000Z',
    open: false,
    kind: 'queue',
    holder: null,
    name: null,
    team: null,
    from: '2026-01-05T08:30:00.000Z',
    until: '2026-01-05T10:00:00.000Z',
    elapsed: 5400,
    working: 3600,
  });
  // A report asks for its own period, and gets only the part of each wait that falls inside it.
  expect(
    await hours({ from: new Date('2026-01-06T09:00:00Z'), until: new Date('2026-01-06T13:30:00Z') }),
  ).toEqual({ queue: [0.5, 0.5], unknown: [0, 0], people: { Two: [2, 2] } });
  // Without an end it runs up to this moment.
  const now = await hours();
  expect(now.people.One[0]).toBeGreaterThan(7);
});

test('PH-S7 · a chat closed by mistake goes on waiting, and time before the log began is nobody’s', async () => {
  const { one, two, chat, message, log, move, hours } = await story('Second look');
  await message('2026-01-05T10:00:00Z', 'incoming');
  await log('2026-01-05T11:00:00Z', 'conversation.resolved');
  await log('2026-01-05T12:00:00Z', 'conversation.reopened');
  await move('2026-01-05T12:30:00Z', 'carried_over', null, one);
  await move('2026-01-05T13:00:00Z', 'taken_over', one, two);
  await message('2026-01-05T14:00:00Z', 'outgoing');
  // An answer and a later mistake leave the finished wait as it was.
  await log('2026-01-05T14:30:00Z', 'conversation.resolved');
  await log('2026-01-05T15:00:00Z', 'conversation.reopened');
  expect(await hours()).toEqual({
    queue: [0, 0],
    unknown: [2.5, 2.5],
    people: { One: [0.5, 0.5], Two: [1, 1] },
  });
  expect(await asOwner('select waiting_since from conversations where id=$1', [chat])).toMatchObject({
    rows: [{ waiting_since: null }],
  });
});

test('PH-S7 · a reply that never arrived after the chat was closed does not bring the finished wait back', async () => {
  const { chat, message, log, hours } = await story('Bounced');
  await message('2026-01-05T10:00:00Z', 'incoming');
  await log('2026-01-05T11:00:00Z', 'conversation.resolved');
  await asOwner(
    `update conversations set resolved_at='2026-01-05T11:00:00Z',waiting_since=null,
       resolved_arrival=(select max(arrival) from messages where conversation_id=$1) where id=$1`,
    [chat],
  );
  // Writing to a closed chat opens it again in the same moment, whatever becomes of the message.
  await message('2026-01-05T12:00:00Z', 'outgoing', { state: 'failed' });
  await log('2026-01-05T12:00:00Z', 'conversation.reopened');
  expect((await hours()).queue).toEqual([1, 1]);
  await message('2026-01-05T13:00:00Z', 'incoming');
  await message('2026-01-05T14:00:00Z', 'outgoing');
  expect((await hours()).queue).toEqual([2, 2]);
});

test('PH-S7 · new opening hours leave the time each person had a finished wait as it was, and it adds up to the reply', async () => {
  const { at, owner, one, two, chat, message, move, hours } = await story('Changed hours');
  await asOwner('delete from reply_policies where workspace_id=$1', [at.id]);
  await message('2026-01-05T15:00:00Z', 'incoming');
  await move('2026-01-05T16:00:00Z', 'taken', null, one);
  await move('2026-01-06T10:00:00Z', 'handed_over', one, two);
  await message('2026-01-06T12:00:00Z', 'outgoing');
  const before = await hours();
  expect(before).toEqual({ queue: [1, 1], unknown: [0, 0], people: { One: [18, 2], Two: [2, 2] } });
  await act(owner, at.id, {
    action: 'escalation-policy',
    policy: {
      hours: [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, opens: '00:00', closes: '00:00' })),
      holidays: [],
      warningMinutes: 1,
      escalationMinutes: 2,
    },
  });
  expect(await hours()).toEqual(before);
  const [wait] = await scoped(owner.id, at.id, (tx) => waitsOf(tx, at.id, { chats: [chat] }));
  expect(wait.working / 3600).toBe(5);
  // A wait that ends from now on is judged by the new hours, also for the days before them.
  await message('2026-01-06T13:00:00Z', 'incoming');
  const { people } = await hours();
  expect(people.Two[0] - 2).toBeCloseTo(people.Two[1] - 2, 5);
});

test('PH-S7 · a reply that was refused and sent again ends the time of its holder when it really left', async () => {
  const { at, owner, one, chat, message, move, hours } = await story('Sent again');
  await message('2026-01-05T10:00:00Z', 'incoming');
  await move('2026-01-05T10:30:00Z', 'taken', null, one);
  await message('2026-01-05T11:00:00Z', 'outgoing', { state: 'sent' });
  await asOwner(
    "update messages set attempted_at=created_at,resent_at='2026-01-05T14:00:00Z' where conversation_id=$1 and direction='outgoing'",
    [chat],
  );
  expect(await hours()).toEqual({ queue: [0.5, 0.5], unknown: [0, 0], people: { One: [3.5, 3.5] } });
  const [wait] = await scoped(owner.id, at.id, (tx) => waitsOf(tx, at.id, { chats: [chat] }));
  expect(wait.elapsed / 3600).toBe(4);
});

test('PH-S7 · a chat that never moved counts for whoever has had it since it began', async () => {
  const { one, two, chat, message, move, hours } = await story('Quiet');
  await message('2026-01-05T10:00:00Z', 'incoming');
  await message('2026-01-05T11:00:00Z', 'outgoing');
  expect(await hours()).toMatchObject({ queue: [1, 1], people: {} });
  await asOwner('update conversations set assignee=$2 where id=$1', [chat, one.id]);
  expect(await hours()).toMatchObject({ queue: [0, 0], people: { One: [1, 1] } });
  // The first line says who had it before, also when the chat came with that person.
  await move('2026-01-05T10:15:00Z', 'handed_over', one, two);
  expect(await hours()).toMatchObject({ queue: [0, 0], people: { One: [0.25, 0.25], Two: [0.75, 0.75] } });
});

test('PH-S7 · the conversation brings its transfers and the time each person had it', async () => {
  const at = await live.shop('Panel shop');
  const [one, two] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Two')];
  await say(at, 'Hello');
  const conversation = await chatOf(at);
  const read = (user: User) => readConversation(user.id, at.workspace, conversation);
  const fresh = (await read(one)).handling;
  expect(fresh).toMatchObject({ transfers: [], waits: 1, now: { people: [] }, all: { people: [] } });
  expect(fresh.now!.queue.elapsed).toBeGreaterThanOrEqual(0);
  await by(at, one, { action: 'take', conversation });
  await asOwner(
    `with moved as (update conversations set waiting_since=now()-interval '3 hours' where id=$1),
       clock as (update inbox_escalations set waiting_since=now()-interval '3 hours' where conversation_id=$1)
     update messages set created_at=now()-interval '3 hours' where conversation_id=$1`,
    [conversation],
  );
  await asOwner("update conversation_transfers set at=now()-interval '2 hours' where conversation_id=$1", [
    conversation,
  ]);
  await by(at, one, { action: 'assign', conversation, member: two.id, ...noted });
  const { handling } = await read(two);
  expect(handling.transfers).toMatchObject([
    { cause: 'handed_over', from: 'Rana One', to: 'Sami Two', by: 'Rana One', reason: 'She is off tomorrow' },
    { cause: 'taken', from: null, to: 'Rana One', by: 'Rana One', reason: null },
  ]);
  const near = (seconds: number, hours: number) => Math.abs(seconds - hours * 3600) < 60;
  expect(near(handling.now!.queue.elapsed, 1)).toBe(true);
  expect(near(handling.now!.people[0].elapsed, 2)).toBe(true);
  expect(handling.now!.people.map(({ name }) => name)).toEqual(['Rana One', 'Sami Two']);
  expect(handling.now!.running).toBe(two.id);
  // Once answered, nobody is waiting, and the finished wait stays in the total.
  await by(at, two, {
    action: 'reply',
    conversation,
    text: 'Here I am.',
    lastMessage: (await read(two)).latest,
    request: crypto.randomUUID(),
  });
  const after = (await read(two)).handling;
  expect(after).toMatchObject({ now: null, waits: 1 });
  expect(near(after.all.people[0].elapsed, 2)).toBe(true);
});

test('PH-S7 · a removed customer takes the reasons along, and a closed business its whole log', async () => {
  const at = await live.shop('Forgetting shop');
  const [one, two] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Two')];
  await say(at, 'Hello');
  const conversation = await chatOf(at);
  await by(at, one, { action: 'take', conversation });
  await by(at, one, { action: 'assign', conversation, member: two.id, note: 'The customer moves house' });
  await query(at.workspace, 'select forget_customer((select contact_id from conversations where id=$1))', [
    conversation,
  ]);
  expect((await lines(at, conversation)).map(({ cause, reason }) => [cause, reason])).toEqual([
    ['taken', null],
    ['handed_over', ''],
  ]);
  const { handling } = await readConversation(at.owner.id, at.workspace, conversation);
  expect(handling.transfers.map(({ to, reason }) => [to, reason])).toEqual([
    ['Sami Two', null],
    ['Rana One', null],
  ]);
  await asOwner(
    "insert into workspace_closures (workspace_id,requested_by,requested_at,erase_at) values ($1,$2,now()-interval '1 day',now())",
    [at.workspace, at.owner.id],
  );
  await query(at.workspace, 'select erase_workspace($1)', [at.workspace]);
  expect(
    await asOwner('select 1 from conversation_transfers where workspace_id=$1', [at.workspace]),
  ).toMatchObject({ rows: [] });
});

test('PH-S7 · opening time runs on until the shop closes, also over midnight, and not on a day off', () => {
  const week = [1, 2, 3, 4, 5].map((day) => ({ day, opens: '09:00', closes: '17:00' }));
  const until = (at: string, hours = week, off: string[] = []) => openUntil(at, 'Europe/London', hours, off);
  // 2026-07-01 is a Wednesday, one hour ahead of UTC.
  expect(until('2026-07-01T08:00:00Z')).toBe('2026-07-01T16:00:00Z');
  expect(until('2026-07-01T07:59:00Z')).toBeNull();
  expect(until('2026-07-01T16:00:00Z')).toBeNull();
  expect(until('2026-07-04T10:00:00Z')).toBeNull();
  expect(until('2026-07-01T10:00:00Z', week, ['2026-07-01'])).toBeNull();
  const late = [
    { day: 3, opens: '12:00', closes: '00:00' },
    { day: 4, opens: '00:00', closes: '02:00' },
  ];
  expect(until('2026-07-01T20:00:00Z', late)).toBe('2026-07-02T01:00:00Z');
  expect(until('2026-07-01T20:00:00Z', late, ['2026-07-02'])).toBe('2026-07-01T23:00:00Z');
  const always = [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, opens: '00:00', closes: '00:00' }));
  expect(until('2026-07-01T10:00:00Z', always)).toBe('2026-07-07T23:00:00Z');
});
