import { expect, test } from '@playwright/test';
import { act, shop, type Shop } from './commerce';
import { fakeMeta, type FakeAdHour } from './fake-meta';
import { asOwner, person, takesTurns } from './people';
import { en } from '../app/language';
import {
  actAdAccounts,
  adAccountAction,
  earliestDay,
  readAdAccounts,
  scheduleAds,
  syncAds,
} from '../src/ad-accounts';
import { scoped } from '../src/db';
import { runJobs } from '../src/jobs';
import { dayOfHour } from '../src/meta-ads';
import { advertReport, type AdvertLevel } from '../src/reports/adverts';
import { campaignReport } from '../src/reports/campaigns';
import { reportFilters } from '../src/reports/filters';
import { buildReport } from '../src/reports/files';
import { recordFilters, reportRecords } from '../src/reports/records';
import { actSpend, spendAction, type SpendPreview } from '../src/reports/spend';
import { recordTouch, type Touch } from '../src/touches';
import { handlers } from '../src/worker';

takesTurns(test);
let meta: Awaited<ReturnType<typeof fakeMeta>>;
test.beforeAll(async () => {
  meta = await fakeMeta();
  process.env.CRM_META_GRAPH_URL = meta.url;
});
test.afterAll(async () => {
  delete process.env.CRM_META_GRAPH_URL;
  await meta.close();
});

const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
const date = (days: number) => ago(days).toISOString().slice(0, 10);
const digits = () => String(Math.floor(1e14 + Math.random() * 8e14));
const token = 'a-key-that-only-reads-adverts';

const spring = ['100', 'Spring'] as [string, string];
const winter = ['200', 'Winter'] as [string, string];
const city = { campaign: spring, set: ['110', 'City'] as [string, string] };
const blue = { ...city, ad: ['111', 'Blue bicycle'] as [string, string] };
const red = { ...city, ad: ['112', 'Red bicycle'] as [string, string] };
const coats = {
  ...{ campaign: winter, set: ['210', 'Everyone'] as [string, string] },
  ad: ['211', 'Coat'] as [string, string],
};

/** An account at Meta with these hours of adverts. */
function account(hours: FakeAdHour[], more: { currency?: string; timezone_name?: string } = {}) {
  const id = digits();
  const kept = { name: 'Bicycle ads', currency: 'GBP', timezone_name: 'UTC', token, hours, ...more };
  meta.adAccounts.set(id, kept);
  return { id, kept };
}
const manage = ({ owner, id }: Shop, data: object, user = owner) =>
  actAdAccounts(user.id, id, adAccountAction.parse(data));
const work = async () => {
  for (let round = 0; round < 3; round++) await runJobs({ 'ads.sync': handlers['ads.sync'] }, 64);
};
/** Connects an account from the day that many days back, and reads it. */
async function connect(business: Shop, id: string, from = 5) {
  const saved = await manage(business, { action: 'save', account: `act_${id}`, token, from: date(from) });
  await work();
  return saved.id;
}
const again = async (business: Shop, id: string) => {
  await manage(business, { action: 'refresh', id });
  await work();
};
const report = ({ owner, id }: Shop, query: Record<string, string> = {}, user = owner) =>
  campaignReport(
    user.id,
    id,
    reportFilters(new URLSearchParams({ from: date(5), through: date(0), ...query })),
  );
const adverts = ({ owner, id }: Shop, level: AdvertLevel, query: Record<string, string> = {}) =>
  advertReport(
    owner.id,
    id,
    reportFilters(new URLSearchParams({ from: date(5), through: date(0), ...query })),
    level,
  );
const records = async ({ owner, id }: Shop, query: Record<string, string>) =>
  reportRecords(owner.id, id, recordFilters.parse({ from: date(5), through: date(0), ...query }));
async function file({ owner, id }: Shop, csv: string, covers?: { from: string; through: string }) {
  const asked = { csv, ...(covers && { covers }) };
  const look = (await actSpend(
    owner.id,
    id,
    spendAction.parse({ action: 'preview', ...asked }),
  )) as SpendPreview;
  const commit = () =>
    actSpend(owner.id, id, spendAction.parse({ action: 'commit', ...asked, revision: look.revision }));
  return { look, commit };
}
const lines = (...rows: string[]) => `source,campaign,id,date,amount\n${rows.join('\n')}\n`;

