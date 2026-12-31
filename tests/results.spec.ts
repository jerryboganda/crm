import { expect, test } from '@playwright/test';
import { act, sell, shop, type Shop } from './commerce';
import { asOwner, person, takesTurns, type User } from './people';
import { scoped } from '../src/db';
import { periodOf } from '../src/target-periods';
import { actTargets, readTargets, targetAction, targetFilters } from '../src/targets';
import { runJobs } from '../src/jobs';
import { handlers, runOnce } from '../src/worker';
import { buildReport, type ReportKind } from '../src/reports/files';
import {
  listFilters,
  personSummary,
  resultFilters,
  resultRecords,
  summaryFilters,
  teamResults,
  type Figure,
} from '../src/reports/results';
import {
  readSaved,
  saveDay,
  saveDays,
  savedFilters,
  savedListFilters,
  savedRecords,
} from '../src/reports/saved';
import { targetOrderFilters, targetOrders } from '../src/reports/target-orders';

takesTurns(test);

const denied = { status: 403 };
const missing = { status: 404 };
const today = new Date().toISOString().slice(0, 10);
/** A day in the middle of a month that is over, at whatever hour this runs. */
const past = periodOf('month', today, -1);
const day = `${past.from.slice(0, 8)}15`;
const next = `${past.from.slice(0, 8)}16`;
const at = (time: string, on = day) => `${on}T${time}Z`;

/** A bicycle shop that is open from nine to five every day, with three sellers and those who lead them. */
async function crew() {
  const [owner, ada, ben, cleo, lead, finn] = await Promise.all(
    ['Olive Owner', 'Ada Rep', 'Ben Rep', 'Cleo Rep', 'Lee Lead', 'Finn Finance'].map(person),
  );
  const business = await shop(owner, 'Bicycle shop', 'retail');
  for (const rep of [ada, ben, cleo]) await business.join(rep, 'agent');
  await business.join(lead, 'manager');
  await business.join(finn, 'finance');
  await act(owner, business.id, {
    action: 'escalation-policy',
    policy: {
      hours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ day: weekday, opens: '09:00', closes: '17:00' })),
      holidays: [],
      warningMinutes: 3,
      escalationMinutes: 5,
    },
  });
  // The chat that came with the shop wrote today, and these tests are about other days.
  await asOwner('delete from reply_policies where workspace_id=$1', [business.id]);
  await asOwner("update workspaces set created_at=now()-interval '100 days' where id=$1", [business.id]);
  const team = crypto.randomUUID();
  await asOwner("insert into teams (workspace_id,id,name) values ($1,$2,'North')", [business.id, team]);
  for (const one of [ada, ben, lead])
    await asOwner('insert into team_members (workspace_id,team_id,user_id) values ($1,$2,$3)', [
      business.id,
      team,
      one.id,
    ]);
  await asOwner("update memberships set scope='teams' where workspace_id=$1 and user_id=$2", [
    business.id,
    lead.id,
  ]);
  return { ...business, owner, ada, ben, cleo, lead, finn, team };
}
type Crew = Awaited<ReturnType<typeof crew>>;

const add = (shop: Shop, table: string, values: Record<string, unknown>) =>
  asOwner(
    `insert into ${table} (workspace_id,${Object.keys(values)}) values ($1,${Object.keys(values).map((_, index) => `$${index + 2}`)})`,
    [shop.id, ...Object.values(values)],
  );
let customers = 0;
async function chat(shop: Shop, holder: User | null, channel = 'Counter') {
  const [contact, conversation] = [crypto.randomUUID(), crypto.randomUUID()];
  await add(shop, 'contacts', { id: contact, name: `Customer ${++customers}` });
  await add(shop, 'conversations', {
    id: conversation,
    contact_id: contact,
    channel,
    assignee: holder?.id ?? null,
    created_at: past.from,
  });
  return { contact, conversation };
}
const message = (
  shop: Shop,
  conversation: string,
  time: string,
  by: User | null = null,
  extra: Record<string, unknown> = {},
) =>
  add(shop, 'messages', {
    id: crypto.randomUUID(),
    conversation_id: conversation,
    direction: by ? 'outgoing' : 'incoming',
    actor: by?.id ?? null,
    text: by ? 'Yes, we have it' : 'Is it in stock?',
    created_at: time,
    ...(by ? { state: 'sent' } : { needs_answer: true }),
    ...extra,
  });
