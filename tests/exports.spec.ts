import { expect, test } from '@playwright/test';
import { act, sell, shop, type Shop } from './commerce';
import { asOwner, person, takesTurns, type User } from './people';
import { openWorkbook, values } from './workbook';
import { parse } from 'csv-parse/sync';
import { cell, tableIn, unquoted } from '../src/csv';
import { actExports, buildExport, expireExport, exportAction, openExport, readExports } from '../src/exports';
import { runJobs } from '../src/jobs';
import { campaignReport } from '../src/reports/campaigns';
import { reportFilters } from '../src/reports/filters';
import { lossReport } from '../src/reports/losses';
import { overview } from '../src/reports/overview';
import { recordFilters, reportRecords } from '../src/reports/records';
import { actSpend, spendAction, type SpendPreview } from '../src/reports/spend';
import { stalledReport } from '../src/reports/stalled';
import { readSales, readSalesFilters } from '../src/sales';
import { csvFile, type PageFile, type Report } from '../src/sheets';
import { workbook } from '../src/xlsx';
import { ar, en } from '../app/language';

takesTurns(test);

const days = (count: number) => new Date(Date.now() - count * 86_400_000);
const date = (count: number) => days(count).toISOString().slice(0, 10);
const range = { from: date(60), through: date(0) };
const arabicName = 'سارة عبد الرحمن';

const ask = async (user: User, workspace: string, data: object) =>
  (await actExports(user.id, workspace, exportAction.parse({ action: 'request', ...data }))).id;
const build = () => runJobs({ 'export.build': buildExport, 'export.expire': expireExport });
const open = async (user: User, workspace: string, id: string) => openExport(user.id, workspace, id);
const made = async (user: User, workspace: string, data: object) => {
  const id = await ask(user, workspace, data);
  await build();
  return open(user, workspace, id);
};
const book = async (user: User, workspace: string, data: object) =>
  openWorkbook((await made(user, workspace, { ...data, format: 'xlsx' })).bytes);
/** The cells of one sheet by the words above them. */
const table = (rows: (string | number | null)[][]) =>
  rows.slice(1).map((row) => Object.fromEntries(rows[0].map((name, place) => [name, row[place] ?? null])));

async function item(business: Shop, sku: string, amount: number) {
  await act(business.owner, business.id, { action: 'product', sku, name: sku, amount });
  const [row] = await business.query<{ id: string }>('select id from products where sku=$1', [sku]);
  return row.id;
}
async function customer(business: Shop, name: string, team: string | null = null) {
  const [contact, conversation] = [crypto.randomUUID(), crypto.randomUUID()];
  await asOwner('insert into contacts (workspace_id,id,name,created_at) values ($1,$2,$3,$4)', [
    business.id,
    contact,
    name,
    days(9),
  ]);
  await asOwner(
    `insert into conversations (workspace_id,id,contact_id,channel,created_at,team_id) values ($1,$2,$3,'Demo inbox',$4,$5)`,
    [business.id, conversation, contact, days(9), team],
  );
  return { contact, conversation };
}
async function sold(
  business: Shop,
  conversation: string,
  product: string,
  {
    by = business.owner,
    currency = 'GBP',
    refund = 0,
  }: { by?: User; currency?: string; refund?: number } = {},
) {
  const { id: deal } = await act(by, business.id, { action: 'opportunity', conversation, name: 'Paid deal' });
  const quote = await act(by, business.id, { action: 'quote', opportunity: deal, product });
  await asOwner('update quotes set currency=$2 where id=$1', [quote.id, currency]);
  await asOwner("update orders set sent_at=now()-interval '1 minute' where ref=$1", [quote.ref]);
  const paid = { ref: quote.ref, orderId: `order-${quote.ref}`, currency };
  expect(await business.event({ event: 'payment', amount: quote.offer.amount, ...paid })).toBe('applied');
  if (refund)
    expect(
      await business.event({ event: 'refund', refundId: `r-${quote.ref}`, amount: refund, ...paid }),
    ).toBe('applied');
  await asOwner('update opportunities set sales_owner=$2 where id=$1', [deal, by.id]);
  await asOwner('update orders set settled_at=$2 where ref=$1', [quote.ref, days(2)]);
  return deal as string;
}
async function lost(business: Shop, conversation: string, name: string, reason: string, by = business.owner) {
  const { id } = await act(by, business.id, { action: 'opportunity', conversation, name });
  await act(by, business.id, { action: 'stage', opportunity: id, stage: 'Lost', reason });
  return id as string;
}

