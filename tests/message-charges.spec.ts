import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { cairoToday, type LiveShop, liveShops } from './live-shop';
import { paidShops } from './paid-shop';
import { asOwner, operator, person, takesTurns, withMail } from './people';
import { openWorkbook, values } from './workbook';
import { ar, en } from '../app/language';
import { type Broadcasts, broadcasts } from '../src/broadcasts';
import { catchUp } from '../src/catch-up';
import { costAction } from '../src/charges/costs';
import { marketFrom, marketName, microsFrom, nearest } from '../src/charges/markets';
import { scoped } from '../src/db';
import { actExports, buildExport, exportAction, openExport } from '../src/exports';
import { runJobs } from '../src/jobs';
import { queueReply } from '../src/outbox';
import { actInvoices, invoiceAction, type Invoices } from '../src/charges/invoices';
import { conversationConsent } from '../src/consent';
import { scheduleCharges } from '../src/charges/watch';
import { readPlans } from '../src/platform/plans';
import { actWorkspace, readWorkspace } from '../src/workspace';
import { handlers } from '../src/worker';

takesTurns(test);
test.setTimeout(120_000);
const live = liveShops(test);
const { shop, work, now, query, reply, arrive, colleague } = live;
const { costs, sets, uploads, price, limits, market, run, offer, waiting, counts } = paidShops(live);

type Charge = {
  message_id: string;
  country: string | null;
  category: string;
  exempt: string | null;
  followup: boolean;
};
const charges = (at: LiveShop) =>
  query<Charge>(
    at.workspace,
    'select message_id,country::text country,category,exempt,followup from message_charges order by delivered_at,message_id',
  );
test('PH-Q6 · a delivered WhatsApp message is counted once, with its number, country and kind, however often it is reported', async () => {
  const at = await shop('Bicycle shop');
  await at.deliver((await at.says('Do you repair wheels?')).event);
  await reply(at, 'Yes, bring it in.');
  await now(at.workspace);
  await work();
  // On its way is not delivered, so nothing is counted yet.
  expect(await charges(at)).toEqual([]);
  await arrive(at);
  await arrive(at);
  await arrive(at, 'read');
  await catchUp({ workspace_id: at.workspace } as never);
  const [charge, ...more] = await charges(at);
  expect(more).toEqual([]);
  expect(charge).toMatchObject({ country: 'EG', category: 'service', exempt: null, followup: false });
  const other = await shop('Another shop');
  expect(await charges(other)).toEqual([]);
});

test('PH-R10 · the message costs of a month leave as a file with the prices and totals of the screen', async () => {
  const at = await shop('Costs to take away');
  await price(at, 'EG', 'service', '0.0051');
  await at.deliver((await at.says('Do you repair wheels?')).event);
  for (const text of ['Yes, bring it in.', 'We close at six.']) {
    await reply(at, text);
    await now(at.workspace);
    await work();
  }
  await arrive(at);
  const screen = await costs(at);
  expect(screen.amounts).toEqual([{ currency: 'USD', amount: 10_200 }]);
  const { id } = await actExports(
    at.owner.id,
    at.workspace,
    exportAction.parse({
      action: 'request',
      kind: 'costs',
      filters: { month: screen.month },
      format: 'xlsx',
      locale: 'ar',
    }),
  );
  await runJobs({ 'export.build': buildExport });
  const { sheets } = openWorkbook((await openExport(at.owner.id, at.workspace, id)).bytes);
  const [head, ...rows] = values(sheets[1].rows);
  const cell = (row: (string | number | null)[], name: string) => row[head.indexOf(name)];
  expect(cell(rows[0], ar.fileCountry)).toBe(marketName('EG', 'ar'));
  expect(cell(rows[0], ar.costsKind)).toBe(ar.kind_service);
  expect(cell(rows[0], ar.costsEach)).toBe(0.0051);
  expect(cell(rows.at(-1)!, ar.costsCount)).toBe(2);
  expect(cell(rows.at(-1)!, ar.costsCost)).toBe(0.0102);
});

test('PH-Q6 · a delivery that nobody reported counts in the month of its message, not in the month it was found', async () => {
  const at = await shop('Late report shop');
  await at.deliver((await at.says('Do you open on Friday?')).event);
  const { id } = await reply(at, 'Yes, from ten.');
  await now(at.workspace);
  await work();
  // The report never came. The message server knows, and this app asks it weeks later.
  live.server.messages.find(({ content }) => content === 'Yes, from ten.')!.status = 'delivered';
  await asOwner(
    "update messages set created_at=created_at-interval '40 days',attempted_at=attempted_at-interval '40 days' where id=$1",
    [id],
  );
  await catchUp({ workspace_id: at.workspace } as never);
  expect(
    await query(
      at.workspace,
      'select c.delivered_at=m.attempted_at earlier from message_charges c join messages m on m.id=c.message_id',
    ),
  ).toEqual([{ earlier: true }]);
});

