import { expect, test } from '@playwright/test';
import { act } from './commerce';
import { liveShops, type LiveShop } from './live-shop';
import { asOwner, takesTurns, type User } from './people';
import { scoped } from '../src/db';
import { eventsIn } from '../src/trail';
import { drainQueue, keepHere, passOnWaiting, watchSharing } from '../src/routing';
import { sharing, sharingAction, wouldGet } from '../src/sharing';
import { actions, readWorkspace } from '../src/workspace';

takesTurns(test);
const live = liveShops(test);
const { query, colleague } = live;

const denied = { status: 403, code: 'denied' };
const by = (at: LiveShop, user: User, data: object) => act(user, at.workspace, data);
const change = (at: LiveShop, user: User, data: object) =>
  sharing(user.id, at.workspace, sharingAction.parse(data));
const rules = (at: LiveShop, share: object = {}, autoAssign = true, user = at.owner) =>
  by(at, user, {
    action: 'routing',
    autoAssign,
    awayReply: { on: false, en: '', ar: '' },
    share: { by: 'capacity', limit: 50, awayMinutes: null, ...share },
  });
const here = (at: LiveShop, ...people: User[]) =>
  query(at.workspace, 'update memberships set seen_at=now(),away_since=null where user_id=any($1::text[])', [
    people.map(({ id }) => id),
  ]);
const drain = (at: LiveShop) => drainQueue({ workspace_id: at.workspace } as never);

/** The example chat of a new business waits with its owner. Settled, only the chats of a test are left. */
const settled = (at: LiveShop) =>
  query(at.workspace, 'update conversations set waiting_since=null where channel_id is null');

let phones = 0;
/** A new customer writes. The answer names the chat and whoever got it. */
async function arrives(at: LiveShop, text = 'Hello', inbox = at.inbox.id) {
  const phone = ++phones;
  const contact = {
    id: Math.floor(Math.random() * 1e9),
    name: `Customer ${phone}`,
    phone_number: `+2010${String(20_000_000 + phone)}`,
  };
  const chat = live.server.chat(at.account, inbox, contact);
  const message = live.server.addMessage(chat, { content: text });
  await at.deliver(live.server.event('message_created', chat, message));
  const [found] = await query<{ id: string; contact: string; channel: string }>(
    at.workspace,
    'select id,contact_id contact,channel_id channel from conversations where channel_id is not null order by created_at desc,id limit 1',
  );
  return { ...found, holder: await holder(at, found.id) };
}
const holder = async (at: LiveShop, chat: string) =>
  (
    await query<{ assignee: string | null }>(at.workspace, 'select assignee from conversations where id=$1', [
      chat,
    ])
  )[0].assignee;
/** Runs the queue until the chat is with this person. Other specs share it on PostgreSQL and may hold a job for a moment. */
const goesTo = (at: LiveShop, chat: string, person: string | null) =>
  expect
    .poll(
      async () => {
        await live.work();
        return holder(at, chat);
      },
      { timeout: 30_000 },
    )
    .toBe(person);
const causes = async (at: LiveShop, chat: string) =>
  (
    await query<{ cause: string }>(
      at.workspace,
      'select cause from conversation_transfers where conversation_id=$1 order by at',
      [chat],
    )
  ).map(({ cause }) => cause);
const told = async (at: LiveShop, user: User) =>
  (await readWorkspace(user.id, at.workspace)).notices!.map(
    ({ kind, conversation }) => `${kind} ${conversation}`,
  );

test('PH-C12 · in turn, each person gets the next chat, whoever has more to do', async () => {
  const at = await live.shop('Turn shop');
  const team = [
    await colleague(at, 'Rana One'),
    await colleague(at, 'Sami Two'),
    await colleague(at, 'Tala Three'),
  ];
  await rules(at, { by: 'turn' });
  await here(at, ...team);
  const got: (string | null)[] = [];
  for (let round = 0; round < 6; round++) got.push((await arrives(at)).holder);
  expect(new Set(got.slice(0, 3)).size).toBe(3);
  expect(got.slice(3)).toEqual(got.slice(0, 3));
  // One of them has much on hand already, and it is still their turn.
  const [first, second] = got;
  for (const by_hand of [1, 2, 3]) {
    const chat = await arrives(at, `Another ${by_hand}`);
    if (chat.holder !== first)
      await by(at, at.owner, { action: 'assign', conversation: chat.id, member: first, note: 'Knows it' });
  }
  expect((await arrives(at)).holder).toBe(first);
  expect((await arrives(at)).holder).toBe(second);
});

