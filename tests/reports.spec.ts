import { expect, test } from '@playwright/test';
import { act, shop, type Shop } from './commerce';
import { asOwner, person, takesTurns, type User } from './people';
import { openSeconds } from '../src/calendar.mjs';
import { actExports, buildExport, expireExport, exportAction, openExport, readExports } from '../src/exports';
import { runJobs } from '../src/jobs';
import { campaignNames, campaignReport } from '../src/reports/campaigns';
import { reportFilters } from '../src/reports/filters';
import { lossReport } from '../src/reports/losses';
import { overview } from '../src/reports/overview';
import { measureNames, recordFilters, reportRecords, type Measure } from '../src/reports/records';
import {
  actRates,
  actSpend,
  rateAction,
  readRates,
  spendAction,
  type SpendPreview,
} from '../src/reports/spend';

takesTurns(test);

const days = (count: number) => new Date(Date.now() - count * 86_400_000);
const date = (count: number) => days(count).toISOString().slice(0, 10);
const range = { from: date(60), through: date(0) };
const filters = (query: Record<string, string> = {}) =>
  reportFilters(new URLSearchParams({ ...range, ...query }));
const records = (user: User, workspace: string, measure: Measure, query: Record<string, string> = {}) =>
  reportRecords(user.id, workspace, recordFilters.parse({ ...range, measure, ...query }));
const spend = (user: User, workspace: string, data: object) =>
  actSpend(
    user.id,
    workspace,
    // These files speak for every day that the reports below cover.
    spendAction.parse('csv' in data ? { covers: range, ...data } : data),
  );
const rates = (user: User, workspace: string, data: object) =>
  actRates(user.id, workspace, rateAction.parse(data));

async function item(business: Shop, sku: string, amount: number) {
  await act(business.owner, business.id, { action: 'product', sku, name: sku, amount });
  const [row] = await business.query<{ id: string }>('select id from products where sku=$1', [sku]);
  return row.id;
}

/** Another customer with a first message, `ago` days back. */
async function customer(business: Shop, name: string, ago: number, channel = 'Demo inbox') {
  const [contact, conversation] = [crypto.randomUUID(), crypto.randomUUID()];
  await asOwner('insert into contacts (workspace_id,id,name,created_at) values ($1,$2,$3,$4)', [
    business.id,
    contact,
    name,
    days(ago),
  ]);
  await asOwner(
    'insert into conversations (workspace_id,id,contact_id,channel,created_at) values ($1,$2,$3,$4,$5)',
    [business.id, conversation, contact, channel, days(ago)],
  );
  await asOwner(
    `insert into messages (workspace_id,id,conversation_id,direction,text,created_at) values ($1,gen_random_uuid(),$2,'incoming','Hello',$3)`,
    [business.id, conversation, days(ago)],
  );
  return { contact, conversation };
}

/** A paid deal as the payment events would leave it, on the day the test needs. */
async function sold(
  business: Shop,
  conversation: string,
  product: string,
  { ago, by = business.owner, refund = 0 }: { ago: number; by?: User; refund?: number },
) {
  const { id: deal } = await act(by, business.id, {
    action: 'opportunity',
    conversation,
    name: `Deal ${ago} ${crypto.randomUUID().slice(0, 4)}`,
  });
  const quote = await act(by, business.id, { action: 'quote', opportunity: deal, product });
  await asOwner("update orders set sent_at=now()-interval '1 minute' where ref=$1", [quote.ref]);
  const paid = { ref: quote.ref, orderId: `order-${quote.ref}`, currency: 'GBP' };
  expect(await business.event({ event: 'payment', amount: quote.offer.amount, ...paid })).toBe('applied');
  if (refund)
    expect(
      await business.event({ event: 'refund', refundId: `back-${quote.ref}`, amount: refund, ...paid }),
    ).toBe('applied');
  // Credit belongs to whoever sent the first valid offer.
  await asOwner('update opportunities set created_at=$2,sales_owner=$3 where id=$1', [
    deal,
    days(ago),
    by.id,
  ]);
  await asOwner('update orders set settled_at=$2 where ref=$1', [quote.ref, days(ago - 1)]);
  return { deal, ref: quote.ref as string };
}