async function customer(business: Shop, name: string, days: number) {
  const [contact, conversation] = [crypto.randomUUID(), crypto.randomUUID()];
  await asOwner('insert into contacts (workspace_id,id,name,created_at) values ($1,$2,$3,$4)', [
    ...[business.id, contact, name, ago(days)],
  ]);
  await asOwner(
    "insert into conversations (workspace_id,id,contact_id,channel,created_at) values ($1,$2,$3,'Demo inbox',$4)",
    [business.id, conversation, contact, ago(days)],
  );
  await asOwner(
    `insert into messages (workspace_id,id,conversation_id,direction,text,created_at)
     values ($1,gen_random_uuid(),$2,'incoming','Hello',$3)`,
    [business.id, conversation, ago(days)],
  );
  return conversation;
}
const visit = (business: Shop, conversation: string, days: number, ad: string) =>
  scoped('', business.id, (tx) =>
    recordTouch(
      tx,
      business.id,
      conversation,
      { source: 'facebook', medium: 'ad', campaign_ref: ad, ad_id: ad, evidence: 'platform' } as Touch,
      ago(days).toISOString(),
    ),
  );
async function qualified(business: Shop, conversation: string, days: number) {
  const { owner, id } = business;
  const deal = (await act(owner, id, { action: 'opportunity', conversation, name: 'Bicycle' })).id as string;
  await asOwner('update opportunities set created_at=$2,qualified_at=$2 where id=$1', [deal, ago(days)]);
  return deal;
}
async function sold(business: Shop, conversation: string, days: number, amount: number) {
  const { owner, id } = business;
  const sku = `BIKE-${crypto.randomUUID().slice(0, 6)}`;
  await act(owner, id, { action: 'product', sku, name: 'City bicycle', amount });
  const [product] = await business.query<{ id: string }>('select id from products where sku=$1', [sku]);
  const deal = await qualified(business, conversation, days);
  const quote = await act(owner, id, { action: 'quote', opportunity: deal, product: product.id });
  await asOwner("update orders set sent_at=now()-interval '1 minute' where ref=$1", [quote.ref]);
  const paid = { event: 'payment', ref: quote.ref, orderId: `shop-${quote.ref}`, amount, currency: 'GBP' };
  expect(await business.event(paid as never)).toBe('applied');
  await asOwner('update opportunities set created_at=$2,qualified_at=$2 where id=$1', [deal, ago(days)]);
  await asOwner('update orders set settled_at=$2 where ref=$1', [quote.ref, ago(days)]);
  return quote.ref as string;
}

test('PH-T6 · the costs of each advert come in by the day, and a corrected day replaces the old one', async () => {
  const business = await shop(await person('Costs'), 'Costs', 'retail');
  const { id, kept } = account([
    { ...blue, day: date(3), spend: 10, conversations: 4, purchases: 1, value: 99.5 },
    { ...blue, day: date(2), spend: 20.25 },
    { ...red, day: date(2), spend: 5 },
    { ...coats, day: date(1), spend: 7, deleted: true },
    { ...coats, day: date(0), spend: 1 },
  ]);
  const saved = await connect(business, id);
  const seen = await report(business);
  expect(seen.campaigns.map(({ name, spendMinor }) => [name, spendMinor])).toEqual(
    expect.arrayContaining([
      ['Spring', 3525],
      ['Winter', 800],
    ]),
  );
  expect(seen.costs).toMatchObject([
    {
      family: 'meta',
      missingDays: 0,
      missing: [],
      file: null,
      accounts: [{ name: 'Bicycle ads', failure: null }],
    },
  ]);
  expect(seen.costs[0].accounts[0].syncedAt).toBeTruthy();
  expect(seen.running).toBe(true);
  // What Meta claims for itself comes along, one purchase counted once.
  expect(seen.platforms).toMatchObject([
    { family: 'meta', conversations: 4, purchases: 1, value: { netMinor: 9950 } },
  ]);
  // A day on which no advert ran was read too, so its claims are known as well.
  const { from, through } = seen;
  expect(seen.platforms[0].days).toBe((Date.parse(through) - Date.parse(from)) / 86_400_000 + 1);
  const ads = await adverts(business, 'ad');
  expect(ads.rows.map(({ name, set, campaign, spendMinor }) => [name, set, campaign, spendMinor])).toEqual([
    ['Blue bicycle', 'City', 'Spring', 3025],
    ['Coat', 'Everyone', 'Winter', 800],
    ['Red bicycle', 'City', 'Spring', 500],
  ]);
  expect((await adverts(business, 'set')).rows.map(({ name, spendMinor }) => [name, spendMinor])).toEqual([
    ['City', 3525],
    ['Everyone', 800],
  ]);

  // Meta takes some of the cost back, forgets a row and learns a new name.
  kept.hours[1].spend = 18;
  kept.hours.splice(2, 1);
  for (const hour of kept.hours) if (hour.ad[0] === '111') hour.campaign = ['100', 'Spring sale'];
  await asOwner("update ad_spend_days set read_at=read_at-interval '1 day' where workspace_id=$1", [
    business.id,
  ]);
  await again(business, saved);
  const corrected = await report(business);
  expect(corrected.campaigns.find(({ name }) => name === 'Spring sale')?.spendMinor).toBe(2800);
  expect(await business.query('select count(*)::int n from ad_spend')).toEqual([{ n: 4 }]);

  // Reading again at once asks for yesterday and today only.
  meta.insightsAsked.length = 0;
  await again(business, saved);
  expect(meta.insightsAsked).toMatchObject([{ since: date(1), until: date(0) }]);

  // The key stays sealed, out of answers and out of the log.
  const [{ secret }] = await business.query<{ secret: string }>('select secret from ad_accounts');
  expect(secret).not.toContain(token);
  const shown = JSON.stringify([
    await readAdAccounts(business.owner.id, business.id),
    await business.query('select * from tenant_audit'),
    await business.query('select * from jobs'),
  ]);
  expect(shown).not.toContain(token);
  expect(shown).not.toContain(secret);
});