test('PH-C12 · by capacity, whoever has the most room gets it, and a limit is never passed', async () => {
  const at = await live.shop('Room shop');
  const [one, two] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Two')];
  await rules(at, { limit: 2 });
  await change(at, at.owner, { action: 'person', member: one.id, limit: 4, subjects: [] });
  await here(at, one, two);
  const got: (string | null)[] = [];
  for (let round = 0; round < 6; round++) got.push((await arrives(at)).holder);
  expect(got.slice(0, 2)).toEqual([one.id, one.id]);
  expect(got.filter((id) => id === one.id)).toHaveLength(4);
  expect(got.filter((id) => id === two.id)).toHaveLength(2);

  // Everyone is full, so it waits where anyone can take it, and the supervisors hear of it.
  const extra = await arrives(at);
  expect(extra.holder).toBeNull();
  expect(await told(at, at.owner)).toContain(`unassigned ${extra.id}`);

  // Closing a chat makes room at once.
  const [mine] = await query<{ id: string }>(
    at.workspace,
    'select id from conversations where assignee=$1 limit 1',
    [two.id],
  );
  await by(at, two, { action: 'resolve', conversation: mine.id });
  await goesTo(at, extra.id, two.id);
  // A higher limit does too.
  const last = await arrives(at);
  expect(last.holder).toBeNull();
  await rules(at, { limit: 3 });
  await goesTo(at, last.id, two.id);
});

test('PH-C12 · a channel, a label or an item points to a subject, and whoever handles it comes first', async () => {
  const at = await live.shop('Subject shop');
  const [bikes, rent, any] = [
    await colleague(at, 'Rana Bikes'),
    await colleague(at, 'Sami Rent'),
    await colleague(at, 'Tala Any'),
  ];
  await by(at, at.owner, { action: 'product', sku: 'BIKE-54', name: 'Road bike 54', amount: 90000 });
  const [item] = await query<{ id: string }>(at.workspace, "select id from products where sku='BIKE-54'");
  const label = crypto.randomUUID();
  await query(
    at.workspace,
    "insert into labels (workspace_id,id,name,colour) values ($1,$2,'Hire','#336699')",
    [at.workspace, label],
  );
  const { channel } = await arrives(at, 'First');
  const made = async (name: string, pointers: object[]) =>
    (await change(at, at.owner, { action: 'subject', name, pointers })).subjects.find(
      (one) => one.name === name,
    )!;
  const buying = await made('Buying', [{ kind: 'product', target: item.id }]);
  const hiring = await made('Hiring', [{ kind: 'label', target: label }]);
  await change(at, at.owner, { action: 'person', member: bikes.id, limit: null, subjects: [buying.id] });
  await change(at, at.owner, { action: 'person', member: rent.id, limit: null, subjects: [hiring.id] });
  await rules(at);
  await here(at, bikes, rent, any);

  // The name may stand in a sentence, in small letters.
  expect((await arrives(at, 'Hi, is the road bike 54 in stock?')).holder).toBe(bikes.id);
  expect((await arrives(at, 'Do you have BIKE-54?')).holder).toBe(bikes.id);
  const hired = await arrives(at, 'How much for a weekend?');
  await query(
    at.workspace,
    'insert into contact_labels (workspace_id,contact_id,label_id) values ($1,$2,$3)',
    [at.workspace, hired.contact, label],
  );
  await by(at, at.owner, { action: 'assign', conversation: hired.id, member: null, note: 'Hire' });
  await drain(at);
  expect(await holder(at, hired.id)).toBe(rent.id);

  // An item says more than the channel, and the channel speaks for the rest.
  await change(at, at.owner, {
    action: 'subject',
    id: hiring.id,
    name: 'Hiring',
    pointers: [
      { kind: 'label', target: label },
      { kind: 'channel', target: channel },
    ],
  });
  expect((await arrives(at, 'Hello there')).holder).toBe(rent.id);
  expect((await arrives(at, 'The Road Bike 54 please')).holder).toBe(bikes.id);

  // It widens in order: whoever takes any subject, then those who named others. Nobody is left out for good.
  await by(at, rent, { action: 'away', away: true });
  expect((await arrives(at, 'Hello again')).holder).toBe(any.id);
  await by(at, any, { action: 'away', away: true });
  expect((await arrives(at, 'Still there?')).holder).toBe(bikes.id);

  await expect(
    change(at, at.owner, {
      action: 'subject',
      name: 'Other',
      pointers: [{ kind: 'channel', target: channel }],
    }),
  ).rejects.toMatchObject({ status: 409, code: 'subjectTaken' });
  await expect(
    change(at, at.owner, { action: 'subject', name: 'BUYING', pointers: [] }),
  ).rejects.toMatchObject({
    code: 'subjectExists',
  });
  // A channel without a name of its own still points to its subject, and says what kind it is.
  await query(at.workspace, 'update channels set name=null where id=$1', [channel]);
  const { subjects, choices } = await sharing(at.owner.id, at.workspace);
  expect(subjects.find(({ id }) => id === hiring.id)?.pointers).toContainEqual({
    kind: 'channel',
    target: channel,
    name: null,
    medium: 'whatsapp',
  });
  expect(choices).toContainEqual({ kind: 'channel', id: channel, name: null, medium: 'whatsapp' });

  const left = await change(at, at.owner, { action: 'remove', id: buying.id });
  expect(left.subjects.map(({ name }) => name)).toEqual(['Hiring']);
  expect(left.people.find(({ id }) => id === bikes.id)?.subjects).toEqual([]);
});