const risky = [
  '=1+1',
  '+44 7700',
  '-2',
  '@SUM(A1)',
  '\t=1',
  ' =cmd|x',
  '＝1+1',
  'Bikes;=1+1',
  'two\n=lines',
  '\r=1',
];
const report = (rows: string[], locale: 'en' | 'ar' = 'en'): Report => ({
  business: { id: crypto.randomUUID(), name: '=Business()', logo: null },
  title: 'List',
  locale,
  zone: 'Asia/Riyadh',
  names: [['Business', '=Business()']],
  about: [['Channel', '@SUM(A1)']],
  sheets: [
    {
      title: 'A/B: [list]',
      columns: [
        { key: 'name', label: '=Label()' },
        { key: 'net', label: 'Net' },
        { key: 'at', label: 'At' },
        { key: 'share', label: 'Share' },
      ],
      rows: rows.map((text) => [
        text,
        { money: 123_456, currency: 'KWD' },
        { at: '2026-03-09T22:30:00.000Z' },
        { share: [1, 8] },
      ]),
      totals: [['Total', { money: 123_456 * rows.length, currency: 'KWD' }, null, null]],
    },
  ],
});

test('PH-R10 · no text of a file runs as a formula, in CSV or in a workbook, and each comes back as it was', () => {
  const csv = csvFile(report(risky)).toString('utf8');
  const rows: string[][] = parse(tableIn(csv).text, { relax_column_count: true });
  for (const [index, text] of risky.entries()) {
    const written = rows[index + 1][0];
    // Neither the cell nor what follows a semicolon, a tab or a new line in it may start like a formula.
    for (const part of written.split(/[;\t\r\n]/)) expect(part.trim()).not.toMatch(/^[=+@＝-]/u);
    expect(unquoted(written)).toBe(text);
  }
  expect(csv).toContain("Business,'=Business()");
  // A number stays one, also below zero, and an ordinary text is not touched.
  expect(cell(-5)).toBe('-5');
  expect(cell(arabicName)).toBe(arabicName);

  const { sheets, files } = openWorkbook(workbook(report(risky)));
  expect(Object.values(files).join('')).not.toMatch(/<f[ >]/);
  const cells = sheets[1].rows.slice(1, -1).map((row) => row[0]);
  // A text that starts with a carriage return loses only what XML turns into a plain new line.
  expect(cells.map(({ value }) => String(value).replace(/\r/g, ''))).toEqual(
    risky.map((text) => text.replace(/\r/g, '')),
  );
  expect(cells.every(({ format, formula }) => format === '49' && !formula)).toBe(true);
  expect(sheets[1].rows[0][0]).toMatchObject({ value: '=Label()', formula: false });
});

test('PH-R10 · a workbook keeps numbers, money and dates as such, and a sheet in Arabic reads from the right', () => {
  const { sheets } = openWorkbook(workbook(report([arabicName, 'Two'], 'ar')));
  expect(sheets.map(({ name }) => name)).toEqual(['عن هذا الملف', 'A B   list']);
  expect(sheets.every(({ rightToLeft }) => rightToLeft)).toBe(true);
  const [, first, , total] = sheets[1].rows;
  expect(first[0].value).toBe(arabicName);
  // Three digits after the point, because that is how this currency is counted.
  expect(first[1]).toMatchObject({ value: 123.456, format: '#,##0.000\\ [$KWD]' });
  // Half past ten in the evening in London is half past one the next morning there.
  expect(new Date((Number(first[2].value) - 25_569) * 86_400_000).toISOString().slice(0, 16)).toBe(
    '2026-03-10T01:30',
  );
  expect(first[2].format).toContain('yyyy');
  expect(first[3]).toMatchObject({ value: 0.125, format: '0.0%' });
  expect(total[1].value).toBe(246.912);
  expect(openWorkbook(workbook(report(['One']))).sheets.some(({ rightToLeft }) => rightToLeft)).toBe(false);
});