test('PH-T6 · an account on another clock has its hours put on the days of the business', async () => {
  // Eight in the evening in New York is already tomorrow in London and Cairo.
  expect(dayOfHour('2026-01-10', '20:00:00 - 20:59:59', 'America/New_York', 'UTC')).toBe('2026-01-11');
  expect(dayOfHour('2026-01-10', '18:00:00 - 18:59:59', 'America/New_York', 'UTC')).toBe('2026-01-10');
  expect(dayOfHour('2026-07-10', '00:00:00 - 00:59:59', 'Africa/Cairo', 'UTC')).toBe('2026-07-09');

  const business = await shop(await person('Clock'), 'Clock', 'retail');
  const { id } = account(
    [
      { ...blue, day: date(4), hour: 9, spend: 10, conversations: 2 },
      { ...blue, day: date(4), hour: 22, spend: 3 },
      { ...blue, day: date(3), hour: 9, spend: 5 },
    ],
    { timezone_name: 'America/New_York', currency: 'USD' },
  );
  meta.insightsAsked.length = 0;
  await connect(business, id);
  expect(meta.insightsAsked.some(({ hourly }) => hourly)).toBe(true);
  expect(
    await business.query('select day::text,currency,amount::int from ad_spend where amount>0 order by day'),
  ).toEqual([
    { day: date(4), currency: 'USD', amount: 1000 },
    { day: date(3), currency: 'USD', amount: 800 },
  ]);
  // The account keeps its own currency, and without a rate nothing is worked out.
  const row = (await report(business)).campaigns[0];
  expect(row).toMatchObject({
    ...{ spend: [{ currency: 'USD', amount: 1800 }], spendMinor: null },
    ...{ costGap: 'noRate', costPerQualified: null, ratio: null },
  });
  expect((await readAdAccounts(business.owner.id, business.id)).accounts).toMatchObject([
    { currency: 'USD', zone: 'America/New_York', shifted: true, open: 0 },
  ]);

  // The business moves. Days that begin elsewhere are not these days, and they are read again.
  await asOwner("update workspaces set time_zone='America/New_York' where id=$1", [business.id]);
  const day = { from: date(5), through: date(2) };
  expect((await report(business, day)).costs[0].missingDays).toBe(4);
  const [{ id: saved }] = (await readAdAccounts(business.owner.id, business.id)).accounts;
  await again(business, saved);
  expect((await report(business, day)).costs[0].missingDays).toBe(0);
  expect(
    await business.query('select day::text,amount::int from ad_spend where amount>0 order by day'),
  ).toEqual([
    { day: date(4), amount: 1300 },
    { day: date(3), amount: 500 },
  ]);
});