test('PH-C12 · among people for a subject the language decides, and a chat never leaves its team', async () => {
  const at = await live.shop('Language shop');
  const [arabic, english, outside] = [
    await colleague(at, 'Rana Arabic'),
    await colleague(at, 'Sami English'),
    await colleague(at, 'Tala Outside'),
  ];
  await by(at, at.owner, { action: 'languages', member: arabic.id, languages: ['ar'] });
  await by(at, at.owner, { action: 'languages', member: english.id, languages: ['en'] });
  const team = await by(at, at.owner, { action: 'team', name: 'Repairs', members: [arabic.id, english.id] });
  await arrives(at);
  await query(at.workspace, 'update channels set team_id=$1', [team.id]);
  await rules(at);
  await here(at, arabic, english, outside);
  expect((await arrives(at, 'هل الدراجة متاحة؟')).holder).toBe(arabic.id);
  expect((await arrives(at, 'هل يمكن الإصلاح اليوم؟')).holder).toBe(arabic.id);
  expect((await arrives(at, 'Can you repair it today?')).holder).toBe(english.id);
  await by(at, english, { action: 'away', away: true });
  expect((await arrives(at, 'Can you repair it tomorrow?')).holder).toBe(arabic.id);
  await by(at, arabic, { action: 'away', away: true });
  const waits = await arrives(at, 'Anyone?');
  expect(waits.holder).toBeNull();
  expect(await told(at, at.owner)).toContain(`unassigned ${waits.id}`);
});