/** A customer who writes at eleven, and the reply after so many minutes, if there is one. */
async function waited(shop: Shop, by: User, minutes: number | null, start = '11:00:00') {
  const { conversation } = await chat(shop, by);
  await message(shop, conversation, at(start));
  if (minutes !== null)
    await message(shop, conversation, new Date(Date.parse(at(start)) + minutes * 60_000).toISOString(), by);
  return conversation;
}
async function sold(
  shop: Shop,
  by: User | null,
  { amount = 5000, refunded = 0, time = at('12:00:00'), channel = 'Counter', currency = 'GBP' } = {},
) {
  const { conversation } = await chat(shop, by, channel);
  const [deal, quote] = [crypto.randomUUID(), crypto.randomUUID()];
  const ref = crypto.randomUUID().replaceAll('-', '');
  await add(shop, 'opportunities', {
    id: deal,
    conversation_id: conversation,
    name: 'Bike',
    stage: 'Paid',
    sales_owner: by?.id ?? null,
  });
  await add(shop, 'quotes', {
    id: quote,
    opportunity_id: deal,
    name: 'City bike',
    amount,
    currency,
    expires_at: at('23:00:00', next),
  });
  await add(shop, 'orders', {
    ref,
    quote_id: quote,
    status: 'paid',
    settled_at: time,
    owner_id: by?.id ?? null,
    refunded,
  });
  return { ref, conversation };
}
async function aim(shop: Crew, who: User | null, deals: number, period = 'day') {
  await actTargets(
    shop.owner.id,
    shop.id,
    targetAction.parse({
      action: 'set-target',
      ...(who && { person: who.id }),
      period,
      day: today,
      deals,
      value: null,
    }),
  );
  await asOwner('update sales_targets set starts_on=$2::date where workspace_id=$1 and period=$3', [
    shop.id,
    past.from,
    period,
  ]);
}
const team = (who: User, shop: Shop, query: Record<string, string> = {}) =>
  teamResults(who.id, shop.id, resultFilters.parse({ day, ...query }));
const summary = (who: User, shop: Shop, query: Record<string, string> = {}) =>
  personSummary(who.id, shop.id, summaryFilters.parse({ day, ...query }));
const list = (who: User, shop: Shop, figure: Figure, query: Record<string, string> = {}) =>
  resultRecords(who.id, shop.id, listFilters.parse({ day, figure, ...query }));
const rowOf = <Row extends { name: string | null }>(rows: Row[], name: string | null) =>
  rows.find((row) => row.name === name)!;
/** A shift as clocking in and out leaves it, with an hour for lunch. */
async function shift(shop: Shop, who: User, from: string, until: string, lunch = true) {
  const id = crypto.randomUUID();
  await add(shop, 'shifts', {
    id,
    user_id: who.id,
    started_at: from,
    ended_at: until,
    connected_until: until,
    breaks: JSON.stringify(lunch ? [{ from: at('12:30:00'), until: at('13:30:00') }] : []),
  });
  return id;
}
const useShifts = (shop: Crew) =>
  act(shop.owner, shop.id, {
    action: 'attendance-policy',
    policy: { shifts: true, idleMinutes: 5, silenceMinutes: 3, longestHours: 14 },
  });

test('PH-R4 · of 60 waits 51 were in time, 6 late and 3 unanswered, which is 85%, and 5 of 6 deals are 83.3%', async () => {
  const shop = await crew();
  const { ada, ben, cleo, owner } = shop;
  for (const [who, inTime, late, none] of [
    [ada, 20, 1, 1],
    [ben, 16, 3, 1],
    [cleo, 15, 2, 1],
  ] as const) {
    for (let one = 0; one < inTime; one++) await waited(shop, who, 1 + (one % 5));
    for (let one = 0; one < late; one++) await waited(shop, who, 9);
    for (let one = 0; one < none; one++) await waited(shop, who, null);
  }
  for (const who of [ada, ada, ada, ben, cleo]) await sold(shop, who);
  for (const who of [ada, ben, cleo]) await aim(shop, who, 2);

  const report = await team(owner, shop);
  expect(report.total).toMatchObject({
    waits: 60,
    inTime: 51,
    late: 6,
    unanswered: 3,
    share: 850,
    deals: 5,
    target: 6,
    reached: 833,
  });
  expect(report.summed).toBe(true);
  expect(rowOf(report.rows, 'Ada Rep')).toMatchObject({
    waits: 22,
    inTime: 20,
    late: 1,
    unanswered: 1,
    share: 909,
    deals: 3,
    target: 2,
    reached: 1500,
  });
  // Each customer who needed somebody is in exactly one of the three columns.
  for (const row of [...report.rows, report.total])
    expect(row.inTime + row.late + row.unanswered).toBe(row.waits);
  for (const field of ['waits', 'inTime', 'late', 'unanswered', 'deals'] as const)
    expect(report.rows.reduce((sum, row) => sum + row[field], 0)).toBe(report.total[field]);

  // A target of the business itself comes before the sum of the people's.
  await aim(shop, null, 10);
  expect(await team(owner, shop)).toMatchObject({ summed: false, total: { target: 10, reached: 500 } });
});