test('PH-T6 · a day in a file and in an account counts once, and the file counts where the account has nothing', async () => {
  const business = await shop(await person('Overlap'), 'Overlap', 'retail');
  const csv = lines(`facebook,Spring,100,${date(4)},50.00`, `facebook,Spring,100,${date(2)},60.00`);
  await (await file(business, csv, { from: date(5), through: date(1) })).commit();
  const spent = async () => (await report(business)).campaigns.map(({ spendMinor }) => spendMinor);
  expect(await spent()).toEqual([11_000]);

  // The account starts three days back, so the file still speaks for the days before.
  const { id } = account([
    { ...blue, day: date(4), spend: 999 },
    { ...blue, day: date(2), spend: 61 },
  ]);
  const saved = await connect(business, id, 3);
  expect(await spent()).toEqual([5000 + 6100]);
  expect((await report(business)).costs[0].missingDays).toBe(0);

  // The same file again changes nothing, and it says that the account counts for one of its days.
  const { look, commit } = await file(business, csv);
  expect(look).toMatchObject({ counts: { unchanged: 2 }, connected: 1, replaced: 0 });
  expect(await commit()).toEqual({ status: 'committed', changed: 0 });
  expect(await spent()).toEqual([11_100]);

  // When a day of the account goes missing the file fills it, and never on top of it.
  await asOwner('delete from ad_spend_days where workspace_id=$1 and account_id is not null and day=$2', [
    business.id,
    date(2),
  ]);
  expect(await spent()).toEqual([11_000]);

  await again(business, saved);
  await manage(business, { action: 'stop', id: saved });
  expect(await spent()).toEqual([11_100]);
  expect(await business.query('select secret from ad_accounts')).toEqual([{ secret: null }]);
  await expect(manage(business, { action: 'refresh', id: saved })).rejects.toMatchObject({ code: 'adEnded' });
  await manage(business, { action: 'remove', id: saved });
  expect(await spent()).toEqual([11_000]);
  expect((await readAdAccounts(business.owner.id, business.id)).accounts).toEqual([]);
});

test('PH-T6 · two accounts add up, and a day counts only when both have told about it', async () => {
  const business = await shop(await person('Two'), 'Two', 'retail');
  const one = account([{ ...blue, day: date(2), spend: 10 }]);
  // Another campaign with the same name, which stays a campaign of its own.
  const two = account([
    {
      campaign: ['900', 'Spring'],
      set: ['910', 'City'],
      ad: ['911', 'Blue bicycle'],
      day: date(2),
      spend: 4,
    },
  ]);
  await connect(business, one.id);
  await connect(business, two.id);
  const seen = await report(business);
  expect(new Map(seen.campaigns.map(({ name, spendMinor }) => [name, spendMinor]))).toEqual(
    new Map([
      ['Spring', 1000],
      ['Spring (900)', 400],
    ]),
  );
  expect((await adverts(business, 'ad')).rows.map(({ ref, spendMinor }) => [ref, spendMinor])).toEqual([
    ['111', 1000],
    ['911', 400],
  ]);
  await asOwner(
    `delete from ad_spend_days d using ad_accounts a where a.id=d.account_id and a.account=$1 and d.day=$2`,
    [two.id, date(3)],
  );
  expect((await report(business)).costs).toMatchObject([
    { missingDays: 1, missing: [{ from: date(3), through: date(3) }] },
  ]);
});