test('PH-C12 · people who are busy, on a break, off shift or gone are passed over, and the settings say why', async () => {
  const at = await live.shop('Absent shop');
  const manager = await colleague(at, 'Omar Lead', 'manager');
  const names = ['Busy', 'Break', 'Off', 'Gone', 'Full', 'Free'];
  const people = Object.fromEntries(
    await Promise.all(names.map(async (name) => [name, await colleague(at, `Rep ${name}`)])),
  ) as Record<string, User>;
  await rules(at);
  await by(at, at.owner, {
    action: 'attendance-policy',
    policy: { shifts: true, idleMinutes: 5, silenceMinutes: 3, longestHours: 14 },
  });
  for (const name of names.filter((one) => one !== 'Off'))
    await by(at, people[name], { action: 'start-shift' });
  await here(at, ...Object.values(people));
  await by(at, people.Break, { action: 'start-break' });
  // A supervisor marks somebody else.
  await by(at, manager, { action: 'away', member: people.Busy.id, away: true });
  await query(at.workspace, "update memberships set seen_at=now()-interval '20 minutes' where user_id=$1", [
    people.Gone.id,
  ]);
  const first = await arrives(at);
  await by(at, at.owner, {
    action: 'assign',
    conversation: first.id,
    member: people.Full.id,
    ...(first.holder && { note: 'Knows it' }),
  });
  await change(at, at.owner, { action: 'person', member: people.Full.id, limit: 1, subjects: [] });

  const next = await wouldGet(manager.id, at.workspace, {});
  expect(next.people[0]).toMatchObject({ id: people.Free.id, skipped: null });
  expect(Object.fromEntries(next.people.map(({ name, skipped }) => [name, skipped]))).toMatchObject({
    'Rep Busy': 'busy',
    'Rep Break': 'break',
    'Rep Off': 'off',
    'Rep Gone': 'gone',
    'Rep Full': 'full',
    'Omar Lead': 'role',
  });
  expect((await arrives(at)).holder).toBe(people.Free.id);

  // Another tab in front does not make somebody absent, as long as they looked here lately.
  await keepHere(at.workspace, people.Gone.id);
  expect((await wouldGet(manager.id, at.workspace, {})).people[0].id).toBe(people.Gone.id);
  await query(at.workspace, "update memberships set seen_at=now()-interval '3 hours' where user_id=$1", [
    people.Gone.id,
  ]);
  expect((await wouldGet(manager.id, at.workspace, {})).people[0].id).toBe(people.Free.id);
  expect(
    await query(
      at.workspace,
      "select action from tenant_audit where action like 'staff.away%' and actor=$1 and subject=$2",
      [manager.id, people.Busy.id],
    ),
  ).toEqual([{ action: 'staff.away.set' }]);
});

const allWeek = [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, opens: '00:00', closes: '00:00' }));
const hours = (at: LiveShop, open = allWeek) =>
  by(at, at.owner, {
    action: 'escalation-policy',
    policy: { hours: open, holidays: [], warningMinutes: 5, escalationMinutes: 10 },
  });
const ahead = (minutes: number) => new Date(Date.now() + minutes * 60_000);
const pass = (at: LiveShop, minutes: number) => passOnWaiting({ workspace_id: at.workspace }, ahead(minutes));

test('PH-C12 · a waiting chat leaves somebody who is away, after the time the business sets', async () => {
  const at = await live.shop('Hand on shop');
  const [one, two] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Two')];
  await hours(at);
  await rules(at);
  await here(at, one);
  const chat = await arrives(at);
  expect(chat.holder).toBe(one.id);
  const [{ waiting_since: since }] = await query<{ waiting_since: Date }>(
    at.workspace,
    'select waiting_since from conversations where id=$1',
    [chat.id],
  );
  await here(at, two);
  await by(at, one, { action: 'away', away: true });
  // Off until the business turns it on.
  await pass(at, 600);
  expect(await holder(at, chat.id)).toBe(one.id);

  await rules(at, { awayMinutes: 10 });
  await pass(at, 9);
  expect(await holder(at, chat.id)).toBe(one.id);
  await pass(at, 11);
  expect(await holder(at, chat.id)).toBe(two.id);
  expect(await causes(at, chat.id)).toEqual(['routed', 'holder_away']);
  expect(await told(at, two)).toContain(`assigned ${chat.id}`);
  const lines = await scoped(at.owner.id, at.workspace, (tx) =>
    eventsIn(tx, at.workspace, chat.id, null, null),
  );
  expect([...lines.values()].flat().at(-1)).toMatchObject({
    from: 'Rana One',
    to: 'Sami Two',
    because: 'holderAway',
  });

  // Nobody is left, so it goes back to the queue, still counted from the customer's own message.
  await by(at, two, { action: 'away', away: true });
  await pass(at, 11);
  expect(await holder(at, chat.id)).toBeNull();
  expect(await told(at, at.owner)).toContain(`unassigned ${chat.id}`);
  expect(await query(at.workspace, 'select waiting_since from conversations where id=$1', [chat.id])).toEqual(
    [{ waiting_since: since }],
  );

  // Whoever answered, or came back, keeps the chat.
  await by(at, one, { action: 'away', away: false });
  await goesTo(at, chat.id, one.id);
  await pass(at, 600);
  expect(await holder(at, chat.id)).toBe(one.id);
});