test('PH-R10 · a list of a hundred thousand rows is written in good time', () => {
  const rows = Array.from({ length: 100_000 }, (_, index) => `${arabicName} ${index}`);
  const started = performance.now();
  const bytes = workbook(report(rows));
  // Far above what it takes, so that only a mistake of another order of size fails here.
  expect(performance.now() - started).toBeLessThan(60_000);
  expect(bytes.byteLength).toBeLessThan(25 * 1024 * 1024);
});

test('PH-R10 · a sales file says who made it, when and from what, and its totals are those of the report', async () => {
  const owner = await person('Olive Owner');
  const business = await shop(owner, 'Bicycle shop', 'retail');
  const [bike, dirhams] = [await item(business, 'BIKE', 19_999), await item(business, 'HELMET', 5050)];
  const { conversation, contact } = await customer(business, arabicName);
  await sold(business, conversation, bike, { refund: 999 });
  await sold(business, business.conversation, bike);
  await sold(business, conversation, dirhams, { currency: 'AED' });
  const screen = await overview(owner.id, business.id, reportFilters(new URLSearchParams(range)));

  const file = await book(owner, business.id, { kind: 'sales', filters: range, locale: 'en' });
  const about = Object.fromEntries(values(file.sheets[0].rows).slice(1));
  expect(about).toMatchObject({
    [en.business]: 'Bicycle shop',
    [en.fileReport]: en.fileSales,
    [en.customerZone]: 'UTC',
    [en.fileExportedBy]: 'Olive Owner',
    [en.fileRowCount]: '3',
  });
  expect(about[en.repPeriod]).toContain(String(new Date().getUTCFullYear()));
  expect(about[en.fileExportedAt]).toBeTruthy();
  const rows = table(values(file.sheets[1].rows));
  const totals = rows.filter((row) => row[en.fileOrder] === en.payTotal);
  // One line for each currency, equal to the sums on the screen to the last penny.
  expect(totals.map((row) => [row[en.currency], row[en.repGross], row[en.repRefunded], row[en.net]])).toEqual(
    screen.receipts.map(({ currency, grossMinor, refundsMinor, netMinor }) => [
      currency,
      Number(grossMinor) / 100,
      Number(refundsMinor) / 100,
      Number(netMinor) / 100,
    ]),
  );
  expect(totals).toHaveLength(2);
  expect(rows.filter((row) => row[en.fileCustomer] === arabicName)).toHaveLength(2);
  expect(rows[0][en.fileKind]).toBe(en.fileFirstSale);

  // The CSV file has the same totals above its table, and the table is the last thing in it.
  const { bytes, name } = await made(owner, business.id, { kind: 'sales', filters: range });
  expect(name).toBe('sales.csv');
  const csv = Buffer.from(bytes).toString('utf8');
  expect(csv).toMatch(/^\uFEFFAbout this file\r\n/);
  expect(csv).toContain(`${en.payTotal} · ${en.net},50.50,AED`);
  expect(csv).toContain(`${en.payTotal} · ${en.net},389.99,GBP`);
  const read: Record<string, string>[] = parse(tableIn(csv).text, { columns: true });
  expect(read).toHaveLength(3);
  expect(read.map(({ net }) => Number(net)).reduce((sum, net) => sum + net, 0)).toBeCloseTo(440.49);
  expect(read.some(({ customer: name }) => name === arabicName)).toBe(true);

  // The customer list in Arabic, with the money of each currency in a column of numbers.
  const people = await book(owner, business.id, { kind: 'customers', locale: 'ar' });
  // Searching narrows the file as it narrows the list.
  const found = await book(owner, business.id, { kind: 'customers', filters: { q: 'سارة' } });
  expect(table(values(found.sheets[1].rows)).map((row) => row[en.name])).toEqual([arabicName, null]);
  expect(values(found.sheets[0].rows)).toContainEqual([en.testSearch, 'سارة']);
  expect(people.sheets.every(({ rightToLeft }) => rightToLeft)).toBe(true);
  const sara = table(values(people.sheets[1].rows)).find((row) => row[ar.fileCustomerId] === contact)!;
  expect(sara[ar.name]).toBe(arabicName);
  expect(sara[ar.fileNetIn.replace('{currency}', 'GBP')]).toBe(190);
  expect(sara[ar.fileNetIn.replace('{currency}', 'AED')]).toBe(50.5);
});