test('PH-T6 · a refused key is a problem to settle, a busy Meta is asked again, and a long answer is cut into days', async () => {
  const business = await shop(await person('Faults'), 'Faults', 'retail');
  const { id, kept } = account([{ ...blue, day: date(4), spend: 10 }]);
  const given = { action: 'save', account: id, from: date(5) };
  await expect(manage(business, given)).rejects.toMatchObject({ code: 'conversionTokenNeeded' });
  await expect(manage(business, { ...given, token: `${token}-wrong` })).rejects.toMatchObject({
    code: 'adToken',
  });
  await expect(manage(business, { ...given, account: digits(), token })).rejects.toMatchObject({
    code: 'adGone',
  });
  expect((await readAdAccounts(business.owner.id, business.id)).accounts).toEqual([]);
  for (const from of [date(-2), '2015-01-01'])
    await expect(manage(business, { ...given, token, from })).rejects.toMatchObject({ code: 'adFirstDay' });
  // Hours are kept for a shorter time than days.
  expect(earliestDay('America/New_York', 'UTC') > earliestDay('UTC', 'UTC')).toBe(true);

  // Meta is busy: the job waits for its next try, and the days are missing meanwhile.
  const saved = await manage(business, { ...given, token });
  meta.failAds({ code: 17 });
  await work();
  expect((await readAdAccounts(business.owner.id, business.id)).accounts).toMatchObject([
    { failure: 'busy', open: 5, busy: true, syncedAt: null },
  ]);
  expect((await report(business)).costs).toMatchObject([
    { missing: [{ from: date(5), through: date(1) }], missingDays: 5, accounts: [{ failure: 'busy' }] },
  ]);
  meta.limitAdDays(1);
  meta.insightsAsked.length = 0;
  await asOwner("update jobs set run_at=now() where workspace_id=$1 and kind='ads.sync'", [business.id]);
  await work();
  meta.limitAdDays(1000);
  expect(meta.insightsAsked.map(({ since, until }) => [since, until])).toEqual([
    [date(5), date(0)],
    ...[0, 1, 2, 3, 4, 5].map((days) => [date(days), date(days)]),
  ]);
  const issues = () =>
    business.query("select code from sales_issues where kind='connection' and resolved_at is null");
  expect(await issues()).toEqual([]);
  expect((await report(business)).campaigns[0].spendMinor).toBe(1000);

  // The key is taken back at Meta. What is here stays, and an owner hears of it.
  kept.token = 'another-key-that-only-reads';
  await again(business, saved.id);
  expect((await readAdAccounts(business.owner.id, business.id)).accounts).toMatchObject([
    { failure: 'token', busy: false },
  ]);
  expect(await issues()).toEqual([{ code: 'adsRefused' }]);
  await manage(business, { ...given, token: kept.token });
  await work();
  expect((await readAdAccounts(business.owner.id, business.id)).accounts).toMatchObject([
    { failure: null, open: 0 },
  ]);
  expect(await issues()).toEqual([]);
});

test('PH-T6 · an account that was removed leaves the report as well', async () => {
  const business = await shop(await person('Removed'), 'Removed', 'retail');
  const gone = await connect(business, account([{ ...blue, day: date(2), spend: 10 }]).id);
  const kept = account([{ ...coats, day: date(2), spend: 4 }]);
  kept.kept.name = 'Coat ads';
  await connect(business, kept.id);
  await manage(business, { action: 'stop', id: gone });
  const names = async () => (await report(business)).costs[0].accounts.map(({ name }) => name);
  expect(await names()).toEqual(['Coat ads', 'Bicycle ads']);
  await manage(business, { action: 'remove', id: gone });
  expect(await names()).toEqual(['Coat ads']);

  // When the business itself is erased, nothing about its ads stays.
  await asOwner(
    `insert into workspace_closures (workspace_id,requested_by,requested_at,erase_at)
     values ($1,$2,now()-interval '31 days',now()-interval '1 day')`,
    [business.id, business.owner.id],
  );
  await scoped('', business.id, (tx) => tx.query('select erase_workspace($1)', [business.id]));
  for (const table of ['ad_accounts', 'ad_units', 'ad_spend', 'ad_spend_days'])
    expect(
      (await asOwner(`select 1 from ${table} where workspace_id=$1`, [business.id])).rows,
      table,
    ).toEqual([]);
});

test('PH-T6 · a reading with the old token says nothing about the account after a new one was entered', async () => {
  const business = await shop(await person('Late refusal'), 'Late refusal', 'retail');
  const { id, kept } = account([{ ...blue, day: date(2), spend: 10 }]);
  const saved = await connect(business, id);
  let open = () => {};
  meta.holdAds(new Promise<void>((done) => (open = done)));
  kept.token = 'another-key-that-only-reads';
  const late = syncAds({ workspace_id: business.id, subject: saved } as never);
  // The owner's new token is stored while Meta still thinks about the old one.
  await asOwner("update ad_accounts set secret='sealed-anew' where id=$1", [saved]);
  open();
  await late;
  expect((await readAdAccounts(business.owner.id, business.id)).accounts).toMatchObject([{ failure: null }]);
  expect(await business.query("select code from sales_issues where kind='connection'")).toEqual([]);
});