test('PH-R4 · days, weeks, months, own dates and shifts each hold what happened in them', async () => {
  const shop = await crew();
  const { ada, ben, owner } = shop;
  await useShifts(shop);
  await waited(shop, ada, 2, '09:30:00');
  await waited(shop, ada, 2, '15:00:00');
  await waited(shop, ben, 2, '10:00:00');
  await sold(shop, ada, { time: at('11:00:00') });
  await sold(shop, ada, { time: at('11:00:00', next) });
  await sold(shop, ada, { time: at('11:00:00', past.from) });
  await sold(shop, ada, { amount: 900, refunded: 900 });
  await aim(shop, ada, 4);
  await aim(shop, ada, 9, 'month');
  await shift(shop, ada, at('09:00:00'), at('14:00:00'));
  const of = async (query: Record<string, string>) => {
    const { waits, deals, target, worked } = rowOf((await team(owner, shop, query)).rows, 'Ada Rep');
    return { waits, deals, target, hours: worked! / 3600 };
  };
  // An order that was paid back in full is no deal.
  expect(await of({})).toEqual({ waits: 2, deals: 1, target: 4, hours: 4 });
  expect(await of({ period: 'month' })).toEqual({ waits: 2, deals: 3, target: 9, hours: 4 });
  const week = periodOf('week', day);
  expect(await of({ period: 'week' })).toMatchObject({
    deals: next <= week.through ? 2 : 1,
    target: null,
  });
  expect(await of({ period: 'own', from: day, through: next })).toMatchObject({ deals: 2, target: null });
  // The wait at three o'clock began after the shift. Whoever had none is not in this report.
  const shifts = await team(owner, shop, { period: 'shift' });
  expect(shifts.rows.map(({ name, waits, deals, target }) => ({ name, waits, deals, target }))).toEqual([
    { name: 'Ada Rep', waits: 1, deals: 1, target: 4 },
  ]);
  expect(shifts.rows[0].spans).toEqual([
    { from: new Date(at('09:00:00')).toISOString(), until: new Date(at('14:00:00')).toISOString() },
  ]);
  expect(shifts.total).toMatchObject({ waits: 1, deals: 1, target: 4 });

  // With one channel the target of all of them would say too little was reached.
  expect(await of({ channel: 'Counter' })).toMatchObject({ deals: 1, target: null });
  expect(await of({ channel: 'Phone line' })).toMatchObject({ waits: 0, deals: 0 });
  for (const wrong of [
    { period: 'own' },
    { period: 'own', from: next, through: day },
    { period: 'own', from: '2020-01-01', through: '2021-01-01' },
    { period: 'day', from: day, through: day },
  ])
    expect(resultFilters.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
});

test('PH-R4 · a wait is credited to whoever replied, or else to whoever had the chat', async () => {
  const shop = await crew();
  const { ada, ben, owner } = shop;
  const { conversation } = await chat(shop, ada);
  await message(shop, conversation, at('10:00:00'));
  await message(shop, conversation, at('10:03:00'), ben);
  // Nobody can say who typed on the phone of the shop.
  const phone = await chat(shop, ada);
  await message(shop, phone.conversation, at('10:00:00'));
  await message(shop, phone.conversation, at('10:02:00'), null, {
    direction: 'outgoing',
    needs_answer: false,
    sent_from: 'phone',
    state: 'sent',
  });
  await waited(shop, ada, null);
  const queue = await chat(shop, null);
  await message(shop, queue.conversation, at('10:00:00'));
  const { rows, total } = await team(owner, shop);
  const brief = (name: string | null) => {
    const { inTime, unanswered } = rowOf(rows, name);
    return { inTime, unanswered };
  };
  expect(brief('Ben Rep')).toEqual({ inTime: 1, unanswered: 0 });
  expect(brief('Ada Rep')).toEqual({ inTime: 0, unanswered: 1 });
  expect(brief(null)).toEqual({ inTime: 1, unanswered: 1 });
  expect(total.waits).toBe(4);
});

/** One day with something behind every figure. */
async function fullDay() {
  const shop = await crew();
  const { ada, ben, owner } = shop;
  await useShifts(shop);
  await shift(shop, ada, at('09:00:00'), at('17:00:00'));
  const first = await waited(shop, ada, 1);
  await message(shop, first, at('12:00:00'));
  await message(shop, first, at('12:03:00'), ada);
  await message(shop, first, at('12:04:00'), ada);
  await message(shop, first, at('14:00:00'));
  await message(shop, first, at('14:20:00'), ada);
  await waited(shop, ada, 3);
  await waited(shop, ada, 20);
  await waited(shop, ada, null);
  await waited(shop, ben, 2);
  await sold(shop, ada);
  await sold(shop, ada, { refunded: 2000 });
  await sold(shop, ada, { refunded: 5000 });
  await sold(shop, null);
  // The same customer in a second chat is one customer.
  const { rows } = await asOwner('select contact_id from conversations where id=$1', [first]);
  const again = crypto.randomUUID();
  await add(shop, 'conversations', {
    id: again,
    contact_id: (rows[0] as { contact_id: string }).contact_id,
    channel: 'Counter',
    assignee: ada.id,
    created_at: past.from,
  });
  await message(shop, again, at('15:00:00'), ada);
  for (const [status, due] of [
    ['done', at('10:00:00')],
    ['done', at('11:00:00')],
    ['scheduled', at('12:00:00')],
    ['cancelled', at('13:00:00')],
    ['done', at('13:00:00', next)],
  ])
    await add(shop, 'tasks', {
      id: crypto.randomUUID(),
      conversation_id: first,
      note: `Call about the ${status} bike`,
      due_at: due,
      status,
      owner_id: ada.id,
    });
  return { ...shop, owner, first };
}

test('PH-R5 · a person’s summary holds attendance, customers, messages, reply times and follow-ups', async () => {
  const shop = await fullDay();
  const { ada, ben, owner } = shop;
  const mine = await summary(ada, shop);
  expect(mine).toMatchObject({
    person: { id: ada.id, name: 'Ada Rep' },
    wide: false,
    attendance: { shifts: 1, worked: 7 * 3600, breaks: 3600, active: 0 },
    row: { waits: 6, inTime: 3, late: 2, unanswered: 1, share: 500, deals: 2 },
    // Three who were answered. The one who still waits has had no word from her.
    customers: 3,
    sent: 7,
    received: 5,
    // Working minutes: 1, 3 and 20 for the first replies, 3 and 20 for the later ones.
    first: { count: 3, mean: 8 * 60, median: 3 * 60 },
    later: { count: 2, mean: 11.5 * 60, median: 11.5 * 60 },
    tasks: { done: 2, planned: 0, overdue: 1, cancelled: 1 },
    // Nobody has reviewed a reply yet, so there is no figure and no empty one either.
    quality: null,
  });
  expect(await summary(owner, shop, { person: ada.id })).toMatchObject({
    wide: true,
    sent: 7,
    row: mine.row,
  });
  const quiet = await summary(ben, shop, { day: next });
  expect(quiet).toMatchObject({
    customers: 0,
    sent: 0,
    first: { count: 0, mean: null, median: null },
    row: { waits: 0, share: null },
    attendance: { shifts: 0, worked: 0 },
  });
});

test('PH-R3, PH-R4 and PH-R5 · every figure opens exactly what it counts', async () => {
  const shop = await fullDay();
  const { ada, ben, owner, lead } = shop;
  const figures: Figure[] = ['waits', 'inTime', 'late', 'unanswered', 'deals'];
  for (const reader of [owner, lead, ada])
    for (const period of ['day', 'month', 'shift']) {
      const report = await team(reader, shop, { period });
      for (const row of [...report.rows, report.total])
        for (const figure of figures) {
          const about = `${reader.name}, ${period}, ${row.name ?? row.kind}, ${figure}`;
          const who: Record<string, string> =
            row.kind === 'everyone' ? {} : { person: row.kind === 'nobody' ? 'none' : (row.id as string) };
          const found = await list(reader, shop, figure, { period, ...who });
          const count = row[figure as 'waits'];
          expect(found.total, about).toBe(count);
          expect(new Set(found.rows.map(({ id }) => id)).size, about).toBe(count);
        }
    }
  // Written out for one person, so that a mistake in both places would show.
  const counts: [Figure, number, (one: Awaited<ReturnType<typeof summary>>) => number][] = [
    ['waits', 6, ({ row }) => row.waits],
    ['inTime', 3, ({ row }) => row.inTime],
    ['late', 2, ({ row }) => row.late],
    ['unanswered', 1, ({ row }) => row.unanswered],
    ['deals', 2, ({ row }) => row.deals],
    ['customers', 3, ({ customers }) => customers],
    ['sent', 7, ({ sent }) => sent],
    ['received', 5, ({ received }) => received],
    ['firstReplies', 3, ({ first }) => first.count],
    ['laterReplies', 2, ({ later }) => later.count],
    ['done', 2, ({ tasks }) => tasks.done],
    ['planned', 0, ({ tasks }) => tasks.planned],
    ['overdue', 1, ({ tasks }) => tasks.overdue],
    ['cancelled', 1, ({ tasks }) => tasks.cancelled],
  ];
  const mine = await summary(ada, shop);
  for (const [figure, wanted, shown] of counts) {
    expect(shown(mine), figure).toBe(wanted);
    const found = await list(ada, shop, figure, { person: ada.id });
    expect(found.total, figure).toBe(wanted);
    expect(found.rows, figure).toHaveLength(wanted);
    expect(
      found.rows.every(({ conversation_id }) => conversation_id),
      figure,
    ).toBe(true);
  }
  const late = await list(ada, shop, 'late', { person: ada.id });
  expect(late.rows.map(({ seconds }) => seconds)).toEqual([1200, 1200]);
  // The list of everyone who needed a person says which of them are still without an answer.
  const all = await list(ada, shop, 'waits', { person: ada.id });
  expect(all.rows.map(({ kind }) => kind).sort()).toEqual([
    ...['inTime', 'inTime', 'inTime'],
    ...['late', 'late', 'unanswered'],
  ]);
  const deals = await list(ada, shop, 'deals', { person: ada.id });
  expect(deals.rows.map(({ amount, refunded }) => amount! - refunded!).sort()).toEqual([3000, 5000]);
  // What is about one person cannot be asked for everyone, and nothing can be asked about somebody else.
  expect(listFilters.safeParse({ day, figure: 'sent' }).success).toBe(false);
  await expect(list(ada, shop, 'sent', { person: ben.id })).rejects.toMatchObject(missing);
});

test('PH-R4, PH-R5 and PH-R11 · the figures of the screens leave as files, for each reader their own', async () => {
  const shop = await fullDay();
  const { ada, cleo, owner } = shop;
  await saveDay(shop.id, day);
  const file = (who: User, kind: ReportKind, filters: Record<string, string>) =>
    buildReport(
      kind,
      filters,
      { actor: who.id, workspace: shop.id, locale: 'en', format: 'page', full: false },
      () => true,
    );
  const table = ({ sheets: [{ columns, rows, totals }] }: Awaited<ReturnType<typeof file>>) =>
    [...rows, ...(totals ?? [])].map((row) =>
      Object.fromEntries(columns.map(({ key }, place) => [key, row[place]])),
    );
  const people = table(await file(owner, 'results', { day }));
  expect(people.find((row) => row.person === 'Ada Rep')).toMatchObject({
    needed_a_person: 6,
    answered_in_time: 3,
    answered_late: 2,
    not_answered: 1,
    share_in_time: { share: [500, 1000] },
    deals: 2,
    worked_seconds: { seconds: 7 * 3600 },
  });
  expect(people.at(-1)).toMatchObject({ person: 'Everyone', needed_a_person: 7, deals: 3 });
  const own = await file(ada, 'summary', { day });
  expect(own.about).toContainEqual(['Team member', 'Ada Rep']);
  expect(table(own).map(({ figure, value }) => [(figure as { code: string }).code, value])).toEqual(
    expect.arrayContaining([
      ['messages_sent', 7],
      ['median_seconds_first_reply', { seconds: 180 }],
      ['followups_done', 2],
    ]),
  );
  await asOwner('update orders set refunded=5000 where workspace_id=$1 and owner_id=$2 and refunded=0', [
    shop.id,
    ada.id,
  ]);
  const changed = table(await file(owner, 'saved', { day }));
  expect(
    changed.find(
      ({ person, figure }) => person === 'Everyone' && (figure as { code: string }).code === 'deals',
    ),
  ).toMatchObject({ when_saved: 3, change: -1, now: 2 });
  for (const [kind, filters] of [
    ['results', { day }],
    ['saved', { day }],
  ] as const)
    expect(JSON.stringify(await file(cleo, kind, filters)), kind).not.toMatch(/Ada|Ben/);
  await expect(file(cleo, 'summary', { day, person: ada.id })).rejects.toMatchObject(missing);
});

test('PH-R4 and PH-R5 · staff see their own, a supervisor the team, managers everyone, and finance and support nobody', async () => {
  const shop = await fullDay();
  const { ada, ben, cleo, owner, lead, finn } = shop;
  await waited(shop, cleo, 2);
  const names = async (who: User) => (await team(who, shop)).rows.map(({ name }) => name);
  expect(await names(ada)).toEqual(['Ada Rep']);
  expect(await names(lead)).toEqual(['Ada Rep', 'Ben Rep', 'Lee Lead']);
  expect(await names(owner)).toEqual(['Ada Rep', 'Ben Rep', 'Cleo Rep', 'Lee Lead', 'Olive Owner', null]);
  await summary(lead, shop, { person: ben.id });
  for (const [who, about] of [
    [ada, ben],
    [ada, owner],
    [lead, cleo],
    [lead, owner],
  ]) {
    await expect(summary(who, shop, { person: about.id }), who.name).rejects.toMatchObject(missing);
    await expect(list(who, shop, 'waits', { person: about.id }), who.name).rejects.toMatchObject(missing);
  }
  for (const read of [team, summary]) await expect(read(finn, shop)).rejects.toMatchObject(denied);
  await expect(list(finn, shop, 'waits')).rejects.toMatchObject(denied);
  // Support helps with the work of a business and does not judge its people.
  const helper = await person('Sue Support');
  await add(shop, 'support_grants', {
    id: crypto.randomUUID(),
    operator_id: helper.id,
    operator_name: helper.name,
    reason: 'A reply does not leave',
    hours: 1,
    decided_by: owner.id,
    approved_at: new Date(),
    expires_at: new Date(Date.now() + 3_600_000),
  });
  for (const read of [team, summary]) await expect(read(helper, shop)).rejects.toMatchObject(denied);
  await expect(team(await person('Stranger'), shop)).rejects.toMatchObject(denied);

  // The chat moves to a colleague. The work stays hers, and what the customer says is no longer hers to read.
  await asOwner('update conversations set assignee=$2 where id=$1', [shop.first, cleo.id]);
  const mine = await list(ada, shop, 'sent', { person: ada.id });
  expect(mine.total).toBe(7);
  const hidden = mine.rows.filter(({ conversation_id }) => !conversation_id);
  expect(hidden).toHaveLength(4);
  expect(hidden.every(({ customer, label }) => customer === null && label === null)).toBe(true);
});

test('PH-R1 · a total is saved for each day after it ends on the clock of the business, once, and nobody can change it', async () => {
  const shop = await crew();
  const { ada, owner } = shop;
  await waited(shop, ada, 2);
  await sold(shop, ada);
  await aim(shop, ada, 2);
  const due = async () =>
    (
      (await asOwner('select local_day::text "day" from report_days_due() where workspace_id=$1', [
        shop.id,
      ])) as {
        rows: { day: string }[];
      }
    ).rows.map((row) => row.day);
  const zone = (name: string) => asOwner('update workspaces set time_zone=$2 where id=$1', [shop.id, name]);
  const yesterday = (name: string) => Temporal.Now.plainDateISO(name).subtract({ days: 1 }).toString();
  // Twenty-five hours lie between these two, so the day that ended last is never the same one.
  for (const name of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC']) {
    await zone(name);
    expect(await due(), name).toEqual([yesterday(name)]);
  }

  expect(await saveDay(shop.id, day)).toBe(true);
  expect(await saveDay(shop.id, day)).toBe(false);
  expect(await saveDay(shop.id, today), 'a day that still runs').toBe(false);
  const [{ totals, config, rows, starts_at, ends_at }] = await shop.query<{
    totals: object;
    config: object;
    rows: object;
    starts_at: Date;
    ends_at: Date;
  }>("select * from report_snapshots where kind='day'");
  expect(totals).toMatchObject({ waits: 1, inTime: 1, share: 1000, deals: 1, target: 2, reached: 500 });
  expect(config).toMatchObject({
    replies: { escalationMinutes: 5 },
    targets: { everyone: null, people: { [ada.id]: 2 } },
  });
  expect(JSON.stringify(rows)).not.toMatch(/Customer|stock|Rep/);
  expect([starts_at, ends_at]).toEqual([new Date(at('00:00:00')), new Date(at('00:00:00', next))]);

  for (const change of [
    "update report_snapshots set totals='{}'",
    'delete from report_snapshots',
    'truncate report_snapshots',
  ])
    await expect(
      scoped('', shop.id, (tx) => tx.query(change)),
      change,
    ).rejects.toThrow(/permission denied/);

  // The worker fills in what it missed, at most a month of it, and then has nothing left to do.
  const work = async () => {
    await runOnce(['days']);
    // Shared PostgreSQL runs may have earlier test workspaces queued ahead of this one (batch size is 16).
    for (let round = 0; round < 40 && (await due()).length; round++) {
      if (!(await runJobs({ 'day.save': handlers['day.save'] }))) break;
    }
  };
  await asOwner("delete from report_snapshots where workspace_id=$1 and kind='day'", [shop.id]);
  const ago = (days: number) => Temporal.Now.plainDateISO('UTC').subtract({ days }).toString();
  await saveDay(shop.id, ago(4));
  // A day that failed while a later one was saved is still missing.
  await saveDay(shop.id, ago(2));
  expect(await due()).toEqual([ago(3), ago(1)]);
  await work();
  expect(await due()).toEqual([]);
  const { rows: kept } = await asOwner(
    "select 1 from report_snapshots where workspace_id=$1 and kind='day'",
    [shop.id],
  );
  expect(kept).toHaveLength(4);
  // A stopped business sends nothing, and its days are counted all the same.
  await asOwner("delete from report_snapshots where workspace_id=$1 and kind='day' and local_day=$2", [
    shop.id,
    ago(3),
  ]);
  await asOwner(
    "insert into workspace_suspensions (workspace_id,reason,suspended_by) values ($1,'Unpaid',$2)",
    [shop.id, owner.id],
  );
  // The round comes once a minute.
  await saveDays(Date.now() + 120_000);
  await work();
  expect(await due()).toEqual([]);
  await asOwner(
    'update workspace_suspensions set restored_at=now(),restored_by=suspended_by where workspace_id=$1',
    [shop.id],
  );
  expect((await readSaved(owner.id, shop.id, savedFilters.parse({}))).day).toBe(ago(1));
  expect(savedFilters.safeParse({ day: '0000-01-01' }).success).toBe(false);
});

test('PH-R3 · every figure of the targets and the commission opens the orders it counts, for whoever sees it', async () => {
  const shop = await crew();
  const { ada, ben, cleo, owner, lead, finn } = shop;
  await sold(shop, ada, { amount: 5000, refunded: 1000 });
  await sold(shop, ada, { amount: 7000 });
  await sold(shop, ada, { amount: 900, refunded: 900 });
  await sold(shop, ben, { amount: 4000, time: at('12:00:00', next) });
  await sold(shop, cleo, { amount: 3000 });
  await sold(shop, null, { amount: 2000 });
  await asOwner(
    'update conversations set team_id=$2 where workspace_id=$1 and (assignee=any($3::text[]) or assignee is null)',
    [shop.id, shop.team, [ada.id]],
  );
  await actTargets(
    owner.id,
    shop.id,
    targetAction.parse({ action: 'set-commission', from: past.from, rate: 1000 }),
  );
  const opens = (who: User, query: Record<string, string>) =>
    targetOrders(who.id, shop.id, targetOrderFilters.parse({ day, ...query }));
  for (const [reader, seen] of [
    [owner, 8],
    [finn, 8],
    [lead, 4],
    [ada, 1],
  ] as const)
    for (const period of ['day', 'week', 'month'] as const) {
      const found = await readTargets(reader.id, shop.id, targetFilters.parse({ period, day }));
      const about = `${reader.name}, ${period}`;
      if (period === 'month') expect(found.rows, about).toHaveLength(seen);
      for (const row of found.rows) {
        const who: Record<string, string> =
          row.kind === 'nobody'
            ? { person: 'none' }
            : row.kind === 'everyone'
              ? {}
              : { [row.kind]: row.id as string };
        const deals = await opens(reader, { period, figure: 'deals', ...who });
        const orders = await opens(reader, { period, figure: 'orders', ...who });
        const refunds = await opens(reader, { period, figure: 'refunds', ...who });
        const sum = (page: typeof orders, part: 'amount' | 'refunded') =>
          page.rows.reduce((total, one) => total + one[part]!, 0);
        expect(deals.total, `${about}, ${row.name ?? row.kind}`).toBe(row.deals);
        expect(sum(orders, 'amount'), about).toBe(row.money.gross);
        expect(sum(orders, 'refunded'), about).toBe(row.money.refunds);
        expect(sum(refunds, 'refunded'), about).toBe(row.money.refunds);
        expect(refunds.rows.every(({ refunded }) => refunded! > 0)).toBe(true);
      }
      for (const { user_id, currency, net } of found.commission?.lines ?? []) {
        const { rows } = await opens(reader, { period, figure: 'commission', person: user_id, currency });
        expect(
          rows.reduce((total, one) => total + one.amount! - one.refunded!, 0),
          about,
        ).toBe(net);
      }
    }
  // The books name the customer and open no chat.
  const [entry] = (await opens(finn, { period: 'month', figure: 'orders', person: cleo.id })).rows;
  expect(entry).toMatchObject({ conversation_id: null, customer: expect.stringMatching(/Customer/) });

  // A closed month keeps the sales that it paid for, whatever is refunded or given away later.
  await actTargets(owner.id, shop.id, targetAction.parse({ action: 'close-commission', month: past.from }));
  await asOwner('update orders set refunded=7000 where workspace_id=$1 and refunded=0 and owner_id=$2', [
    shop.id,
    ada.id,
  ]);
  const closed = { period: 'month', figure: 'commission', person: ada.id, currency: 'GBP' };
  const { rows: paid } = await opens(owner, closed);
  expect(paid.map((one) => one.amount! - one.refunded!).sort((a, b) => a - b)).toEqual([0, 4000, 7000]);

  // Nobody reaches past what the page shows them, and nobody without a place there reaches anything.
  const month = { period: 'month', figure: 'orders' };
  await asOwner(
    "update memberships set permissions='{change_targets}' where workspace_id=$1 and user_id=$2",
    [shop.id, cleo.id],
  );
  expect((await opens(cleo, { ...month, person: ada.id })).total).toBe(3);
  for (const [who, query] of [
    [ada, month],
    [ada, { ...month, person: ben.id }],
    [ada, { ...month, person: 'none' }],
    [ada, { ...month, team: shop.team }],
    [lead, month],
    [lead, { ...month, person: cleo.id }],
    [lead, { ...month, person: 'none' }],
    [cleo, closed],
    [owner, { ...month, person: 'nobody-here' }],
    [owner, { ...month, team: crypto.randomUUID() }],
  ] as const)
    await expect(opens(who, query), `${who.name} ${JSON.stringify(query)}`).rejects.toMatchObject(missing);
  await expect(opens(await person('Stranger'), month)).rejects.toMatchObject(denied);
  for (const wrong of [
    { ...month, person: ada.id, team: shop.team },
    { period: 'month', figure: 'commission', person: ada.id },
    { ...closed, period: 'day' },
    { ...closed, person: 'none' },
  ])
    expect(targetOrderFilters.safeParse({ day, ...wrong }).success, JSON.stringify(wrong)).toBe(false);
});

test('PH-R11 · a saved day shows what later refunds, owners and hours changed, and what it said at first', async () => {
  const shop = await crew();
  const { ada, ben, cleo, owner, lead } = shop;
  await useShifts(shop);
  const worked = await shift(shop, ada, at('09:00:00'), at('17:00:00'));
  const open = await waited(shop, ada, null, '16:58:00');
  await sold(shop, ada);
  const back = await sold(shop, ada);
  const given = await sold(shop, ada, { amount: 7000 });
  const part = await sold(shop, ben, { amount: 4000 });
  await sold(shop, cleo, { amount: 800, refunded: 800, currency: 'EUR' });
  for (const who of [ada, ben]) await aim(shop, who, 4);
  await saveDay(shop.id, day);
  const saved = async (who = owner) =>
    (await readSaved(who.id, shop.id, savedFilters.parse({ day }))).report!;
  expect((await saved()).changes).toEqual({ orders: [], hours: [], answered: 0 });

  await message(shop, open, at('09:02:00', next), ada);
  await asOwner('update orders set refunded=5000 where ref=$1', [back.ref]);
  await asOwner('update orders set refunded=1000 where ref=$1', [part.ref]);
  const mia = await person('Mia Manager');
  await shop.join(mia, 'manager');
  const { id: request } = (await sell(mia, shop.id, {
    action: 'ask-owner',
    ref: given.ref,
    to: cleo.id,
    reason: 'Cleo closed this one',
  })) as { id: string };
  await sell(owner, shop.id, { action: 'decide-owner', request, approve: true });
  const correction = crypto.randomUUID();
  await add(shop, 'attendance_corrections', {
    id: correction,
    shift_id: worked,
    requested_by: ada.id,
    reason: 'Left at four',
    before: '{}',
    after: '{}',
    state: 'approved',
    decided_by: owner.id,
    decided_at: at('10:00:00', next),
    decision_reason: 'Seen',
  });
  await asOwner('update shifts set ended_at=$2 where id=$1', [worked, at('16:00:00')]);
  // A target that is set later does not change what the day was measured by.
  await aim(shop, ada, 9);

  const report = await saved();
  const ofAda = rowOf(report.rows, 'Ada Rep');
  expect(ofAda.original).toMatchObject({
    deals: 3,
    target: 4,
    reached: 750,
    unanswered: 1,
    worked: 7 * 3600,
    money: [{ currency: 'GBP', gross: 17_000, refunds: 0 }],
  });
  expect(ofAda.present).toMatchObject({
    deals: 1,
    target: 4,
    reached: 250,
    unanswered: 0,
    inTime: 1,
    worked: 6 * 3600,
    money: [{ currency: 'GBP', gross: 10_000, refunds: 5000 }],
  });
  expect(rowOf(report.rows, 'Cleo Rep')).toMatchObject({ original: { deals: 0 }, present: { deals: 1 } });
  expect(report.total).toMatchObject({
    original: { deals: 4, target: 8, reached: 500 },
    present: { deals: 3, target: 8, reached: 375, money: [{ gross: 800 }, { gross: 21_000, refunds: 6000 }] },
  });
  expect(report.changes.answered).toBe(1);
  expect(report.changes.hours).toMatchObject([
    {
      person: { name: 'Ada Rep' },
      was: 7 * 3600,
      now: 6 * 3600,
      correction: { by: 'Olive Owner', reason: 'Left at four' },
    },
  ]);
  const byRef = Object.fromEntries(report.changes.orders.map((one) => [one.ref, one]));
  expect(Object.keys(byRef).sort()).toEqual([back.ref, given.ref, part.ref].sort());
  expect(byRef[back.ref]).toMatchObject({ was: { refunded: 0 }, now: { refunded: 5000 } });
  expect(byRef[given.ref]).toMatchObject({ was: { staff: 'Ada Rep' }, now: { staff: 'Cleo Rep' } });

  // The figures of both sides open what they count, also in a saved report.
  for (const row of [...report.rows, report.total])
    for (const side of ['original', 'present'] as const)
      for (const figure of ['waits', 'inTime', 'late', 'unanswered', 'deals'] as const) {
        const found = await savedRecords(
          owner.id,
          shop.id,
          savedListFilters.parse({
            snapshot: report.id,
            side,
            figure,
            ...(row.kind !== 'everyone' && { person: row.id ?? 'none' }),
          }),
        );
        expect(found.total, `${row.name} ${side} ${figure}`).toBe(row[side][figure]);
        expect(found.rows).toHaveLength(found.total);
      }

  // Net receipts have a line for each currency, and each opens its own orders and no others.
  for (const side of ['original', 'present'] as const)
    for (const { currency, gross, refunds } of report.total[side].money) {
      const { rows } = await savedRecords(
        owner.id,
        shop.id,
        savedListFilters.parse({ snapshot: report.id, side, figure: 'orders', currency }),
      );
      const sum = (part: 'amount' | 'refunded') => rows.reduce((total, one) => total + one[part]!, 0);
      expect([sum('amount'), sum('refunded')], `${side} ${currency}`).toEqual([gross, refunds]);
    }

  // Her supervisor hears that the sale left the team, and not who has it.
  const north = await saved(lead);
  expect(north.rows.map(({ name }) => name)).toEqual(['Ada Rep', 'Ben Rep']);
  expect(JSON.stringify(north)).not.toContain('Cleo');
  expect(north.changes.orders.find(({ ref }) => ref === given.ref)!.now).toEqual({
    refunded: 0,
    staff: null,
    outside: true,
  });
  const own = await saved(ben);
  expect(own.rows.map(({ name }) => name)).toEqual(['Ben Rep']);
  expect(own.changes.orders.map(({ ref }) => ref)).toEqual([part.ref]);
});

test('PH-R1 and PH-R11 · a shift is saved with its work when it ends, and shows a refund beside it later', async () => {
  const shop = await crew();
  const { ada, owner } = shop;
  await useShifts(shop);
  const { conversation } = await chat(shop, ada);
  // The shift begins by the clock of the database, which can be a little ahead of the clock of this test.
  const now = async () => {
    const { rows } = (await asOwner('select clock_timestamp() "at"')) as { rows: { at: Date }[] };
    return rows[0].at.toISOString();
  };
  await act(ada, shop.id, { action: 'start-shift' });
  await message(shop, conversation, await now());
  await message(shop, conversation, await now(), ada);
  const { ref } = await sold(shop, ada, { time: await now() });
  await act(ada, shop.id, { action: 'end-shift' });
  await asOwner('update orders set refunded=5000 where ref=$1', [ref]);
  const [{ day: started }] = await shop.query<{ day: string }>(
    'select local_day::text "day" from report_snapshots',
  );
  for (const who of [owner, ada]) {
    const { shifts, report } = await readSaved(who.id, shop.id, savedFilters.parse({ day: started }));
    expect(report).toBeNull();
    expect(shifts).toHaveLength(1);
    expect(shifts[0].total).toMatchObject({
      original: { waits: 1, inTime: 1, deals: 1 },
      present: { waits: 1, inTime: 1, deals: 0 },
    });
    expect(shifts[0].changes.orders).toMatchObject([{ ref, now: { refunded: 5000 } }]);
  }
});