test('PH-C12 · a break, the end of a shift and a closed app count as away, and closed hours do not count', async () => {
  const at = await live.shop('Shift shop');
  const [one, two] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Two')];
  await hours(at);
  await rules(at, { awayMinutes: 5 });
  await by(at, at.owner, {
    action: 'attendance-policy',
    policy: { shifts: true, idleMinutes: 5, silenceMinutes: 3, longestHours: 14 },
  });
  for (const rep of [one, two]) await by(at, rep, { action: 'start-shift' });
  await here(at, one);
  const chat = await arrives(at);
  expect(chat.holder).toBe(one.id);
  await pass(at, 60);
  expect(await holder(at, chat.id)).toBe(one.id);

  await here(at, two);
  await by(at, one, { action: 'start-break' });
  await pass(at, 4);
  expect(await holder(at, chat.id)).toBe(one.id);
  await pass(at, 6);
  expect(await holder(at, chat.id)).toBe(two.id);

  await by(at, one, { action: 'end-break' });
  await here(at, one);
  await by(at, two, { action: 'end-shift' });
  await pass(at, 6);
  expect(await holder(at, chat.id)).toBe(one.id);

  await by(at, two, { action: 'start-shift' });
  await here(at, two);
  await query(at.workspace, "update memberships set seen_at=now()-interval '1 hour' where user_id=$1", [
    one.id,
  ]);
  // Closed today and tomorrow, whatever day it is.
  const day = new Date().getUTCDay() || 7;
  await hours(at, [{ day: ((day + 2) % 7) + 1, opens: '09:00', closes: '17:00' }]);
  await pass(at, 60);
  expect(await holder(at, chat.id)).toBe(one.id);
  await hours(at);
  await pass(at, 6);
  expect(await holder(at, chat.id)).toBe(two.id);
});

test('PH-C12 · a tab that somebody left open does not keep their waiting chats', async () => {
  const at = await live.shop('Forgotten tab shop');
  const [one, two] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Two')];
  await hours(at);
  await rules(at, { awayMinutes: 5 });
  await here(at, one);
  const chat = await arrives(at);
  expect(chat.holder).toBe(one.id);
  const long = "now()-interval '3 hours'";
  await query(
    at.workspace,
    `update conversations set waiting_since=${long},assigned_at=${long} where id=$1`,
    [chat.id],
  );
  await query(at.workspace, `update memberships set seen_at=${long} where user_id=$1`, [one.id]);
  await keepHere(at.workspace, one.id);
  await here(at, two);
  await pass(at, 0);
  expect(await holder(at, chat.id)).toBe(two.id);
});

test('PH-C12 · passing on starts again after it has failed, and leaves the example chat alone', async () => {
  const at = await live.shop('Retry shop');
  const rep = await colleague(at, 'Rana One');
  await hours(at);
  await rules(at, { awayMinutes: 5 });
  await here(at, rep);
  await pass(at, 600);
  const example = 'select assignee from conversations where channel_id is null';
  expect(await query(at.workspace, example)).toEqual([{ assignee: at.owner.id }]);

  const chat = await arrives(at);
  const back = "now()-interval '1 day'";
  await query(
    at.workspace,
    `update conversations set waiting_since=${back},assigned_at=${back} where id=$1`,
    [chat.id],
  );
  await query(at.workspace, `update memberships set away_since=${back} where user_id=$1`, [rep.id]);
  await query(
    at.workspace,
    `insert into jobs (workspace_id,kind,subject,attempts,failed_at,run_at)
     values ($1::uuid,'queue.pass-on',$1::text,8,now(),now()+interval '1 hour')`,
    [at.workspace],
  );
  const stopped = () =>
    query<{ stopped: boolean }>(
      at.workspace,
      "select failed_at is not null stopped from jobs where kind='queue.pass-on'",
    );
  const round = Date.now() + 60_000;
  await watchSharing(round);
  expect(await stopped()).toEqual([{ stopped: true }]);
  await query(at.workspace, "update jobs set run_at=now() where kind='queue.pass-on'");
  await watchSharing(round + 31_000);
  expect(await stopped()).toEqual([{ stopped: false }]);
  await goesTo(at, chat.id, null);
});