test('PH-T6 · a long question without an answer is asked by the day, and half an answer is not kept', async () => {
  const business = await shop(await person('Slow'), 'Slow', 'retail');
  const { id } = account(
    [blue, red, coats, { ...coats, ad: ['212', 'Hat'] as [string, string] }].map((ad) => ({
      ...{ ...ad, day: date(2), spend: 10 },
    })),
  );
  meta.loseAdPages(true);
  const saved = await connect(business, id);
  expect(await business.query('select day from ad_spend')).toEqual([]);
  expect(await business.query('select day from ad_spend_days where day=$1', [date(2)])).toEqual([]);
  meta.loseAdPages(false);

  meta.failAds({ code: 1 });
  await again(business, saved);
  expect((await readAdAccounts(business.owner.id, business.id)).accounts).toMatchObject([
    { failure: null, open: 0, busy: false },
  ]);
  expect((await report(business)).campaigns.map(({ spendMinor }) => spendMinor)).toEqual([2000, 2000]);
});

test('PH-T6 · the worker reads every account again after some hours, and only owners see and change accounts', async () => {
  const business = await shop(await person('Round'), 'Round', 'retail');
  const { id } = account([{ ...blue, day: date(1), spend: 10 }]);
  const saved = await connect(business, id);
  const waiting = () => business.query("select subject from jobs where kind='ads.sync'");
  await scheduleAds(Date.now() + 3_600_000);
  expect(await waiting()).toEqual([]);
  await asOwner("update ad_accounts set tried_at=now()-interval '7 hours' where id=$1", [saved]);
  await scheduleAds(Date.now() + 7_200_000);
  expect(await waiting()).toEqual([{ subject: saved }]);
  await work();
  // A refused account is asked once a day.
  await asOwner("update ad_accounts set tried_at=now()-interval '7 hours',failure='permission' where id=$1", [
    saved,
  ]);
  await scheduleAds(Date.now() + 10_800_000);
  expect(await waiting()).toEqual([]);

  const manager = await person('Round manager');
  await business.join(manager, 'manager');
  const denied = { status: 403 };
  await expect(readAdAccounts(manager.id, business.id)).rejects.toMatchObject(denied);
  await expect(manage(business, { action: 'stop', id: saved }, manager)).rejects.toMatchObject(denied);
  await expect(
    manage(business, { action: 'save', account: id, token, from: date(3) }, manager),
  ).rejects.toMatchObject(denied);
  // The report is theirs to read, with the costs.
  expect((await report(business, {}, manager)).campaigns[0].spendMinor).toBe(1000);

  // Another business reaches neither the account nor its costs.
  const other = await shop(await person('Other round'), 'Other round', 'retail');
  await expect(manage(other, { action: 'stop', id: saved })).rejects.toMatchObject({ status: 404 });
  await syncAds({ workspace_id: other.id, subject: saved } as never);
  expect(await other.query('select id from ad_accounts')).toEqual([]);
  expect((await report(other)).campaigns).toEqual([]);
});

