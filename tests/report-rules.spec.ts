import { expect, test } from '@playwright/test';
import { act, shop, type Shop } from './commerce';
import { asOwner, person, takesTurns, type User } from './people';
import { buildReport, type ReportKind } from '../src/reports/files';
import { reportFilters } from '../src/reports/filters';
import { lossReport } from '../src/reports/losses';
import { overview } from '../src/reports/overview';
import { recordFilters, reportRecords, type Measure } from '../src/reports/records';
import { personSummary, summaryFilters } from '../src/reports/results';

takesTurns(test);

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const day = (days: number) => ago(days).slice(0, 10);
const range = { from: day(60), through: day(0) };
const filters = (query: Record<string, string> = {}) =>
  reportFilters(new URLSearchParams({ ...range, ...query }));
const records = (user: User, business: Shop, measure: Measure, query: Record<string, string> = {}) =>
  reportRecords(user.id, business.id, recordFilters.parse({ ...range, measure, ...query }));
const table = async (owner: User, business: Shop, kind: ReportKind, query: Record<string, string> = {}) =>
  (
    await buildReport(
      kind,
      { ...range, ...query },
      { actor: owner.id, workspace: business.id, locale: 'en', format: 'page', full: false },
      () => true,
    )
  ).sheets.map(({ columns, rows, totals }) => ({
    keys: columns.map(({ key }) => key),
    rows: [...rows, ...(totals ?? [])],
  }));

const add = (business: Shop, name: string, values: Record<string, unknown>) =>
  asOwner(
    `insert into ${name} (workspace_id,${Object.keys(values)}) values ($1,${Object.keys(values).map((_, at) => `$${at + 2}`)})`,
    [business.id, ...Object.values(values)],
  );
const hours = (opens: string, closes: string) => ({
  hours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ day: weekday, opens, closes })),
  holidays: [],
  warningMinutes: 3,
  escalationMinutes: 5,
});

/** A bicycle shop that is open from nine to five every day and has one seller. */
async function start() {
  const [owner, sam] = await Promise.all(['Olive Owner', 'Sam Rep'].map(person));
  const business = await shop(owner, 'Bicycle shop', 'retail');
  await business.join(sam, 'agent');
  await act(owner, business.id, { action: 'escalation-policy', policy: hours('09:00', '17:00') });
  await asOwner('delete from reply_policies where workspace_id=$1', [business.id]);
  // The chat that came with the shop wrote today, and these tests count their own.
  await asOwner('update messages set imported=true where workspace_id=$1', [business.id]);
  await asOwner('update conversations set imported=true where workspace_id=$1', [business.id]);
  return { owner, sam, business };
}
async function chat(business: Shop, holder: User | null, given?: string) {
  const [contact, conversation] = [crypto.randomUUID(), crypto.randomUUID()];
  await add(business, 'contacts', { id: contact, name: 'Customer' });
  await add(business, 'conversations', {
    id: conversation,
    contact_id: contact,
    channel: 'Counter',
    assignee: holder?.id ?? null,
    assigned_at: given ?? null,
    created_at: ago(50),
  });
  return conversation;
}
const wrote = (business: Shop, conversation: string, at: string, extra: Record<string, unknown> = {}) =>
  add(business, 'messages', {
    id: crypto.randomUUID(),
    conversation_id: conversation,
    direction: 'incoming',
    text: 'Is it in stock?',
    created_at: at,
    ...extra,
  });
const replied = (
  business: Shop,
  conversation: string,
  at: string,
  by: User,
  extra: Record<string, unknown> = {},
) =>
  wrote(business, conversation, at, {
    direction: 'outgoing',
    actor: by.id,
    text: 'Yes, we have it',
    state: 'sent',
    request_id: crypto.randomUUID(),
    ...extra,
  });