test('PH-C12 · the worker finds chats that time has freed or made late, and asks once', async () => {
  const at = await live.shop('Round shop');
  await settled(at);
  const [one, two] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Two')];
  await hours(at);
  await rules(at, { awayMinutes: 5 });
  const queued = await arrives(at);
  expect(queued.holder).toBeNull();
  await here(at, one);
  const jobs = () =>
    query<{ kind: string }>(at.workspace, "select kind from jobs where kind like 'queue.%' order by kind");
  await query(at.workspace, "delete from jobs where kind like 'queue.%'");
  const round = Date.now() + 3_600_000;
  await watchSharing(round);
  await watchSharing(round + 31_000);
  expect(await jobs()).toEqual([{ kind: 'queue.drain' }]);
  await goesTo(at, queued.id, one.id);

  await here(at, two);
  const back = "now()-interval '20 minutes'";
  await query(at.workspace, `update memberships set away_since=${back} where user_id=$1`, [one.id]);
  await query(
    at.workspace,
    `update conversations set waiting_since=${back},assigned_at=${back} where id=$1`,
    [queued.id],
  );
  await watchSharing(round + 62_000);
  expect(await jobs()).toEqual([{ kind: 'queue.pass-on' }]);
  await goesTo(at, queued.id, two.id);
});

test('PH-C12 · two workers at once give a chat to one person only, and nobody goes over the limit', async () => {
  const at = await live.shop('Race shop');
  await settled(at);
  const team = [];
  for (const name of ['One', 'Two', 'Three']) team.push(await colleague(at, `Rep ${name}`));
  await rules(at, { limit: 4 });
  const chats: string[] = [];
  for (let one = 0; one < 14; one++) chats.push((await arrives(at)).id);
  await here(at, ...team);
  await Promise.all([1, 2, 3, 4].map(() => drain(at)));
  const lines = await query<{ chat: string; to: string }>(
    at.workspace,
    `select conversation_id chat,to_user "to" from conversation_transfers where cause='routed'`,
  );
  // Three people with room for four each: twelve chats, each given once.
  expect(lines).toHaveLength(12);
  expect(new Set(lines.map(({ chat }) => chat)).size).toBe(12);
  for (const { id } of team) expect(lines.filter(({ to }) => to === id)).toHaveLength(4);
  expect(
    await query(
      at.workspace,
      'select 1 from conversations where assignee is null and waiting_since is not null',
    ),
  ).toHaveLength(2);

  // Two arrivals and a hand-over at the same moment.
  await hours(at);
  await rules(at, { limit: 20, awayMinutes: 5 });
  await by(at, team[0], { action: 'away', away: true });
  await Promise.all([pass(at, 6), pass(at, 6), drain(at), drain(at), arrives(at, 'One more')]);
  await drain(at);
  const moved = await query<{ chat: string; count: number }>(
    at.workspace,
    `select conversation_id chat,count(*)::int count from conversation_transfers where cause='holder_away' group by 1`,
  );
  expect(moved).toHaveLength(4);
  expect(moved.every(({ count }) => count === 1)).toBe(true);
  expect(
    await query(
      at.workspace,
      'select 1 from conversations where waiting_since is not null and (assignee is null or assignee=$1)',
      [team[0].id],
    ),
  ).toEqual([]);
});

test('PH-C12 · a subject that is removed while somebody gets it leaves one clear answer', async () => {
  const at = await live.shop('Removed shop');
  const rep = await colleague(at, 'Rana One');
  for (let round = 0; round < 12; round++) {
    const { subjects } = await change(at, at.owner, { action: 'subject', name: 'Hiring', pointers: [] });
    const [gone, given] = await Promise.allSettled([
      change(at, at.owner, { action: 'remove', id: subjects[0].id }),
      change(at, at.owner, { action: 'person', member: rep.id, limit: null, subjects: [subjects[0].id] }),
    ]);
    expect(gone.status).toBe('fulfilled');
    if (given.status === 'rejected') expect(given.reason).toMatchObject({ status: 404 });
  }
});