test('PH-Q6 · messages sent on the phone or on the message server’s own screens are counted for what they are', async () => {
  const at = await shop('Outside shop');
  const { chat, event } = await at.says('Hello');
  await at.deliver(event);
  const send = async (content: string, fields: object = {}) => {
    const message = live.server.addMessage(chat, {
      content,
      message_type: 'outgoing',
      status: 'sent',
      ...fields,
    });
    await at.deliver(live.server.event('message_created', chat, message));
  };
  await send('From the phone', { content_attributes: { external_echo: true } });
  await send('Written in the other screen');
  await send('An approved offer', {
    additional_attributes: { template_params: { name: 'offer', category: 'MARKETING', language: 'en' } },
  });
  await send('A template that says nothing more', {
    additional_attributes: { template_params: { name: 'odd' } },
  });
  await send('Never arrived', { status: 'failed' });
  await send('Only for colleagues', { private: true });
  await arrive(at);
  const found = (await charges(at)).map(({ category, exempt }) => [category, exempt]).sort();
  expect(found).toEqual([
    ['marketing', null],
    ['service', null],
    ['service', 'phone'],
    ['unknown', null],
  ]);

  // The upgrade counts what was delivered before anything was counted, by the same rules.
  const before = await charges(at);
  await asOwner('delete from message_charges where workspace_id=$1', [at.workspace]);
  const upgrade = readFileSync('migrations/139-message-charges.sql', 'utf8');
  const from = upgrade.indexOf('do $$ declare item text');
  const step = upgrade.slice(from, upgrade.indexOf('end $$;', from) + 7);
  const others = "where m.direction='outgoing'";
  expect(step).toContain(others);
  // It locks whole tables, which other specs are reading. It gives up well before the database would call that a deadlock
  // and stop one of them instead, and then tries again.
  const quick = step
    .replace(others, `${others} and m.workspace_id='${at.workspace}'`)
    .replace('begin', "begin\n  perform set_config('lock_timeout','300ms',true);");
  await expect(() => asOwner(quick)).toPass({ timeout: 60_000 });
  const byMessage = (rows: Charge[]) => rows.sort((a, b) => a.message_id.localeCompare(b.message_id));
  expect(byMessage(await charges(at))).toEqual(byMessage(before));
});

test('PH-Q6 · a chat that an advert started is free for a week from the first answer, and not a day longer', async () => {
  const at = await shop('Advert shop');
  await at.deliver(
    (
      await at.says('I saw your advert', {
        content_attributes: { referral: { source_type: 'ad', source_id: '120000001', ctwa_clid: 'click-1' } },
      })
    ).event,
  );
  const first = await reply(at, 'Welcome');
  await now(at.workspace);
  await work();
  await arrive(at);
  expect((await charges(at)).map(({ exempt }) => exempt)).toEqual(['advert']);
  // Eight days later the customer writes again, and the answer to that costs what any answer costs.
  await asOwner(
    "update messages set created_at=created_at-interval '8 days',attempted_at=attempted_at-interval '8 days' where workspace_id=$1",
    [at.workspace],
  );
  await asOwner("update touches set occurred_at=occurred_at-interval '8 days' where workspace_id=$1", [
    at.workspace,
  ]);
  await at.deliver((await at.says('Are you still open?')).event);
  const later = await reply(at, 'Yes, until six');
  await now(at.workspace);
  await work();
  await arrive(at);
  const found = new Map((await charges(at)).map(({ message_id, exempt }) => [message_id, exempt]));
  expect(found.get(first.id)).toBe('advert');
  expect(found.get(later.id)).toBeNull();
});

test('PH-Q6 · the country comes from the longest code that fits the number', async () => {
  const at = await shop('Codes shop');
  const { rows } = await asOwner(
    `select array(select phone_country(d) from unnest(array['201000000001','12025550100','14165550100','18685550100','77015550100',
      '79015550100','966500000001','447700900001','97250000001','010000','']) with ordinality x(d,n) order by n) found`,
  );
  expect((rows[0] as { found: (string | null)[] }).found).toEqual([
    'EG',
    'US',
    'CA',
    'TT',
    'KZ',
    'RU',
    'SA',
    'GB',
    'IL',
    null,
    null,
  ]);
  await at.deliver((await at.says('Hi', {}, { id: 77, name: 'Lina', phone_number: '+971500000001' })).event);
  await reply(at, 'Hello Lina');
  await now(at.workspace);
  await work();
  await arrive(at);
  expect((await charges(at)).map(({ country }) => country)).toEqual(['AE']);
});