test('PH-R10 · every report leaves as a file with the figures of its screen', async () => {
  const owner = await person('Olive Owner');
  const business = await shop(owner, 'Bicycle shop', 'retail');
  const bike = await item(business, 'BIKE', 20_000);
  const { conversation } = await customer(business, arabicName);
  await asOwner(
    `insert into touches (workspace_id,conversation_id,source,medium,campaign,evidence,occurred_at)
     values ($1,$2,'instagram','cpc','Spring','link',$3)`,
    [business.id, conversation, days(8)],
  );
  await sold(business, conversation, bike, { refund: 1000 });
  await lost(business, conversation, 'Second bike', 'price');
  await lost(business, business.conversation, 'Child seat', 'timing');
  await business.deal('Open deal');
  const costs = {
    csv: `source,campaign,date,amount,currency
Instagram,Spring,${date(3)},50,GBP`,
  };
  const { revision } = (await actSpend(
    owner.id,
    business.id,
    spendAction.parse({ action: 'preview', ...costs }),
  )) as SpendPreview;
  await actSpend(owner.id, business.id, spendAction.parse({ action: 'commit', ...costs, revision }));
  const filters = reportFilters(new URLSearchParams({ ...range, compare: 'previous' }));
  const query = { ...range, compare: 'previous' };
  const [whole, adverts, stalled, losses] = [
    await overview(owner.id, business.id, filters),
    await campaignReport(owner.id, business.id, filters),
    await stalledReport(owner.id, business.id, filters),
    await lossReport(owner.id, business.id, filters),
  ];

  const figures = await book(owner, business.id, { kind: 'overview', filters: query });
  const byName = Object.fromEntries(
    table(values(figures.sheets[1].rows)).map((row) => [row[en.fileFigure], row[en.fileValue]]),
  );
  expect(byName).toMatchObject({
    [en.newEnquiries]: whole.enquiries,
    [en.repPaidOrders]: 1,
    [en.net]: whole.combined.netMinor / 100,
    [en.repOpportunities]: whole.conversion.opportunities,
    [en.repQualified]: whole.conversion.qualified,
    [en.recConverted]: whole.conversion.converted,
  });
  const activity = values(figures.sheets.find(({ name }) => name === en.repActivity)!.rows);
  expect(activity.at(-1)!.slice(1)).toEqual(
    (['enquiries', 'opportunities', 'settledOrders', 'followupsDue'] as const).map((key) =>
      whole.buckets.reduce((sum, bucket) => sum + bucket[key], 0),
    ),
  );
  expect(Object.fromEntries(values(figures.sheets[0].rows).slice(1))).toHaveProperty([en.fileComparedWith]);

  const people = await book(owner, business.id, { kind: 'staff', filters: range });
  const everyone = table(values(people.sheets[1].rows)).at(-1)!;
  expect(everyone).toMatchObject({
    [en.repPerson]: en.repEveryone,
    [en.net]: whole.combined.netMinor / 100,
    [en.repQualified]: whole.conversion.qualified,
  });

  const spring = table(
    values((await book(owner, business.id, { kind: 'campaigns', filters: range })).sheets[1].rows),
  );
  const campaign = adverts.campaigns.find(({ name }) => name === 'Spring')!;
  expect(spring.find((row) => row[en.repCampaign] === 'Spring')).toMatchObject({
    [en.net]: campaign.receipts.netMinor / 100,
    [en.fileCostIn.replace('{currency}', 'GBP')]: 50,
    [en.repReturnTimes]: Math.round(campaign.ratio! * 100) / 100,
  });

  const waiting = values((await book(owner, business.id, { kind: 'stalled', filters: {} })).sheets[1].rows);
  expect(waiting.at(-1)!.slice(-2)).toEqual([
    stalled.rows.reduce((sum, { deals }) => sum + deals, 0),
    stalled.rows.reduce((sum, { idle }) => sum + idle, 0),
  ]);

  const gone = await book(owner, business.id, { kind: 'losses', filters: query });
  const total = losses.rows.reduce((sum, row) => sum + row.lost, 0);
  expect(values(gone.sheets[1].rows).at(-1)!.slice(0, 2)).toEqual([en.payTotal, total]);
  // Every way to divide them comes to the same number, and the list behind them has that many lines.
  for (const sheet of gone.sheets.slice(2, -1)) expect(values(sheet.rows).at(-1)![1]).toBe(total);
  expect(gone.sheets.at(-1)!.rows).toHaveLength(total + 1);

  const rows = await reportRecords(
    owner.id,
    business.id,
    recordFilters.parse({ ...range, measure: 'orders' }),
  );
  const list = table(
    values(
      (await book(owner, business.id, { kind: 'records', filters: { ...range, measure: 'orders' } }))
        .sheets[1].rows,
    ),
  );
  expect(list.at(-1)![en.net]).toBe(
    rows.rows.reduce((sum, row) => sum + row.amount! - row.refunded!, 0) / 100,
  );
  expect(list[0][en.fileCustomer]).toBe(arabicName);

  const month = await book(owner, business.id, { kind: 'targets', filters: {} });
  expect(values(month.sheets[1].rows).at(-1)![0]).toBe(en.targetBusiness);
});