test('PH-T8 · cost, leads, paying customers and return stand beside each campaign, ad set and advert', async () => {
  const business = await shop(await person('Levels'), 'Levels', 'retail');
  await connect(
    business,
    account([
      { ...blue, day: date(4), spend: 60 },
      { ...red, day: date(4), spend: 40 },
      { ...coats, day: date(4), spend: 30 },
    ]).id,
  );
  // Two buy after the blue advert, and one of them buys twice. One more only turns out to be real.
  const [first, second, third, fourth] = await Promise.all(
    ['First', 'Second', 'Third', 'Fourth'].map((name) => customer(business, name, 3)),
  );
  for (const [chat, ad] of [
    [first, '111'],
    [second, '111'],
    [third, '112'],
    [fourth, '112'],
  ])
    await visit(business, chat, 3, ad);
  await sold(business, first, 2, 20_000);
  await sold(business, first, 1, 10_000);
  await sold(business, second, 2, 15_000);
  await qualified(business, third, 2);
  // This one got all of the money back.
  const returned = await sold(business, fourth, 2, 9000);
  await asOwner('update orders set refunded=9000 where ref=$1', [returned]);

  const seen = await report(business);
  expect(seen.campaigns).toMatchObject([
    {
      ...{ name: 'Spring', spendMinor: 10_000, qualified: 5, costPerQualified: 2000 },
      ...{ orders: 4, payers: 2, costPerPayer: 5000, ratio: 4.5, gap: null },
      receipts: { netMinor: 45_000 },
    },
    {
      name: 'Winter',
      spendMinor: 3000,
      qualified: 0,
      costPerQualified: null,
      payers: 0,
      costPerPayer: null,
      ratio: 0,
    },
  ]);
  const ads = await adverts(business, 'ad');
  expect(ads.rows).toMatchObject([
    {
      name: 'Blue bicycle',
      spendMinor: 6000,
      qualified: 3,
      costPerQualified: 2000,
      payers: 2,
      costPerPayer: 3000,
      ratio: 7.5,
    },
    {
      name: 'Red bicycle',
      spendMinor: 4000,
      qualified: 2,
      costPerQualified: 2000,
      payers: 0,
      costPerPayer: null,
      ratio: 0,
    },
    { name: 'Coat', spendMinor: 3000, ratio: 0 },
  ]);
  expect(ads).toMatchObject({ more: false, unsplit: [], unplaced: { qualified: 0, payers: 0, netMinor: 0 } });
  const sets = await adverts(business, 'set', { campaign: seen.campaigns[0].id! });
  expect(sets.rows).toMatchObject([{ name: 'City', payers: 2, costPerPayer: 5000, ratio: 4.5 }]);

  // Each figure opens as many rows as it says.
  const campaign = seen.campaigns[0].id!;
  expect((await records(business, { measure: 'payers', campaign })).total).toBe(2);
  const unit = ads.rows[0].id;
  for (const [measure, total] of [
    ['payers', 2],
    ['advertised', 3],
    ['qualified', 3],
    ['enquiries', 2],
  ] as const)
    expect(await records(business, { measure, unit })).toMatchObject({
      total,
      about: { unit: 'Blue bicycle' },
    });

  // The file holds the same three levels.
  const { sheets } = await buildReport(
    'campaigns',
    { from: date(5), through: date(0) },
    { actor: business.owner.id, workspace: business.id, locale: 'en', format: 'page', full: false },
    () => true,
  );
  const sheet = (title: string) => {
    const { columns, rows } = sheets.find((one) => one.title === title)!;
    return rows.map((row) => Object.fromEntries(columns.map(({ key }, place) => [key, row[place]])));
  };
  const amount = (money: number) => ({ money, currency: ads.currency });
  expect(sheet(en.repCampaigns)).toMatchObject([
    { campaign: 'Spring', return: 4.5, cost_per_paying_customer: amount(5000), paying_customers: 2 },
    { campaign: 'Winter', return: 0, cost_per_qualified: null, paying_customers: 0 },
  ]);
  expect(sheet(en.costSets)[0]).toMatchObject({ ad_set: 'City', campaign: 'Spring', return: 4.5 });
  expect(sheet(en.costAds)[0]).toMatchObject({
    ...{ ad: 'Blue bicycle', platform_id: '111', ad_set: 'City', campaign: 'Spring' },
    ...{
      cost_per_qualified: amount(2000),
      cost_per_paying_customer: amount(3000),
      net_receipts: amount(45_000),
    },
  });

  // For one channel the cost of an advert is not known, so there is none.
  const narrowed = await adverts(business, 'ad', { channel: 'Demo inbox' });
  expect(narrowed).toMatchObject({ spendCompares: false, costs: [] });
  expect(narrowed.rows[0]).toMatchObject({ spend: [], gap: null, costPerPayer: null, ratio: null });
});