const dong = (price: string) => ({
  action: 'price',
  market: 'VN',
  category: 'marketing',
  startsOn: '2026-01-01',
  currency: 'VND',
  price,
});
test('PH-Q6 · a price is read in the way people write it, and a market by its code or its name in either language', () => {
  expect(['0.0113', '٠٫٠١١٣', '0', '1.5000000000', '1.1234567', '-1', 'free', ''].map(microsFrom)).toEqual([
    11_300,
    11_300,
    0,
    1_500_000,
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
  for (const [text, market] of [
    ['eg', 'EG'],
    ['Egypt', 'EG'],
    ['مصر', 'EG'],
    ['United Arab Emirates', 'AE'],
    ['Turkey', 'TR'],
    ['Rest of Africa', 'africa'],
    ['Rest of Central & Eastern Europe', 'easteurope'],
    ['North America', 'northamerica'],
    ['Other', '*'],
    ['Atlantis', undefined],
  ] as const)
    expect(marketFrom(text), text).toBe(market);
  expect(marketName('EG', 'ar')).toBe('مصر');
  // One message costs more than a thousand in a currency whose unit is worth little.
  expect(costAction.safeParse(dong('1830.5')).success).toBe(true);
  expect(costAction.safeParse(dong('1000001')).success).toBe(false);
  const lines = ['EG', 'africa', '*'];
  const line = (country: string | null) => nearest(country, (market) => lines.includes(market));
  expect([line('EG'), line('DZ'), line('FR'), line(null)]).toEqual(['EG', 'africa', '*', '*']);
});

test('PH-Q6 · each message costs what the price list said on the day it arrived, and one without a price is named', async () => {
  const at = await shop('Price shop');
  await at.deliver((await at.says('Hello')).event);
  const [march, april] = ['2026-03-10', '2026-04-10'];
  await counts(at, [
    { day: march, country: 'EG', category: 'marketing' },
    { day: march, country: 'EG', category: 'marketing', more: { exempt: 'advert' } },
    { day: march, country: 'DZ', category: 'marketing' },
    { day: march, country: 'FR', category: 'marketing' },
    { day: march, country: 'EG', category: 'utility', more: { followup: true } },
    { day: march, country: null, category: 'unknown' },
    { day: april, country: 'EG', category: 'marketing' },
  ]);
  expect(await costs(at, at.owner, '2026-03')).toMatchObject({ amounts: [], unpriced: 5, standing: null });
  await price(at, '*', 'marketing', '0.05');
  await price(at, 'africa', 'marketing', '0.03');
  await price(at, 'EG', 'marketing', '0.0201');
  await price(at, 'EG', 'marketing', '0.04', { startsOn: '2026-04-01' });
  const seen = await costs(at, at.owner, '2026-03');
  expect(seen.amounts).toEqual([{ currency: 'USD', amount: 20_100 + 30_000 + 50_000 }]);
  expect(seen.unpriced).toBe(2);
  expect((await costs(at, at.owner, '2026-04')).amounts).toEqual([{ currency: 'USD', amount: 40_000 }]);
  // The invoice of March stays as it was when a price for April is corrected or taken away.
  await sets(at, { action: 'remove-prices', market: 'EG', startsOn: '2026-04-01' });
  expect((await costs(at, at.owner, '2026-04')).amounts).toEqual([{ currency: 'USD', amount: 20_100 }]);
  expect((await costs(at, at.owner, '2026-03')).amounts).toEqual(seen.amounts);
  // Another currency is never added in.
  await price(at, 'EG', 'utility', '0.01', { currency: 'EUR' });
  expect((await costs(at, at.owner, '2026-03')).amounts).toEqual(
    expect.arrayContaining([
      { currency: 'USD', amount: 100_100 },
      { currency: 'EUR', amount: 10_000 },
    ]),
  );
});

test('PH-Q6 · the first replies of a month are free on each number, as many as the business was given', async () => {
  const at = await shop('Free replies shop');
  await at.deliver((await at.says('Hello')).event);
  await price(at, '*', 'service', '0.01');
  await counts(
    at,
    ['05', '06', '07', '08'].map((day) => ({ day: `2026-05-${day}`, country: 'EG', category: 'service' })),
  );
  await counts(at, [
    { day: '2026-05-04', country: 'EG', category: 'service', more: { exempt: 'advert' } },
    { day: '2026-06-04', country: 'EG', category: 'service' },
  ]);
  const free = async (month: string) =>
    (await costs(at, at.owner, month)).rows.reduce((sum, row) => sum + (row.free ? row.count : 0), 0);
  expect(await free('2026-05')).toBe(1);
  await sets(at, { action: 'allowance', month: '2026-05', freeReplies: 3 });
  expect(await free('2026-05')).toBe(4);
  expect((await costs(at, at.owner, '2026-05')).amounts).toEqual([{ currency: 'USD', amount: 10_000 }]);
  await sets(at, { action: 'allowance', month: '2026-06', freeReplies: 0 });
  expect(await free('2026-06')).toBe(0);
  expect(await free('2026-05')).toBe(4);
  await sets(at, { action: 'remove-allowance', month: '2026-05' });
  expect(await free('2026-05')).toBe(1);
});

test('PH-Q6 · owners and managers of the whole business keep the prices, others look or are turned away', async () => {
  const at = await shop('Rights shop');
  const lead = await colleague(at, 'Costs Lead', 'manager');
  const agent = await colleague(at, 'Costs Agent');
  const clerk = await colleague(at, 'Costs Clerk', 'finance');
  const stranger = await person('Costs Stranger');
  await sets(at, { action: 'allowance', month: '2026-05', freeReplies: 10 }, lead);
  for (const one of [agent, clerk, stranger]) {
    await expect(costs(at, one)).rejects.toMatchObject({ code: 'denied' });
    await expect(
      sets(at, { action: 'allowance', month: '2026-05', freeReplies: 9 }, one),
    ).rejects.toMatchObject({
      code: 'denied',
    });
  }
  await asOwner("update memberships set scope='teams' where workspace_id=$1 and user_id=$2", [
    at.workspace,
    lead.id,
  ]);
  expect(await costs(at, lead)).toMatchObject({
    mayEdit: false,
    allowances: [{ freeReplies: 10, by: 'Costs Lead' }],
  });
  await expect(
    sets(at, { action: 'limits', paidFollowups: false, cap: null, currency: null, warnShare: 80 }, lead),
  ).rejects.toMatchObject({ code: 'denied' });
  const log = await query<{ action: string; actor: string }>(
    at.workspace,
    "select action,actor from tenant_audit where action='allowance.set'",
  );
  expect(log).toEqual([{ action: 'allowance.set', actor: lead.id }]);
  const other = await shop('Other rights shop');
  await price(other, 'EG', 'marketing', '0.02');
  expect((await costs(at)).prices).toEqual([]);
  // The app role may add to the count and never change it, so a figure cannot be edited away.
  await expect(query(at.workspace, 'delete from message_charges')).rejects.toThrow();
  await expect(query(at.workspace, "update message_charges set category='utility'")).rejects.toThrow();
});

test('PH-Q6 · a provider’s sheet is checked first, names every bad line, and saves only what is new', async () => {
  const at = await shop('Sheet shop');
  const sheet =
    'Market,Currency,Marketing,Utility,Authentication,Service\r\nEgypt,USD,0.0201,0.004,n/a,0.004\r\nRest of Africa,USD,$0.03,,,\r\nOther,USD,0.06,0.007,0.007,0';
  const about = { startsOn: '2026-07-01', currency: 'USD', csv: sheet };
  const seen = await uploads(at, { ...about, save: false });
  expect(seen).toMatchObject({ status: 'ready', prices: 8, changed: 8, issues: [] });
  expect(seen.rows[0]).toEqual({
    market: 'EG',
    currency: 'USD',
    prices: { marketing: 20_100, utility: 4000, service: 4000 },
  });
  expect((await costs(at)).prices).toEqual([]);
  expect(await uploads(at, { ...about, save: true })).toMatchObject({ status: 'saved', changed: 8 });
  expect((await costs(at)).prices).toHaveLength(3);
  expect(await uploads(at, { ...about, save: true })).toMatchObject({ changed: 0 });
  // A list saved with the wrong day is taken back in one go, and no other day is touched.
  await price(at, 'VN', 'marketing', '1830', { currency: 'VND' });
  const left = await sets(at, { action: 'remove-prices', market: null, startsOn: about.startsOn });
  expect(left.prices).toMatchObject([
    { market: 'VN', currency: 'VND', startsOn: '2026-01-01', prices: { marketing: 1_830_000_000 } },
  ]);
  await expect(
    sets(at, { action: 'remove-prices', market: null, startsOn: about.startsOn }),
  ).rejects.toMatchObject({ code: 'missing' });
  const bad = await uploads(at, {
    ...about,
    csv: 'Market,Marketing\nAtlantis,0.01\nEgypt,cheap\nمصر,0.02',
    save: true,
  });
  expect(bad).toMatchObject({
    status: 'invalid',
    issues: [
      { record: 2, field: 'market', code: 'value' },
      { record: 3, field: 'marketing', code: 'value' },
      { record: 4, field: 'market', code: 'duplicate' },
    ],
  });
  // Another provider's headings are matched by hand.
  const other = 'Destination,Promo price\nEG,0.05';
  expect(await uploads(at, { ...about, csv: other, save: false })).toMatchObject({
    status: 'invalid',
    issues: [{ code: 'mapping' }],
    columns: ['Destination', 'Promo price'],
  });
  expect(
    await uploads(at, {
      ...about,
      csv: other,
      mapping: { market: 'Destination', marketing: 'Promo price' },
      save: false,
    }),
  ).toMatchObject({ status: 'ready', changed: 1 });
});

test('PH-Q6 · at the limit paid follow-ups wait while replies go on, and more room lets them go', async () => {
  const at = await market('Limit shop', ['+201000000021', '+201000000022', '+201000000023']);
  await expect(limits(at, { cap: 100, currency: 'USD' })).rejects.toMatchObject({ code: 'capNeedsPrices' });
  await price(at, 'EG', 'marketing', '0.4');
  await price(at, 'EG', 'service', '0.4');
  await limits(at, { cap: 100, currency: 'USD' });
  await (await offer(at)).approve();
  await run(at);
  const offers = () =>
    live.server.messages.filter(
      ({ account_id, template_params }) => account_id === at.account && template_params,
    );
  // Two fit into one dollar. The third was looked at before either had been reported as delivered.
  expect(offers()).toHaveLength(2);
  expect(await waiting(at)).toEqual([{ state: 'scheduled', reason: 'spendCap' }]);
  const { rows } = (await broadcasts(at.owner.id, at.workspace)) as Broadcasts;
  expect(rows[0]).toMatchObject({ waiting: 1, held: [{ reason: 'spendCap', count: 1 }] });
  await arrive(at);
  expect((await costs(at)).standing).toMatchObject({ spent: 800_000, leaving: 0, held: 1, level: 2 });

  // The customer writes, and the answer costs money and goes out all the same.
  const [writer] = live.server.conversations.filter(({ account_id }) => account_id === at.account);
  await at.deliver((await at.says('How much is the red one?', {}, writer.contact)).event);
  const chat = (
    await query<{ id: string; latest: string }>(
      at.workspace,
      `select c.id,(select id from messages where conversation_id=c.id order by arrival desc limit 1) latest from conversations c
       where external_id=$1`,
      [writer.id],
    )
  )[0];
  await actWorkspace(at.owner, at.workspace, {
    action: 'reply',
    conversation: chat.id,
    text: 'It is 90 pounds',
    lastMessage: chat.latest,
    request: crypto.randomUUID(),
  } as never);
  await now(at.workspace);
  await work();
  expect(live.sentTimes('It is 90 pounds')).toBe(1);
  await arrive(at);
  expect((await costs(at)).standing).toMatchObject({ spent: 1_200_000, level: 2 });

  await limits(at, { cap: 200, currency: 'USD' });
  await run(at);
  expect(offers()).toHaveLength(3);
  expect(await waiting(at)).toEqual([]);
  expect((await costs(at)).standing).toMatchObject({ level: 0 });
});

test('PH-Q6 · a follow-up that found no room for three days is dropped, and every text about waiting says so', async () => {
  const at = await market('Late shop', ['+201000000024']);
  await price(at, 'EG', 'marketing', '0.4');
  await limits(at, { cap: 30, currency: 'USD' });
  await (await offer(at)).approve();
  await run(at);
  expect(await waiting(at)).toEqual([{ state: 'scheduled', reason: 'spendCap' }]);
  await asOwner("update outreach set first_due_at=first_due_at-interval '3 days' where workspace_id=$1", [
    at.workspace,
  ]);
  // More room looks at it at once, and it comes too late for this one.
  await limits(at, { cap: 1000, currency: 'USD' });
  await run(at);
  expect(await waiting(at)).toEqual([{ state: 'stopped', reason: 'tooLate' }]);
  for (const [words, days] of [
    [en, 'three days'],
    [ar, 'ثلاثة أيام'],
  ] as const)
    for (const key of ['costsCapHelp', 'costsSwitchHelp', 'costsFull', 'spendingFullHelp'] as const)
      expect(words[key], key).toContain(days);
});

test('PH-Q6 · a follow-up nobody can price waits under a limit, and goes once the price is entered', async () => {
  const at = await market('Unpriced shop', ['+971500000031']);
  await price(at, 'EG', 'marketing', '0.4');
  await limits(at, { cap: 1000, currency: 'USD' });
  await (await offer(at)).approve();
  await run(at);
  expect(await waiting(at)).toEqual([{ state: 'scheduled', reason: 'noPrice' }]);
  await price(at, '*', 'marketing', '0.5');
  await run(at);
  expect(await waiting(at)).toEqual([]);
});

test('PH-Q6 · managers hear once when the share they set is passed and once at the limit', async () => {
  const at = await market('Warning shop', ['+201000000041']);
  const lead = await colleague(at, 'Warned Lead', 'manager');
  const narrow = await colleague(at, 'Narrow Lead', 'manager');
  await asOwner("update memberships set scope='teams' where workspace_id=$1 and user_id=$2", [
    at.workspace,
    narrow.id,
  ]);
  const { mkdtemp, readdir, readFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const folder = await mkdtemp(join(tmpdir(), 'crm-costs-mail-'));
  const before = process.env.CRM_LOCAL_AUTH_MAIL_DIR;
  process.env.CRM_LOCAL_AUTH_MAIL_DIR = folder;
  const told = async () =>
    (
      await Promise.all(
        (await readdir(folder)).map(async (name) => JSON.parse(await readFile(join(folder, name), 'utf8'))),
      )
    )
      .filter(({ to }) => [at.owner, lead, narrow].some(({ email }) => email === to))
      .map(({ purpose, to }) => `${purpose} ${to}`)
      .sort();
  const look = async () => {
    await asOwner(
      "insert into jobs (workspace_id,kind,subject) values ($1::uuid,'charges.watch',$1::text) on conflict do nothing",
      [at.workspace],
    );
    for (let round = 0; round < 3; round++) await runJobs(handlers, 64);
  };
  try {
    await price(at, 'EG', 'marketing', '0.6');
    await limits(at, { cap: 100, currency: 'USD', warnShare: 50 });
    await look();
    expect(await told()).toEqual([]);
    const today = cairoToday();
    await counts(at, [{ day: today, country: 'EG', category: 'marketing' }]);
    await look();
    await look();
    const spending = async (who: { id: string }) => (await readWorkspace(who.id, at.workspace)).spending;
    expect(await spending(lead)).toEqual({ level: 1, invoice: null });
    expect(await spending(narrow)).toBeNull();
    const near = [`spending-near ${at.owner.email}`, `spending-near ${lead.email}`].sort();
    expect(await told()).toEqual(near);
    await counts(at, [{ day: today, country: 'EG', category: 'marketing' }]);
    await look();
    await look();
    const full = [`spending-full ${at.owner.email}`, `spending-full ${lead.email}`];
    expect(await told()).toEqual([...near, ...full].sort());
    // A higher limit takes the warning back, so the next one is told again.
    await limits(at, { cap: 1000, currency: 'USD', warnShare: 50 });
    expect((await query<{ told: number }>(at.workspace, 'select told from message_months'))[0].told).toBe(0);
    expect(
      (await query(at.workspace, "select 1 from tenant_audit where action='spending.told'")).length,
    ).toBe(2);
    // The round itself finds this business, and no job is left over for one that is closing.
    await scheduleCharges(Date.now() + 3_600_000);
    expect(await query(at.workspace, "select 1 from jobs where kind='charges.watch'")).toHaveLength(1);
  } finally {
    if (before === undefined) delete process.env.CRM_LOCAL_AUTH_MAIL_DIR;
    else process.env.CRM_LOCAL_AUTH_MAIL_DIR = before;
  }
});

test('PH-Q7 · paid follow-ups have their own switch, and replies never look at it', async () => {
  const at = await market('Switch shop', ['+201000000051']);
  await limits(at, { paidFollowups: false });
  await expect((await offer(at)).approve()).rejects.toMatchObject({ code: 'why_paidOff' });
  await limits(at);
  const sent = await offer(at);
  await sent.approve();
  await limits(at, { paidFollowups: false });
  await run(at);
  expect(await waiting(at)).toEqual([{ state: 'scheduled', reason: 'paidOff' }]);
  // A reply inside the chat goes out, with the switch still off.
  const [chat] = live.server.conversations.filter(({ account_id }) => account_id === at.account);
  await at.deliver((await at.says('Are you open?', {}, chat.contact)).event);
  await reply(at, 'Yes, come in');
  await now(at.workspace);
  await work();
  expect(live.sentTimes('Yes, come in')).toBe(1);
  // Turned on again, the broadcast goes on from where it was.
  await limits(at);
  await run(at);
  expect(await waiting(at)).toEqual([]);
  // A template that the price list calls free is not a paid follow-up.
  await price(at, 'EG', 'marketing', '0');
  await limits(at, { paidFollowups: false });
  await (await offer(at)).approve();
});

test('PH-Q6 · automatic replies written within seconds go as one message, and nothing a person sent is touched', async () => {
  const at = await shop('Joining shop');
  // Only a business that lets the agent answer alone sends what it wrote.
  await query(at.workspace, 'insert into ai_settings (workspace_id,drafts,automatic) values ($1,true,true)', [
    at.workspace,
  ]);
  await at.deliver((await at.says('Do you repair bikes?')).event);
  const { conversation } = await live.only(at);
  const answers = (text: string, byAi = false) =>
    scoped('', at.workspace, (tx) => queueReply(tx, at.workspace, conversation.id, text, { byAi }));
  const sent = () =>
    live.server.messages
      .filter(({ account_id, message_type }) => account_id === at.account && message_type === 'outgoing')
      .map(({ content }) => content);
  const leaves = async () => {
    // Each waits for the one before it, so several need several turns.
    for (let turn = 0; turn < 4; turn++) {
      await now(at.workspace);
      await work(1);
    }
  };
  const first = await answers('Yes, we repair bikes.');
  expect(await answers('It takes two days.')).toBe(first);
  // Nothing leaves before the wait is over.
  await work();
  expect(sent()).toEqual([]);
  await leaves();
  expect(sent()).toEqual(['Yes, we repair bikes.\n\nIt takes two days.']);
  await arrive(at);
  expect(await query(at.workspace, 'select 1 from message_charges')).toHaveLength(1);

  // What went out keeps its words, and so does one that has waited its few seconds.
  const second = await answers('We open at nine.');
  expect(second).not.toBe(first);
  await asOwner("update messages set created_at=created_at-interval '5 seconds' where id=$1", [second]);
  const third = await answers('We close at five.');
  expect(third).not.toBe(second);
  // The assistant's words and the standing reply have different authors, so they stay apart.
  expect(await answers('Bring the bike any day.', true)).not.toBe(third);
  await leaves();
  expect(sent()).toHaveLength(4);

  // A person's reply is never joined, whether it comes before or after.
  const { id: person } = await reply(at, 'I can collect it');
  const after = await answers('Thank you for writing.');
  expect(after).not.toBe(person);
  const { id: next } = await reply(at, 'See you at ten');
  expect(next).not.toBe(after);
  await leaves();
  expect(sent().slice(4)).toEqual(['I can collect it', 'Thank you for writing.', 'See you at ten']);
  for (const id of [person, second])
    await expect(
      query(at.workspace, "update messages set text='Something else' where id=$1", [id]),
    ).rejects.toThrow('only a waiting automatic reply may change');
});

test('PH-Q7 · with the switch off a planned message goes to a person, and a failed one is not paid for again', async () => {
  const at = await market('Planned shop', ['+201000000061']);
  const { conversation, templates } = await live.only(at);
  const [{ id }] = templates;
  await conversationConsent(at.owner.id, at.workspace, conversation.id, {
    purpose: 'sales-followup',
    status: 'opt-in',
    source: 'Asked for a reminder',
  });
  const plan = () =>
    actWorkspace(at.owner, at.workspace, {
      action: 'plan-message',
      conversation: conversation.id,
      due: new Date(Date.now() + 3_600_000).toISOString(),
      template: { id, values: { 1: 'Mona' } },
      request: crypto.randomUUID(),
    } as never);
  const planned = () =>
    query<{ state: string; reason: string | null; message_id: string | null }>(
      at.workspace,
      "select state,reason,message_id from outreach where workflow='manual' order by created_at",
    );
  await plan();
  await run(at);
  const [{ message_id: message }] = await planned();
  await query(at.workspace, "update messages set state='failed',failure='refused' where id=$1", [message]);
  Object.assign(live.server.messages.at(-1)!, { status: 'failed' });
  await limits(at, { paidFollowups: false });
  const again = () =>
    actWorkspace(at.owner, at.workspace, { action: 'delivery', message: message!, step: 'resend' } as never);
  await expect(again()).rejects.toMatchObject({ status: 409, code: 'why_paidOff' });
  await plan();
  await run(at);
  expect((await planned()).at(-1)).toMatchObject({ state: 'task', reason: 'paidOff', message_id: null });
  // A chat without a sale gets a task too: one for the refused message and one for this.
  const left = await query<{ owner_id: string; note: string }>(
    at.workspace,
    'select owner_id,note from tasks order by due_at',
  );
  expect(left).toMatchObject([
    { owner_id: at.owner.id, note: expect.stringContaining('was not delivered') },
    { owner_id: at.owner.id, note: expect.stringContaining('cost money are switched off') },
  ]);
  await limits(at);
  await again();
});

test('PH-Q7 · once a month managers are asked for the invoice, until it is settled', async () => {
  const at = await market('Reminded shop', ['+201000000071']);
  const day = cairoToday();
  const [year, monthNow, date] = day.split('-').map(Number);
  const last = new Date(Date.UTC(year, monthNow - 2, 10)).toISOString().slice(0, 10);
  const look = async () => {
    await asOwner(
      "insert into jobs (workspace_id,kind,subject) values ($1::uuid,'charges.watch',$1::text) on conflict do nothing",
      [at.workspace],
    );
    await withMail(async () => {
      for (let round = 0; round < 3; round++) await runJobs(handlers, 64);
    });
  };
  const asked = async () =>
    (
      await query<{ subject: string }>(
        at.workspace,
        "select subject from tenant_audit where action='spending.told'",
      )
    ).map(({ subject }) => subject);
  await counts(at, [{ day: last, country: 'EG', category: 'marketing' }]);
  await look();
  // Without a price list there is nothing to hold an invoice against.
  expect(await asked()).toEqual([]);
  await price(at, 'EG', 'marketing', '0.02', { startsOn: last });
  await look();
  await look();
  // A provider needs a few days to close its month.
  const due = date >= 3;
  expect(await asked()).toEqual(due ? [`invoice:${last.slice(0, 7)}-01`] : []);
  const notice = async () => (await readWorkspace(at.owner.id, at.workspace)).spending;
  expect(await notice()).toEqual(due ? { level: 0, invoice: last.slice(0, 7) } : null);
  const enter = async (channel: string) => {
    const { invoices } = (await actInvoices(
      at.owner.id,
      at.workspace,
      invoiceAction.parse({
        ...{ action: 'save', id: null, month: last.slice(0, 7), channel, currency: 'USD', reference: null },
        lines: [{ market: 'EG', category: 'marketing', quantity: 1, amount: '0.02' }],
      }),
    )) as Invoices;
    return invoices.find((invoice) => invoice.channel === channel)!.id;
  };
  const [{ id: first }] = await query<{ id: string }>(
    at.workspace,
    "select id from channels where kind='whatsapp'",
  );
  const own = await enter(first);
  await actInvoices(at.owner.id, at.workspace, { action: 'close', id: own });
  expect(await notice()).toBeNull();
  if (!due) return;
  // Another number has an invoice of its own, so the month is done only when that one is settled as well.
  const second = crypto.randomUUID();
  await asOwner(
    `insert into channels (workspace_id,id,integration_id,external_id,kind,name,address)
       select workspace_id,$2,integration_id,'second',kind,'Branch','+201000000072' from channels where id=$3 and workspace_id=$1`,
    [at.workspace, second, first],
  );
  // Replies the provider gives away stand on no invoice, so they ask for none.
  const asks = { level: 0, invoice: last.slice(0, 7) };
  const free = (freeReplies: number) =>
    sets(at, { action: 'allowance', month: last.slice(0, 7), freeReplies });
  await counts(at, [{ day: last, country: 'EG', category: 'service', more: { channel: second } }]);
  expect(await notice()).toEqual(asks);
  await free(1);
  expect(await notice()).toBeNull();
  await counts(at, [{ day: last, country: 'EG', category: 'marketing', more: { channel: second } }]);
  expect(await notice()).toEqual(asks);
  const branch = await enter(second);
  expect(await notice()).toEqual(asks);
  await actInvoices(at.owner.id, at.workspace, { action: 'close', id: branch });
  expect(await notice()).toBeNull();
});

test('PH-Q6 · whoever runs the service sees how much each business sends, and nothing else about it', async () => {
  const at = await shop('Counted for the service');
  await at.deliver((await at.says('Hello')).event);
  const today = cairoToday();
  await counts(at, [
    { day: today, country: 'EG', category: 'marketing', more: { followup: true } },
    { day: today, country: 'EG', category: 'service', more: { exempt: 'advert' } },
  ]);
  // Three whole months, so what is left of an older one is not shown as if it were all of it.
  const [year, month] = today.split('-').map(Number);
  const older = new Date(Date.UTC(year, month - 3, 0)).toISOString().slice(0, 10);
  await counts(at, [{ day: older, country: 'EG', category: 'marketing' }]);
  const boss = await operator('Service Runner');
  const seen = (await readPlans(boss.id)).messages.filter(
    ({ workspace_id }) => workspace_id === at.workspace,
  );
  expect(seen).toEqual([
    {
      workspace_id: at.workspace,
      name: 'Counted for the service',
      month: today.slice(0, 7),
      messages: 2,
      followups: 1,
      exempt: 1,
    },
  ]);
  expect((await readPlans(at.owner.id)).messages).toEqual([]);
});