test('PH-B05b · the deals of the Sales page leave as a list, narrowed as on the screen', async () => {
  const owner = await person('Olive Owner');
  const business = await shop(owner, 'Bicycle shop', 'retail');
  const bike = await item(business, 'BIKE', 20_000);
  const { conversation } = await customer(business, arabicName);
  await sold(business, conversation, bike, { refund: 500 });
  await business.deal('Still talking');
  const screen = await readSales(owner.id, business.id, readSalesFilters(new URLSearchParams()));
  const all = await book(owner, business.id, { kind: 'deals', filters: {} });
  const rows = table(values(all.sheets[1].rows));
  expect(rows.slice(0, -1).map((row) => row[en.deal])).toEqual(screen.rows.map(({ name }) => name));
  expect(rows.at(-1)![en.filePaidIn.replace('{currency}', 'GBP')]).toBe(
    screen.rows.flatMap(({ paid }) => paid).reduce((sum, { amount }) => sum + amount, 0) / 100,
  );
  const money = table(values(all.sheets[2].rows));
  expect(money).toMatchObject(
    screen.money.map(({ currency, gross, refunds }) => ({
      [en.currency]: currency,
      [en.repGross]: gross / 100,
      [en.net]: (gross - refunds) / 100,
    })),
  );
  const open = await book(owner, business.id, { kind: 'deals', filters: { stage: 'Paid', owner: owner.id } });
  expect(table(values(open.sheets[1].rows)).slice(0, -1)).toHaveLength(1);
  expect(Object.fromEntries(values(open.sheets[0].rows).slice(1))).toMatchObject({
    [en.dealOwner]: 'Olive Owner',
  });
});