test('PH-S5 · the overview times a first reply as the team report does, from the message that needed a person', async () => {
  const { owner, sam, business } = await start();
  const on = (time: string, back = 10) => `${day(back)}T${time}Z`;
  // The agent answered the first question by itself, and an hour later the customer asked for a person.
  const first = await chat(business, sam, on('11:10:00'));
  await wrote(business, first, on('10:00:00'), { needs_answer: false });
  await wrote(business, first, on('10:01:00'), {
    direction: 'outgoing',
    text: 'We open at nine',
    state: 'sent',
    automated: true,
    by_ai: true,
  });
  await wrote(business, first, on('11:00:00'), { needs_answer: true });
  await replied(business, first, on('11:20:00'), sam);
  // Written after closing time. The second reply is not a first one.
  const second = await chat(business, sam, ago(40));
  await wrote(business, second, on('16:59:00', 9), { needs_answer: true });
  await replied(business, second, on('09:01:00', 8), sam);
  await wrote(business, second, on('12:00:00', 8), { needs_answer: true });
  await replied(business, second, on('16:00:00', 8), sam);
  // Nobody was needed here, so a word from a colleague ended no wait.
  const third = await chat(business, sam, ago(40));
  await wrote(business, third, on('12:00:00', 7), { needs_answer: false });
  await replied(business, third, on('13:00:00', 7), sam);

  const report = await overview(owner.id, business.id, filters());
  expect(report.enquiries).toBe(3);
  expect(report.firstReply).toEqual({
    replies: 2,
    meanSeconds: 660,
    medianSeconds: 660,
    under5Minutes: 1,
    under15Minutes: 0,
    under60Minutes: 1,
    atLeast60Minutes: 0,
    wholeMedianSeconds: (4800 + 57_720) / 2,
    handover: { replies: 1, medianSeconds: 600 },
  });
  expect(report.staffReplies).toEqual([
    { staffId: sam.id, staffName: 'Sam Rep', replies: 2, meanSeconds: 660, medianSeconds: 660 },
  ]);
  const results = await personSummary(
    owner.id,
    business.id,
    summaryFilters.parse({ period: 'own', ...range, person: sam.id }),
  );
  expect(results.first).toEqual({ count: 2, mean: 660, median: 660 });

  const list = await records(owner, business, 'replies');
  expect(list.rows.map(({ conversation_id, seconds, staff }) => [conversation_id, seconds, staff])).toEqual([
    [second, 120, 'Sam Rep'],
    [first, 1200, 'Sam Rep'],
  ]);
  expect((await records(owner, business, 'replies', { waited: 'under60' })).rows).toMatchObject([
    { conversation_id: first },
  ]);
  expect((await records(owner, business, 'handovers')).rows).toMatchObject([{ conversation_id: first }]);
  expect((await records(owner, business, 'replies', { staff: owner.id })).total).toBe(0);
  const enquiries = await records(owner, business, 'enquiries');
  expect(new Map(enquiries.rows.map((row) => [row.conversation_id, row.seconds]))).toEqual(
    new Map([
      [first, 1200],
      [second, 120],
      [third, null],
    ]),
  );
  expect((await overview(owner.id, business.id, filters({ channel: 'Elsewhere' }))).firstReply.replies).toBe(
    0,
  );
  const [figures] = await table(owner, business, 'overview');
  const line = (key: string) => figures.rows.find(([figure]) => (figure as { code: string }).code === key);
  expect(line('median_first_reply_seconds')).toContainEqual({ seconds: 660 });
  expect(line('median_seconds_since_first_message')).toContainEqual({ seconds: 31_260 });
});

test('PH-S6 · new opening hours leave the reply times of an earlier period as they were', async () => {
  const { owner, sam, business } = await start();
  const conversation = await chat(business, sam);
  await wrote(business, conversation, `${day(10)}T16:00:00Z`, { needs_answer: true });
  await replied(business, conversation, `${day(9)}T10:00:00Z`, sam);
  const read = async () => (await overview(owner.id, business.id, filters())).firstReply;
  const before = await read();
  expect(before).toMatchObject({ medianSeconds: 7200, atLeast60Minutes: 1 });
  await act(owner, business.id, { action: 'escalation-policy', policy: hours('00:00', '00:00') });
  expect(await read()).toEqual(before);
});