test('PH-C12 · the preview names the person who then gets the chat', async () => {
  const at = await live.shop('Preview shop');
  const team = [
    await colleague(at, 'Rana One'),
    await colleague(at, 'Sami Two'),
    await colleague(at, 'Tala Three'),
  ];
  await by(at, at.owner, { action: 'languages', member: team[0].id, languages: ['ar'] });
  for (const by_ of ['turn', 'capacity']) {
    await rules(at, { by: by_ });
    await here(at, ...team);
    for (const [text, language] of [
      ['Hello', 'en'],
      ['مرحبا', 'ar'],
      ['Good day', 'en'],
    ] as const) {
      const { people } = await wouldGet(at.owner.id, at.workspace, { language });
      expect((await arrives(at, text)).holder, `${by_} ${text}`).toBe(people[0].id);
    }
  }
});

test('PH-C12 · the owner sets the rules, whoever leads the whole business sets people and subjects', async () => {
  const at = await live.shop('Rights shop');
  const [agent, other] = [await colleague(at, 'Rana One'), await colleague(at, 'Sami Two')];
  const manager = await colleague(at, 'Omar Lead', 'manager');
  const leader = await colleague(at, 'Lina Team', 'manager');
  await by(at, at.owner, { action: 'team', name: 'Repairs', members: [leader.id, agent.id] });
  await asOwner("update memberships set scope='teams' where user_id=$1", [leader.id]);

  await expect(rules(at, {}, true, manager)).rejects.toMatchObject(denied);
  expect(() => rules(at, { limit: 0 })).toThrow();
  await expect(sharing(agent.id, at.workspace)).rejects.toMatchObject(denied);
  await expect(wouldGet(agent.id, at.workspace, {})).rejects.toMatchObject(denied);
  await expect(by(at, agent, { action: 'away', member: other.id, away: true })).rejects.toMatchObject(denied);

  const seen = await change(at, manager, { action: 'subject', name: 'Hiring', pointers: [] });
  const [{ id: subject }] = seen.subjects;
  await change(at, manager, { action: 'person', member: agent.id, limit: 3, subjects: [subject] });
  await by(at, at.owner, { action: 'team', name: 'Sales', members: [other.id] });
  // One team's supervisor sees those people, marks them as busy and changes nothing else.
  const own = await sharing(leader.id, at.workspace);
  expect(own).toMatchObject({ mayEdit: false });
  expect(own.people.map(({ name }) => name)).toEqual(['Lina Team', 'Rana One']);
  // The choices belong to forms that this supervisor does not have, and would name other teams.
  expect(own.choices).toEqual([]);
  expect(own.people[1]).toMatchObject({ limit: 3, subjects: [subject] });
  await expect(wouldGet(leader.id, at.workspace, {})).rejects.toMatchObject(denied);
  await expect(change(at, leader, { action: 'remove', id: subject })).rejects.toMatchObject(denied);
  await by(at, leader, { action: 'away', member: agent.id, away: true });
  await expect(by(at, leader, { action: 'away', member: other.id, away: true })).rejects.toMatchObject({
    status: 404,
  });
  expect((await sharing(manager.id, at.workspace)).people.find(({ id }) => id === agent.id)?.away).toBe(true);

  // Another business sees none of it.
  const elsewhere = await live.shop('Elsewhere shop');
  await expect(sharing(at.owner.id, elsewhere.workspace)).rejects.toMatchObject(denied);
  await expect(
    change(elsewhere, elsewhere.owner, { action: 'person', member: agent.id, limit: 1, subjects: [] }),
  ).rejects.toMatchObject({ status: 404 });
  // A form from before these rules leaves them as they are.
  await rules(at, { by: 'turn', limit: 7, awayMinutes: 30 });
  await by(at, at.owner, { action: 'routing', autoAssign: true, awayReply: { on: false, en: '', ar: '' } });
  expect((await sharing(at.owner.id, at.workspace)).rules).toEqual({
    on: true,
    by: 'turn',
    limit: 7,
    awayMinutes: 30,
  });
  expect(actions.safeParse({ action: 'away', away: true }).success).toBe(true);
});