test('PH-B05b · the lost deals leave as a list with item, source, campaign and the stage they were lost from', async () => {
  const owner = await person('Olive Owner');
  const business = await shop(owner, 'Bicycle shop', 'retail');
  const { conversation } = await customer(business, arabicName);
  await asOwner(
    `insert into touches (workspace_id,conversation_id,source,medium,campaign,evidence,occurred_at)
     values ($1,$2,'instagram','cpc','Spring','link',$3)`,
    [business.id, conversation, days(8)],
  );
  await lost(business, conversation, 'City bike', 'price');
  await lost(business, business.conversation, 'Child seat', 'timing');
  const filters = { ...range, measure: 'lost' };
  const screen = await reportRecords(owner.id, business.id, recordFilters.parse(filters));
  expect(screen.rows.find(({ label }) => label === 'City bike')).toMatchObject({
    reason: 'price',
    lost: { campaign: 'Spring', journey: 'instagram', reopened: false, recovered: false },
  });
  const file = await book(owner, business.id, { kind: 'records', filters });
  const rows = table(values(file.sheets[1].rows));
  expect(rows).toHaveLength(screen.total);
  expect(rows.find((row) => row[en.fileAbout] === 'City bike')).toMatchObject({
    [en.fileCustomer]: arabicName,
    [en.lossReason]: en.lossPrice,
    [en.repSource]: en.jInstagram,
    [en.repCampaign]: 'Spring',
    [en.fileReopened]: en.fileNo,
  });
  const narrowed = await book(owner, business.id, {
    kind: 'records',
    filters: { ...filters, reason: 'timing' },
    locale: 'ar',
  });
  expect(narrowed.sheets[1].rows).toHaveLength(2);
  expect(Object.fromEntries(values(narrowed.sheets[0].rows).slice(1))).toMatchObject({
    [ar.lossReason]: ar.lossTiming,
  });
});

test('PH-R10 · a file stays inside what its reader may see, whatever the format', async () => {
  const [owner, sam, kit, lead, books] = await Promise.all(
    ['Olive Owner', 'Sam Rep', 'Kit Rep', 'Lee Lead', 'Finn Finance'].map(person),
  );
  const business = await shop(owner, 'Bicycle shop', 'retail');
  for (const [user, role] of [
    [sam, 'agent'],
    [kit, 'agent'],
    [lead, 'manager'],
    [books, 'finance'],
  ] as const)
    await business.join(user, role);
  const [north, south] = [crypto.randomUUID(), crypto.randomUUID()];
  for (const [id, name, people] of [
    [north, 'North', [sam, lead]],
    [south, 'South', [kit]],
  ] as const) {
    await asOwner('insert into teams (workspace_id,id,name) values ($1,$2,$3)', [business.id, id, name]);
    for (const one of people)
      await asOwner('insert into team_members (workspace_id,team_id,user_id) values ($1,$2,$3)', [
        business.id,
        id,
        one.id,
      ]);
  }
  await asOwner("update memberships set scope='teams' where workspace_id=$1 and user_id=$2", [
    business.id,
    lead.id,
  ]);
  const near = await customer(business, 'Near Customer', north);
  const far = await customer(business, 'Far Customer', south);
  await lost(business, near.conversation, 'Near deal', 'price');
  await lost(business, far.conversation, 'Far deal', 'price');
  const text = (file: Awaited<ReturnType<typeof book>>) => Object.values(file.files).join('');
  for (const [kind, filters] of [
    ['customers', {}],
    ['deals', {}],
    ['losses', range],
    ['records', { ...range, measure: 'lost' }],
  ] as const) {
    const held = text(await book(lead, business.id, { kind, filters }));
    expect(held, kind).toContain('Near');
    expect(held, kind).not.toContain('Far');
  }
  // A team they are not in keeps its name to itself, also as a filter.
  const elsewhere = text(await book(lead, business.id, { kind: 'customers', filters: { team: south } }));
  expect(elsewhere).toContain(en.repGone);
  expect(elsewhere).not.toContain('South');

  // Finance reads the deals without the names of customers, and no report of the whole.
  const money = text(await book(books, business.id, { kind: 'deals', filters: {} }));
  expect(money).toContain('Near deal');
  expect(money).not.toContain('Near Customer');
  const denied = { status: 403 };
  for (const kind of ['overview', 'customers', 'losses', 'campaigns', 'stalled', 'records'] as const)
    await expect(
      ask(books, business.id, { kind, filters: kind === 'records' ? { measure: 'lost' } : {} }),
    ).rejects.toMatchObject(denied);
  // Without the permission there is no file in any format.
  for (const kind of ['deals', 'sales', 'targets'] as const)
    for (const format of ['csv', 'xlsx', 'page'] as const)
      await expect(ask(sam, business.id, { kind, format })).rejects.toMatchObject(denied);
  // A filter that the screen would refuse is refused here as well.
  expect(exportAction.safeParse({ action: 'request', kind: 'sales', filters: { owner: 'x' } }).success).toBe(
    false,
  );
  expect(exportAction.safeParse({ action: 'request', kind: 'records', filters: {} }).success).toBe(false);
});