const visit = (business: Shop, conversation: string, ago: number, touch: Record<string, string>) =>
  asOwner(
    `insert into touches (workspace_id,conversation_id,source,medium,campaign,campaign_ref,evidence,occurred_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      business.id,
      conversation,
      touch.source,
      touch.medium ?? null,
      touch.campaign ?? null,
      touch.id ?? null,
      touch.evidence ?? 'link',
      days(ago),
    ],
  );

test('5.01 · opening hours skip closed days, holidays and nights, across a clock change', () => {
  const hours = [1, 2, 3, 4, 5].map((day) => ({ day, opens: '09:00', closes: '17:00' }));
  const at = (text: string) => Temporal.ZonedDateTime.from(`${text}[Europe/London]`).epochMilliseconds;
  const spans: [number, number][] = [
    [at('2026-03-27T16:30'), at('2026-03-30T09:15')],
    [at('2026-03-28T10:00'), at('2026-03-28T12:00')],
    [at('2026-03-30T10:00'), at('2026-04-01T10:00')],
    [at('2026-03-30T10:00'), at('2026-03-30T10:20')],
  ];
  expect(openSeconds(spans, 'Europe/London', hours, ['2026-03-31'])).toEqual([2700, 0, 28_800, 1200]);
  const late = [{ day: 6, opens: '20:00', closes: '00:00' }];
  expect(openSeconds([[at('2026-03-28T23:30'), at('2026-03-29T10:00')]], 'Europe/London', late, [])).toEqual([
    1800,
  ]);
  expect(openSeconds([], 'UTC', hours, [])).toEqual([]);
});

test('5.02, 5.03, 5.05 · the reference figures: 20%, £180 net and 3.0 times the spend', async () => {
  const owner = await person('Reference owner');
  const business = await shop(owner, 'Reference');
  const hundred = await item(business, 'HUNDRED', 10000);
  for (let index = 0; index < 8; index += 1) {
    const id = await business.deal(`Open ${index}`);
    await act(owner, business.id, { action: 'stage', opportunity: id, stage: 'Interested' });
    await asOwner('update opportunities set created_at=$2 where id=$1', [id, days(40)]);
  }
  await sold(business, business.conversation, hundred, { ago: 40 });
  await sold(business, business.conversation, hundred, { ago: 40, refund: 2000 });
  const report = await overview(owner.id, business.id, filters());
  expect(report.conversion).toEqual({
    opportunities: 10,
    qualified: 10,
    converted: 2,
    provisional: 0,
    excluded: 0,
  });
  expect(report.combined).toEqual({
    currency: 'GBP',
    grossMinor: 20000,
    refundsMinor: 2000,
    netMinor: 18000,
    missing: [],
  });
  expect(report.staff).toMatchObject([
    // Whoever holds the chat answers for the eight deals that no offer has credited to anyone.
    {
      staffId: owner.id,
      opportunities: 10,
      qualified: 10,
      converted: 2,
      orders: 2,
      refundedOrders: 1,
      repeatOrders: 1,
    },
  ]);

  // £120 of £180 came from an advert that cost £40. The other £60 stays out of the ratio.
  const second = await shop(owner, 'Reference spend');
  const advert = await customer(second, 'From an advert', 20);
  const friend = await customer(second, 'From a friend', 20);
  await visit(second, advert.conversation, 20, {
    source: 'facebook',
    medium: 'cpc',
    campaign: 'Spring',
    id: 'C-1',
  });
  await visit(second, friend.conversation, 20, { source: 'friend', evidence: 'told' });
  await sold(second, advert.conversation, await item(second, 'ONE-TWENTY', 12000), { ago: 10 });
  await sold(second, friend.conversation, await item(second, 'EIGHTY', 8000), { ago: 10, refund: 2000 });
  const csv = `source,campaign,id,date,amount\nFacebook,Spring,C-1,${date(12)},25.00\nfb,Spring,C-1,${date(11)},15\n`;
  const preview = (await spend(owner, second.id, { action: 'preview', csv })) as SpendPreview;
  expect(preview).toMatchObject({
    status: 'ready',
    counts: { add: 2, update: 0, unchanged: 0 },
    totals: [{ currency: 'GBP', amount: 4000 }],
  });
  const commit = { action: 'commit', csv, revision: preview.revision };
  expect(await spend(owner, second.id, commit)).toEqual({ status: 'committed', changed: 2 });
  expect(await spend(owner, second.id, commit)).toEqual({ status: 'committed', changed: 0 });
  const adverts = await campaignReport(owner.id, second.id, filters());
  expect(adverts).toMatchObject({ ratio: 3, spendMinor: 4000, creditedMinor: 12000, outsideMinor: 6000 });
  expect(adverts.campaigns).toMatchObject([
    { family: 'meta', name: 'Spring', proof: 'confirmed', ratio: 3, gap: null, orders: 1, enquiries: 1 },
  ]);
  expect(
    Object.fromEntries(adverts.journeys.map(({ journey, receipts }) => [journey, receipts.netMinor])),
  ).toEqual({
    facebook: 12000,
    told: 6000,
    unknown: 0,
  });

  // An advert is paid for once for everybody, so a part of the sales over the whole cost would be no return.
  const [{ id: spring }] = await second.query<{ id: string }>('select id from campaigns');
  expect(await campaignReport(owner.id, second.id, filters({ campaign: spring }))).toMatchObject({
    ratio: 3,
  });
  const [{ id: product }] = await second.query<{ id: string }>(
    "select id from products where sku='ONE-TWENTY'",
  );
  const parts: Record<string, string>[] = [
    { staff: owner.id },
    { staff: 'none' },
    { team: 'none' },
    { channel: 'Demo inbox' },
    { product },
    { source: 'facebook' },
  ];
  for (const part of parts)
    expect(await campaignReport(owner.id, second.id, filters(part)), JSON.stringify(part)).toMatchObject({
      ...{ companySpend: true, spendCompares: false, ratio: null, spendMinor: 0 },
      campaigns: [{ ratio: null, gap: null, spend: [] }],
    });
});

test('PH-R2 · whoever left and a team that was archived stay in the filters, because their work is still in the figures', async () => {
  const [owner, leaver, stays] = await Promise.all(
    ['Filter owner', 'Filter leaver', 'Filter agent'].map(person),
  );
  const business = await shop(owner, 'Filters');
  await business.join(leaver, 'agent');
  await business.join(stays, 'agent');
  const { id: team } = await act(owner, business.id, {
    action: 'team',
    name: 'Old team',
    members: [leaver.id],
  });
  await act(owner, business.id, { action: 'archive-team', team });
  await act(owner, business.id, { action: 'revoke', member: leaver.id });
  const names = await campaignNames(owner.id, business.id);
  expect(names.people).toEqual([
    { id: stays.id, name: 'Filter agent', left: false },
    { id: owner.id, name: 'Filter owner', left: false },
    { id: leaver.id, name: 'Filter leaver', left: true },
  ]);
  expect(names.teams).toEqual([{ id: team, name: 'Old team', archived: true }]);
});

test('5.04, 5.05 · a ratio needs a paid visit within 30 days, a known cost and a rate', async () => {
  const [owner, agent] = await Promise.all(['Campaign owner', 'Campaign agent'].map(person));
  const business = await shop(owner, 'Campaigns');
  await business.join(agent, 'agent');
  const product = await item(business, 'FIFTY', 5000);
  const sources = {
    early: { source: 'instagram', medium: 'paid_social', campaign: 'Old' },
    named: { source: 'tiktok', medium: 'cpc', campaign: 'autumn' },
    free: { source: 'google', medium: 'organic' },
    typed: { source: 'direct' },
    strange: { source: 'newsletter', medium: 'email', campaign: 'May' },
    dollars: { source: 'google', medium: 'cpc', campaign: 'Dollars', id: 'G-1' },
    nothing: { source: 'google', medium: 'cpc', campaign: 'Nothing' },
  };
  for (const [name, touch] of Object.entries(sources)) {
    const { conversation } = await customer(business, name, 50);
    await visit(business, conversation, name === 'early' ? 48 : 12, touch);
    await sold(business, conversation, product, { ago: 11 });
  }
  const csv = [
    'Platform,Name,Day,Cost,Money,Ref',
    `TikTok,Autumn,${date(12)},10,GBP,T-1`,
    `Google Ads,Dollars,${date(12)},10,USD,G-1`,
    `google,Nothing,${date(12)},0,GBP,`,
  ].join('\n');
  expect(await spend(owner, business.id, { action: 'preview', csv })).toMatchObject({
    status: 'invalid',
    issues: [{ code: 'mapping' }],
    columns: ['Platform', 'Name', 'Day', 'Cost', 'Money', 'Ref'],
  });
  const mapping = {
    source: 'Platform',
    campaign: 'Name',
    date: 'Day',
    amount: 'Cost',
    currency: 'Money',
    id: 'Ref',
  };
  const { revision } = (await spend(owner, business.id, { action: 'preview', csv, mapping })) as SpendPreview;
  await spend(owner, business.id, { action: 'commit', csv, mapping, revision });

  const read = async () => {
    const report = await campaignReport(owner.id, business.id, filters());
    return { report, of: (name: string) => report.campaigns.find((row) => row.name.toLowerCase() === name)! };
  };
  let { report, of } = await read();
  expect(report.journeys.map(({ journey }) => journey).sort()).toEqual([
    'campaign',
    'direct',
    'google',
    'instagram',
    'organic',
    'tiktok',
    'unknown',
  ]);
  // A visit 38 days before the sale still says where the person came from, and claims no credit.
  expect(of('old')).toBeUndefined();
  expect(of('autumn')).toMatchObject({ proof: 'inferred', ratio: 5, spendMinor: 1000 });
  expect(of('dollars')).toMatchObject({ proof: 'confirmed', ratio: null, gap: 'noRate', orders: 1 });
  expect(of('nothing')).toMatchObject({ ratio: null, gap: 'zeroSpend' });
  expect(report).toMatchObject({ ratio: 5, creditedMinor: 5000 });
  // Each figure of a campaign opens as many rows as it says.
  for (const measure of ['enquiries', 'qualified', 'converted'] as const) {
    const { total } = await records(owner, business.id, measure, { campaign: of('autumn').id! });
    expect([measure, of('autumn')[measure], total]).toEqual([measure, 1, 1]);
  }
  // PH-R3: also one that nobody claimed, which has a name and no id.
  for (const row of report.campaigns) {
    const found = await records(
      owner,
      business.id,
      'advertised',
      row.id ? { campaign: row.id } : { came: `name:${row.family}:${row.name}` },
    );
    expect([row.name, found.total]).toEqual([row.name, row.orders]);
  }
  for (const row of report.journeys)
    expect((await records(owner, business.id, 'orders', { source: row.journey })).total, row.journey).toBe(
      row.orders,
    );

  await expect(
    rates(agent, business.id, { action: 'set', currency: 'USD', day: date(20), rate: '0.5' }),
  ).rejects.toMatchObject({ status: 403 });
  await rates(owner, business.id, { action: 'set', currency: 'USD', day: date(20), rate: '0.5' });
  expect(await readRates(owner.id, business.id)).toMatchObject({
    home: 'GBP',
    used: ['USD'],
    rates: [{ currency: 'USD', rate: '0.5', by: 'Campaign owner' }],
  });
  ({ of } = await read());
  expect(of('dollars')).toMatchObject({ ratio: 10, spendMinor: 500, gap: null });
  await rates(owner, business.id, { action: 'remove', currency: 'USD', day: date(20) });
  ({ of } = await read());
  expect(of('dollars').gap).toBe('noRate');

  // A person can say that a name belongs to a campaign, and can take it back.
  const campaign = of('autumn').id!;
  await spend(owner, business.id, { action: 'link', campaign, key: 'Autumn' });
  ({ of } = await read());
  expect(of('autumn').proof).toBe('confirmed');
  await spend(owner, business.id, { action: 'unlink', campaign, key: 'autumn' });
  await expect(spend(agent, business.id, { action: 'preview', csv })).rejects.toMatchObject({ status: 403 });

  // Each wrong row is named, and nothing is kept until all of them are right.
  const wrong = (await spend(owner, business.id, {
    action: 'preview',
    csv: `source,campaign,date,amount,currency\n=cmd,A,${date(1)},1,GBP\ntiktok,A,31/12/2026,1,GBP\ntiktok,A,${date(1)},-4,GBP\ntiktok,A,${date(1)},4,ZZZ\ntiktok,B,${date(1)},4,GBP\ntiktok,b,${date(1)},5,GBP\n`,
  })) as SpendPreview;
  expect(wrong.issues).toEqual([
    { record: 2, field: 'source', code: 'formula' },
    { record: 3, field: 'date', code: 'value' },
    { record: 4, field: 'amount', code: 'value' },
    { record: 5, field: 'currency', code: 'value' },
    { record: 7, field: 'campaign', code: 'duplicate' },
  ]);
  expect(wrong.revision).toBeUndefined();
  await expect(
    spend(owner, business.id, {
      action: 'commit',
      csv: csv.replace(',10,GBP', ',11,GBP'),
      mapping,
      revision,
    }),
  ).rejects.toMatchObject({ code: 'spendChanged' });
});

test('5.01, 5.02, 5.03 · every number opens the rows it was counted from, and people add up to the whole', async () => {
  const [owner, first, second] = await Promise.all(
    ['Books owner', 'Books first', 'Books second'].map(person),
  );
  const business = await shop(owner, 'Books');
  await business.join(first, 'agent');
  await business.join(second, 'agent');
  const { id: team } = await act(owner, business.id, {
    action: 'team',
    name: 'Evening',
    members: [second.id],
  });
  const product = await item(business, 'TEN', 1000);
  // Waits count opening hours, so a shop that never closes gives the same figures on every day of the week.
  await act(owner, business.id, {
    action: 'escalation-policy',
    policy: {
      hours: [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, opens: '00:00', closes: '00:00' })),
      holidays: [],
      warningMinutes: 5,
      escalationMinutes: 10,
    },
  });
  await asOwner('delete from reply_policies where workspace_id=$1', [business.id]);

  const give = (conversation: string, member: User) =>
    act(owner, business.id, {
      action: 'assign',
      conversation,
      member: member.id,
      note: 'Better placed to help',
    });
  const mine = await customer(business, 'First buyer', 9);
  const theirs = await customer(business, 'Second buyer', 9);
  const imported = await customer(business, 'From the old system', 9);
  await asOwner('update conversations set imported=true where id=$1', [imported.conversation]);
  await asOwner('update messages set imported=true where conversation_id=$1', [imported.conversation]);
  await give(mine.conversation, first);
  await give(theirs.conversation, second);
  await asOwner('update conversations set team_id=$2 where id=$1', [theirs.conversation, team]);
  const say = (conversation: string, by: User | null, ago: number, extra: Record<string, unknown> = {}) => {
    const fields = {
      workspace_id: business.id,
      id: crypto.randomUUID(),
      conversation_id: conversation,
      direction: 'outgoing',
      text: 'Answer',
      actor: by?.id ?? null,
      request_id: crypto.randomUUID(),
      created_at: days(ago),
      ...extra,
    };
    return asOwner(
      `insert into messages (${Object.keys(fields)}) values (${Object.keys(fields).map((_, at) => `$${at + 1}`)})`,
      Object.values(fields),
    );
  };
  // None of these answered the customer.
  await say(mine.conversation, null, 8.9, { automated: true, request_id: null });
  await say(mine.conversation, first, 8.8, { direction: 'note' });
  await say(mine.conversation, first, 8.7, { state: 'failed' });
  await say(mine.conversation, first, 8.5);
  // Somebody answered from the shop's phone, and nobody can say who.
  await say(theirs.conversation, null, 8, { request_id: null, sent_from: 'phone' });

  await sold(business, mine.conversation, product, { ago: 7, by: first });
  const moved = await sold(business, mine.conversation, product, { ago: 6, by: first, refund: 400 });
  await sold(business, theirs.conversation, product, { ago: 6, by: second });
  await business.deal('Nobody sells this yet');
  // The chat changes hands after the sale. The credit does not.
  await give(mine.conversation, second);

  const report = await overview(owner.id, business.id, filters({ compare: 'previous' }));
  expect(report.enquiries).toBe(3);
  expect(report.firstReply).toMatchObject({ replies: 2, atLeast60Minutes: 2 });
  expect(report.firstReply.medianSeconds).toBeCloseTo(0.75 * 86_400, -2);
  expect(report.firstReply.wholeMedianSeconds).toBeCloseTo(0.75 * 86_400, -2);
  expect(report.staffReplies.map(({ staffName, replies }) => [staffName, replies])).toEqual([
    ['Books first', 1],
    [null, 1],
  ]);
  expect(report.previous).toMatchObject({ enquiries: 0, orders: 0, through: date(61) });
  const row = (user: User) => report.staff.find(({ staffId }) => staffId === user.id)!;
  expect(row(first)).toMatchObject({
    orders: 2,
    refundedOrders: 1,
    repeatOrders: 1,
    receipts: { netMinor: 1600 },
  });
  expect(row(second)).toMatchObject({ orders: 1, receipts: { netMinor: 1000 } });
  const total = (pick: (one: (typeof report.staff)[number]) => number) =>
    report.staff.reduce((sum, one) => sum + pick(one), 0);
  expect(total(({ receipts }) => receipts.netMinor)).toBe(report.combined.netMinor);
  expect(total(({ orders }) => orders)).toBe(report.kinds.initial);
  expect(total(({ opportunities }) => opportunities)).toBe(report.conversion.opportunities);
  expect(total(({ converted }) => converted)).toBe(report.conversion.converted);
  expect(total(({ unanswered }) => unanswered)).toBe(report.pending.unanswered);

  const behind: Partial<Record<Measure, number>> = {
    enquiries: report.enquiries,
    replies: report.firstReply.replies,
    handovers: report.firstReply.handover.replies,
    waiting: report.pending.unanswered,
    overdue: report.pending.overdueTasks,
    opportunities: report.conversion.opportunities,
    converted: report.conversion.converted,
    provisional: report.conversion.provisional,
    qualified: report.conversion.qualified,
    excluded: report.conversion.excluded,
    orders: report.kinds.initial,
    renewals: report.kinds.renewal,
    repeats: report.kinds.repeat,
    refunds: 1,
    sent: report.quality.sent,
  };
  for (const measure of measureNames) {
    const page = await records(owner, business.id, measure);
    expect(page.rows.length, measure).toBe(page.total);
    if (measure in behind) expect(page.total, measure).toBe(behind[measure]);
  }
  // PH-R3: each bar of the first replies opens the replies it counts, and each sum its orders.
  for (const [waited, count] of [
    ['under5', report.firstReply.under5Minutes],
    ['under15', report.firstReply.under15Minutes],
    ['under60', report.firstReply.under60Minutes],
    ['over60', report.firstReply.atLeast60Minutes],
  ] as const)
    expect((await records(owner, business.id, 'replies', { waited })).total, waited).toBe(count);
  for (const { currency, grossMinor, refundsMinor } of report.receipts) {
    const sum = async (measure: Measure, part: 'amount' | 'refunded') =>
      (await records(owner, business.id, measure, { currency })).rows.reduce(
        (total, row) => total + row[part]!,
        0,
      );
    expect(await sum('orders', 'amount'), currency).toBe(Number(grossMinor));
    expect(await sum('refunds', 'refunded'), currency).toBe(Number(refundsMinor));
  }
  for (const row of report.staff) {
    const { total } = await records(owner, business.id, 'orders', { staff: row.staffId ?? 'none' });
    expect(total, row.staffName ?? 'nobody').toBe(row.orders);
  }
  expect((await records(owner, business.id, 'refunds')).rows).toMatchObject([
    { id: moved.ref, staff: 'Books first', amount: 1000, refunded: 400, customer: 'First buyer' },
  ]);

  const evening = await overview(owner.id, business.id, filters({ team }));
  expect(evening).toMatchObject({ enquiries: 1, combined: { netMinor: 1000 } });
  const credited = await overview(owner.id, business.id, filters({ staff: first.id }));
  expect(credited).toMatchObject({ conversion: { opportunities: 2 }, combined: { netMinor: 1600 } });
  const uncredited = await overview(owner.id, business.id, filters({ staff: 'none' }));
  expect(uncredited.firstReply.replies).toBe(1);
  const items = await overview(owner.id, business.id, filters({ product }));
  expect(items.conversion).toMatchObject({ opportunities: 3, converted: 3 });
  for (const read of [
    () => overview(first.id, business.id, filters()),
    () => records(first, business.id, 'orders'),
    () => campaignReport(first.id, business.id, filters()),
    () => lossReport(first.id, business.id, filters()),
  ])
    await expect(read()).rejects.toMatchObject({ status: 403 });
});

test('5.06 · lost deals compare by reason, item and source, and a recovered sale keeps its first deal', async () => {
  const owner = await person('Loss owner');
  const business = await shop(owner, 'Losses');
  const product = await item(business, 'COURSE', 3000);
  await visit(business, business.conversation, 5, { source: 'instagram', medium: 'cpc' });
  const [cheap, slow] = [await business.deal('Too dear'), await business.deal('Too slow')];
  const quote = await business.offer(cheap, { product });
  for (const [opportunity, reason] of [
    [cheap, 'Price'],
    [slow, 'Timing'],
  ])
    await act(owner, business.id, { action: 'stage', opportunity, stage: 'Lost', reason });
  const read = (query = {}) => lossReport(owner.id, business.id, filters(query));
  expect((await read()).rows).toMatchObject([
    {
      reason: 'Price',
      product: 'COURSE',
      journey: 'instagram',
      staff: 'Loss owner',
      lost: 1,
      reopened: 0,
      recovered: 0,
    },
    { reason: 'Timing', product: null, lost: 1 },
  ]);
  await business.event({
    event: 'payment',
    ref: quote.ref,
    orderId: 'late-1',
    amount: 3000,
    currency: 'GBP',
  });
  expect((await read({ compare: 'previous' })).rows[0]).toMatchObject({ reason: 'Price', recovered: 1 });
  expect((await records(owner, business.id, 'recovered')).rows).toMatchObject([
    { deal_id: cheap, label: 'Too dear', reason: 'Price' },
  ]);
  expect((await records(owner, business.id, 'lost', { reason: 'Timing' })).total).toBe(1);
  expect((await read({ product })).rows).toHaveLength(1);
});

test('5.07 · a file holds what its reader may see, hides contacts, ends after a day and leaves a trace', async () => {
  const [owner, manager, books, agent] = await Promise.all(
    ['File owner', 'File manager', 'File finance', 'File agent'].map(person),
  );
  const business = await shop(owner, 'Files');
  for (const [user, role] of [
    [manager, 'manager'],
    [books, 'finance'],
    [agent, 'agent'],
  ] as const)
    await business.join(user, role);
  const product = await item(business, 'BOOK', 2550);
  await asOwner('update contacts set name=$2 where id=$1', [business.contact, '=HYPERLINK("x")']);
  const [{ value: phone }] = await business.query<{ value: string }>(
    "select value from contact_identities where kind='phone'",
  );
  await sold(business, business.conversation, product, { ago: 3, refund: 50 });

  const ask = async (user: User, data: object) =>
    (await actExports(user.id, business.id, exportAction.parse({ action: 'request', ...data }))).id;
  const build = () => runJobs({ 'export.build': buildExport, 'export.expire': expireExport });
  const text = async (user: User, id: string) =>
    Buffer.from((await openExport(user.id, business.id, id)).bytes).toString('utf8');
  const denied = { status: 403 };
  for (const [user, data] of [
    [agent, { kind: 'sales' }],
    [books, { kind: 'customers' }],
    [manager, { kind: 'customers', fullContacts: true }],
  ] as const)
    await expect(ask(user, data)).rejects.toMatchObject(denied);
  await expect(readExports(agent.id, business.id)).rejects.toMatchObject(denied);

  const wanted = { from: date(6), through: date(0) };
  const money = await ask(books, { kind: 'sales', filters: wanted });
  const people = await ask(manager, { kind: 'customers' });
  const open = await ask(owner, { kind: 'customers', fullContacts: true });
  const staff = await ask(manager, { kind: 'staff', filters: wanted });
  await expect(openExport(books.id, business.id, money)).rejects.toMatchObject({ status: 404 });
  await build();
  const sales = await text(books, money);
  expect(sales).toContain('order,item,kind,paid_at,currency,amount,refunded,net,credited_to');
  expect(sales).toContain('GBP,25.50,0.50,25.00,File owner');
  expect(sales).not.toContain('HYPERLINK');
  const masked = await text(manager, people);
  expect(masked).toContain(`"'=HYPERLINK(""x"")"`);
  expect(masked).not.toContain(phone);
  expect(masked).toContain('***');
  expect(await text(owner, open)).toContain(phone);
  expect(await text(manager, staff)).toMatch(/File owner,.*GBP,25\.00/);
  // Nobody opens a file that somebody else asked for, except the owner.
  await expect(openExport(manager.id, business.id, money)).rejects.toMatchObject({ status: 404 });
  expect((await readExports(manager.id, business.id)).rows).toHaveLength(2);
  expect((await readExports(owner.id, business.id)).rows).toHaveLength(4);
  await text(owner, money);
  expect(
    await business.query(
      "select actor from tenant_audit where action='export.downloaded' and subject=$1 order by occurred_at",
      [money],
    ),
  ).toEqual([{ actor: books.id }, { actor: owner.id }]);

  await actExports(manager.id, business.id, exportAction.parse({ action: 'discard', export: people }));
  await expect(openExport(manager.id, business.id, people)).rejects.toMatchObject({ status: 404 });
  await asOwner("update exports set expires_at=now()-interval '1 second' where id=$1", [money]);
  await expect(openExport(books.id, business.id, money)).rejects.toMatchObject({ status: 404 });
  await asOwner("update jobs set run_at=now() where kind='export.expire' and workspace_id=$1", [business.id]);
  await build();
  const states = (await readExports(owner.id, business.id)).rows.map(({ state }) => state);
  expect(new Set(states)).toEqual(new Set(['gone']));

  // Someone who has left since gets no file.
  const last = await ask(manager, { kind: 'staff', filters: wanted });
  await act(owner, business.id, { action: 'revoke', member: manager.id });
  await build();
  expect((await readExports(owner.id, business.id)).rows.find(({ id }) => id === last)?.state).toBe('failed');
});