/** A paid deal that began and was paid on these days. */
async function sold(business: Shop, by: User, began: number, paid: number | null) {
  const conversation = await chat(business, by);
  const [deal, quote] = [crypto.randomUUID(), crypto.randomUUID()];
  const ref = crypto.randomUUID().replaceAll('-', '');
  await add(business, 'opportunities', {
    id: deal,
    conversation_id: conversation,
    name: 'Bicycle',
    stage: paid === null ? 'Interested' : 'Paid',
    sales_owner: by.id,
    created_at: ago(began),
    qualified_at: ago(began),
  });
  if (paid === null) return deal;
  await add(business, 'quotes', {
    id: quote,
    opportunity_id: deal,
    name: 'Bicycle',
    amount: 5000,
    currency: 'GBP',
    created_at: ago(began),
  });
  await add(business, 'orders', {
    ref,
    quote_id: quote,
    status: 'paid',
    sent_at: ago(began),
    settled_at: ago(paid),
    owner_id: by.id,
  });
  return deal;
}

test('PH-R7 · a qualified deal counts as converted once it is paid by the end of the report, however long that took', async () => {
  const { owner, sam, business } = await start();
  const slow = await sold(business, sam, 55, 2);
  const quick = await sold(business, sam, 50, 45);
  await sold(business, sam, 40, null);
  await sold(business, sam, 3, null);

  const today = await overview(owner.id, business.id, filters());
  expect(today.conversion).toEqual({
    opportunities: 4,
    qualified: 4,
    converted: 2,
    provisional: 1,
    excluded: 0,
  });
  const lists = async (query: Record<string, string>) =>
    (await records(owner, business, 'converted', query)).rows.map(({ deal_id }) => deal_id).sort();
  expect(await lists({})).toEqual([slow, quick].sort());
  // A report that ended before the payment does not know of it, whenever somebody reads it.
  const earlier = { from: day(60), through: day(38) };
  const then = await overview(owner.id, business.id, filters(earlier));
  expect(then.conversion).toMatchObject({ qualified: 3, converted: 1, provisional: 3 });
  expect(await lists(earlier)).toEqual([quick]);
  const [{ keys, rows }] = await table(owner, business, 'staff');
  expect(keys).toContain('paid');
  expect(rows[0][keys.indexOf('paid')]).toBe(2);
});

async function lose(business: Shop, opportunity: string, reason = 'price') {
  await act(business.owner, business.id, { action: 'stage', opportunity, stage: 'Lost', reason });
}

test('PH-B05c · a lost deal stays with the person who had it, also when the chat goes to somebody else', async () => {
  const { owner, sam, business } = await start();
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: sam.id,
    note: 'Better placed to help',
  });
  const deal = await business.deal('City bike', owner);
  // Nobody was given this deal, so it belonged to whoever had the chat.
  await asOwner('update opportunities set sales_owner=null where id=$1', [deal]);
  await lose(business, deal);
  const people = async () =>
    (await lossReport(owner.id, business.id, filters())).rows.map(({ staff, lost }) => [staff, lost]);
  expect(await people()).toEqual([['Sam Rep', 1]]);
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: owner.id,
    note: 'Sam is away',
  });
  expect(await people()).toEqual([['Sam Rep', 1]]);
  expect((await records(owner, business, 'lost', { staff: sam.id })).total).toBe(1);
  expect((await records(owner, business, 'lost', { staff: owner.id })).total).toBe(0);
});