test('PH-R10 · a page to print holds the name, the filters and the totals, and says when a list is too long for paper', async () => {
  const owner = await person('Olive Owner');
  const business = await shop(owner, 'Bicycle shop', 'retail');
  const { conversation } = await customer(business, arabicName);
  await sold(business, conversation, await item(business, 'BIKE', 20_000));
  const file = await made(owner, business.id, {
    kind: 'sales',
    filters: { ...range, channel: 'Demo inbox' },
    format: 'page',
    locale: 'ar',
  });
  expect(file).toMatchObject({ name: 'sales.json', type: 'application/json; charset=utf-8' });
  const page = JSON.parse(Buffer.from(file.bytes).toString('utf8')) as PageFile;
  expect(page).toMatchObject({ title: ar.fileSales, locale: 'ar', business: { name: 'Bicycle shop' } });
  expect(page.about).toContainEqual([ar.channel, ar.original]);
  const [sheet] = page.sheets;
  expect(sheet.more).toBe(true);
  expect(sheet.columns.map(({ key }) => key)).not.toContain('reference');
  const net = sheet.columns.findIndex(({ key }) => key === 'net');
  expect(sheet.totals![0][net]).toEqual({ money: 20_000, currency: 'GBP' });
  expect(sheet.rows[0]).toContain(arabicName);

  const people = await made(owner, business.id, { kind: 'customers', format: 'page' });
  const { sheets } = JSON.parse(Buffer.from(people.bytes).toString('utf8')) as PageFile;
  // The number that programs know a customer by is left off, and the sums still say what they are.
  expect(sheets[0].columns[0].key).toBe('name');
  expect(sheets[0].totals![0][0]).toBe(en.payTotal);

  await asOwner(
    `insert into contacts (workspace_id,id,name) select $1,gen_random_uuid(),'Customer '||n from generate_series(1,5001) n`,
    [business.id],
  );
  await asOwner(
    `insert into conversations (workspace_id,id,contact_id,channel) select workspace_id,gen_random_uuid(),id,'Demo inbox'
     from contacts n where workspace_id=$1 and not exists (select 1 from conversations c where c.contact_id=n.id)`,
    [business.id],
  );
  const long = await ask(owner, business.id, { kind: 'customers', format: 'page' });
  const sheetId = await ask(owner, business.id, { kind: 'customers', format: 'xlsx' });
  await build();
  const { rows } = await readExports(owner.id, business.id);
  expect(rows.find(({ id }) => id === long)).toMatchObject({ state: 'failed', failure: 'tooLong' });
  expect(rows.find(({ id }) => id === sheetId)).toMatchObject({ state: 'ready', failure: null });
});