test('PH-T8 · without a whole, known and comparable cost nothing is worked out, and the reason is given', async () => {
  const business = await shop(await person('Reasons'), 'Reasons', 'retail');
  await (
    await file(
      business,
      lines(
        `facebook,Spring,100,${date(4)},50.00`,
        `google,Search,300,${date(4)},0`,
        `google,Search,300,${date(1)},0`,
        `google,Videos,301,${date(5)},8.00`,
        `google,Videos,301,${date(1)},8.00`,
      ),
    )
  ).commit();
  const chat = await customer(business, 'Buyer', 3);
  await visit(business, chat, 3, '100');
  await sold(business, chat, 2, 20_000);
  const gaps = async (query = {}) =>
    Object.fromEntries(
      (await report(business, query)).campaigns.map((row) => [
        row.name,
        [row.costGap, row.ratio, row.costPerPayer],
      ]),
    );
  // The file speaks for every platform in it, from its first day to its last.
  expect(await gaps()).toEqual({
    Spring: [null, 4, 5000],
    Search: ['zeroSpend', null, null],
    Videos: [null, 0, null],
  });
  // Six days back nobody knows what anything cost.
  const longer = await report(business, { from: date(6) });
  expect(longer.costs).toMatchObject([
    { family: 'google', missing: [{ from: date(6), through: date(6) }], file: { by: 'Reasons' } },
    { family: 'meta', missingDays: 1 },
  ]);
  expect(longer).toMatchObject({ ratio: null, spendMinor: 0 });
  expect(await gaps({ from: date(6) })).toEqual({
    Spring: ['incomplete', null, null],
    Search: ['incomplete', null, null],
    Videos: ['incomplete', null, null],
  });
  // The file speaks for the day before as well, once somebody says so.
  const { look, commit } = await file(business, lines(`facebook,Spring,100,${date(4)},50.00`), {
    from: date(6),
    through: date(1),
  });
  expect(look.covers).toEqual({ from: date(6), through: date(1) });
  expect(await commit()).toMatchObject({ changed: 0 });
  expect((await gaps({ from: date(6) })).Spring).toEqual([null, 4, 5000]);
  for (const covers of [
    { from: date(3), through: date(1) },
    { from: date(5), through: date(-3) },
  ])
    await expect(file(business, lines(`facebook,Spring,100,${date(4)},50.00`), covers)).rejects.toMatchObject(
      {
        code: 'spendDays',
      },
    );

  // A sale from a campaign without any cost, and a cost in a currency without a rate.
  await (
    await file(business, `source,campaign,date,amount,currency\nfacebook,Dollars,${date(4)},9.00,USD\n`)
  ).commit();
  expect((await gaps()).Dollars).toEqual(['noRate', null, null]);
  await asOwner("delete from ad_spend where workspace_id=$1 and currency='GBP'", [business.id]);
  expect((await gaps()).Spring).toEqual(['noSpend', null, null]);
});

test('PH-T6, PH-T8 · a file can split the cost by ad set and advert, and two levels never count together', async () => {
  const business = await shop(await person('File levels'), 'File levels', 'retail');
  const spend = async () => (await report(business)).campaigns.map((row) => row.spendMinor);
  await (
    await file(business, lines(`facebook,Spring,100,${date(3)},50.00`), { from: date(5), through: date(1) })
  ).commit();
  const head = 'source,campaign,campaign id,date,amount,ad set,ad set id,ad,ad id';
  const csv = `${head}
facebook,Spring,100,${date(3)},30.00,City,110,Blue bicycle,111
facebook,Spring,100,${date(3)},19.00,City,110,Red bicycle,112
`;
  const mapping = {
    ...{ source: 'source', campaign: 'campaign', id: 'campaign id', date: 'date', amount: 'amount' },
    ...{ adset: 'ad set', adset_id: 'ad set id', ad: 'ad', ad_id: 'ad id' },
  };
  const send = async (action: string, text: string, more = {}) =>
    actSpend(business.owner.id, business.id, spendAction.parse({ action, csv: text, mapping, ...more }));
  const look = (await send('preview', csv)) as SpendPreview;
  expect(look).toMatchObject({ status: 'ready', replaced: 1, counts: { add: 2 } });
  expect((await adverts(business, 'ad')).unsplit).toEqual([{ currency: 'GBP', amount: 5000 }]);
  await send('commit', csv, { revision: look.revision });
  expect(await spend()).toEqual([4900]);
  const ads = await adverts(business, 'ad');
  expect(ads.unsplit).toEqual([]);
  expect(ads.rows.map(({ name, set, spendMinor }) => [name, set, spendMinor])).toEqual([
    ['Blue bicycle', 'City', 3000],
    ['Red bicycle', 'City', 1900],
  ]);
  expect(await send('preview', csv)).toMatchObject({ counts: { unchanged: 2 }, replaced: 0 });

  // An advert's id in a visit leads to its campaign, although no link names the campaign.
  const chat = await customer(business, 'Reader', 2);
  await visit(business, chat, 2, '112');
  expect((await adverts(business, 'ad')).rows.find(({ name }) => name === 'Red bicycle')?.enquiries).toBe(1);

  // The campaign as a whole beside its parts would count the same money twice.
  const mixed = `${csv}facebook,Spring,100,${date(3)},49.00,,,,\n`;
  expect(await send('preview', mixed)).toMatchObject({
    status: 'invalid',
    issues: [{ record: 4, field: 'campaign', code: 'levels' }],
  });
  expect(await send('preview', `${csv}${csv.split('\n')[1]}\n`)).toMatchObject({
    status: 'invalid',
    issues: [{ code: 'duplicate' }],
  });
});