test('PH-B05c · a lost deal is counted for its own source, a corrected one included', async () => {
  const { owner, business } = await start();
  const { conversation } = business;
  const visit = async (source: string, campaign: string, days: number) => {
    const id = crypto.randomUUID();
    await add(business, 'touches', {
      id,
      conversation_id: conversation,
      source,
      medium: 'cpc',
      campaign,
      evidence: 'link',
      occurred_at: ago(days),
    });
    return id;
  };
  await visit('facebook', 'Spring', 20);
  const first = await business.deal('First bike');
  await visit('google', 'Summer', 5);
  const second = await business.deal('Second bike');
  const unknown = await business.deal('Third bike');
  await asOwner('update opportunities set source_touch_id=null where id=$1', [unknown]);
  const told = await business.deal('Fourth bike');
  await act(owner, business.id, {
    action: 'heard-from',
    conversation,
    source: 'tiktok',
    campaign: 'Clips',
    opportunity: told,
  });
  for (const deal of [first, second, unknown, told]) await lose(business, deal);
  const { rows } = await records(owner, business, 'lost');
  expect(new Map(rows.map(({ deal_id, lost }) => [deal_id, lost!.campaign]))).toEqual(
    new Map([
      [first, 'Spring'],
      [second, 'Summer'],
      // Without a visit of its own it came with the first one of the chat.
      [unknown, 'Spring'],
      [told, 'Clips'],
    ]),
  );
  const report = (await lossReport(owner.id, business.id, filters())).rows;
  expect(new Map(report.map(({ campaign, journey, lost }) => [campaign, [journey, lost]]))).toEqual(
    new Map([
      ['Spring', ['facebook', 2]],
      ['Summer', ['google', 1]],
      ['Clips', ['told', 1]],
    ]),
  );
  expect((await records(owner, business, 'lost', { source: 'google' })).rows).toMatchObject([
    { deal_id: second },
  ]);
  expect((await lossReport(owner.id, business.id, filters({ source: 'facebook' }))).rows).toMatchObject([
    { lost: 2 },
  ]);
});

test('PH-B05c · a lost deal with several items stands under each of them and counts once', async () => {
  const { owner, business } = await start();
  const item = async (sku: string) => {
    await act(owner, business.id, { action: 'product', sku, name: `${sku} bike`, amount: 3000 });
    return (await business.query<{ id: string }>('select id from products where sku=$1', [sku]))[0].id;
  };
  const [city, tour, race] = [await item('CITY'), await item('TOUR'), await item('RACE')];
  const both = await business.deal('Two bikes');
  // Only the last offer says what the deal was about in the end.
  await business.offer(both, { product: race });
  await business.offer(both, {
    items: [
      { product: tour, quantity: 1 },
      { product: city, quantity: 2 },
    ],
  });
  const one = await business.deal('One bike');
  await business.offer(one, { product: city });
  await lose(business, both);
  await lose(business, one);

  const { rows } = await lossReport(owner.id, business.id, filters());
  expect(rows.reduce((sum, { lost }) => sum + lost, 0)).toBe(2);
  expect(rows.find(({ also }) => also.length)).toMatchObject({
    item: tour,
    product: 'TOUR bike',
    also: [{ item: city, product: 'CITY bike' }],
    lost: 1,
  });
  const open = async (wanted: string) => {
    const found = await records(owner, business, 'lost', { item: wanted });
    return { deals: found.rows.map(({ deal_id }) => deal_id).sort(), name: found.about.item };
  };
  expect(await open(city)).toEqual({ deals: [both, one].sort(), name: 'CITY bike' });
  expect(await open(tour)).toEqual({ deals: [both], name: 'TOUR bike' });
  expect((await open(race)).deals).toEqual([]);
  expect((await open('none')).deals).toEqual([]);
  // Asked for one product, the report holds the deals that stand under it, and no others.
  const only = async (product: string) =>
    (await lossReport(owner.id, business.id, filters({ product }))).rows.reduce(
      (sum, { lost }) => sum + lost,
      0,
    );
  expect([await only(city), await only(tour), await only(race)]).toEqual([2, 1, 0]);
  const all = await records(owner, business, 'lost');
  expect(all.total).toBe(2);
  expect(all.rows.find(({ deal_id }) => deal_id === both)!.lost).toMatchObject({
    item: 'TOUR bike',
    also: ['CITY bike'],
  });

  const sheets = await table(owner, business, 'losses');
  const split = sheets.find(({ keys }) => keys[0] === 'item')!;
  expect(split.rows.map(([name, lost]) => [name, lost])).toEqual([
    ['CITY bike', 2],
    ['TOUR bike', 1],
    ['Total', 2],
  ]);
  const list = sheets.at(-1)!;
  expect(list.rows.map((row) => row[list.keys.indexOf('item')]).sort()).toEqual([
    'CITY bike',
    'TOUR bike / CITY bike',
  ]);
});
