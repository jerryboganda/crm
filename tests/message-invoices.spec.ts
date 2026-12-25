import { expect, test } from '@playwright/test';
import { cairoToday, type LiveShop, liveShops } from './live-shop';
import { paidShops } from './paid-shop';
import { asOwner, person, takesTurns } from './people';
import { ar, en } from '../app/language';
import { amountFrom, categories, categoryFrom, quantityFrom } from '../src/charges/markets';
import {
  actInvoices,
  invoiceAction,
  type Invoices,
  type InvoiceSheet,
  readInvoices,
} from '../src/charges/invoices';

takesTurns(test);
const live = liveShops(test);
const { shop, query, colleague } = live;
const { counts, price } = paidShops(live);

const look = (at: LiveShop, by = at.owner, month?: string) => readInvoices(by.id, at.workspace, { month });
const does = async (at: LiveShop, data: object, by = at.owner) =>
  (await actInvoices(by.id, at.workspace, invoiceAction.parse(data))) as Invoices;
const uploads = async (at: LiveShop, data: object) =>
  (await actInvoices(
    at.owner.id,
    at.workspace,
    invoiceAction.parse({ action: 'upload', id: null, ...march, ...data }),
  )) as InvoiceSheet;
const march = { month: '2026-03', channel: null, currency: 'USD', reference: 'INV-7' };
const line = (market: string, category: string, quantity: number, amount: string) => ({
  market,
  category,
  quantity,
  amount,
});
const many = (count: number, row: { day: string; country: string | null; category: string; more?: object }) =>
  Array.from({ length: count }, () => row);

/** March with offers to two countries, one of them without a price of its own, and a few free answers. */
async function busy(name: string) {
  const at = await shop(name);
  await at.deliver((await at.says('Hello')).event);
  await price(at, '*', 'marketing', '0.05');
  await price(at, 'EG', 'marketing', '0.02');
  await price(at, 'EG', 'utility', '0.004');
  await counts(at, [
    ...many(5, { day: '2026-03-10', country: 'EG', category: 'marketing' }),
    ...many(2, { day: '2026-03-11', country: 'EG', category: 'marketing', more: { exempt: 'advert' } }),
    ...many(3, { day: '2026-03-12', country: 'DZ', category: 'marketing' }),
    ...many(4, { day: '2026-03-31', country: 'EG', category: 'utility' }),
  ]);
  return at;
}

test('PH-Q7 · invoice figures are read as they are written, and a doubtful one is refused', () => {
  expect(['1,204.50', '$0.07', '12 USD', '٣٫٥', '0', '1.204,50', '1,20', '-3', 'x'].map(amountFrom)).toEqual([
    1_204_500_000,
    70_000,
    12_000_000,
    3_500_000,
    0,
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
  expect(['1,204', '٧', '3.5', '', '-1'].map(quantityFrom)).toEqual([
    1204,
    7,
    undefined,
    undefined,
    undefined,
  ]);
  expect(
    ['Marketing Lite', 'UTILITY', 'authentication_international', 'Service', 'التسويق', 'Phone calls'].map(
      categoryFrom,
    ),
  ).toEqual(['marketing', 'utility', 'authentication', 'service', 'marketing', undefined]);
  // The word for a service message is one letter away from the word this app uses for utility.
  expect(['خدمة', 'الخدمة', 'خدمات'].map(categoryFrom)).toEqual(['service', 'service', 'utility']);
  for (const words of [en, ar])
    for (const category of categories) expect(categoryFrom(words[`kind_${category}`])).toBe(category);
});

test('PH-Q7 · an invoice is compared line by line, each country under the line that covers it', async () => {
  const at = await busy('Invoice shop');
  expect((await look(at, at.owner, '2026-03')).counted).toEqual([
    expect.objectContaining({ market: 'EG', category: 'marketing', count: 5 }),
    expect.objectContaining({ market: 'EG', category: 'utility', count: 4 }),
    expect.objectContaining({ market: 'DZ', category: 'marketing', count: 3 }),
  ]);
  const seen = await does(at, {
    action: 'save',
    id: null,
    ...march,
    lines: [
      line('EG', 'marketing', 7, '0.14'),
      line('africa', 'marketing', 3, '0.15'),
      line('EG', 'service', 2, '0.01'),
    ],
  });
  const [invoice] = seen.invoices;
  const about = (market: string, category: string) =>
    invoice.lines.find((one) => one.market === market && one.category === category)!;
  // Two that the provider charged for were free here, and the hint says how many.
  expect(about('EG', 'marketing')).toMatchObject({
    ...{ quantity: 7, counted: 5, amount: 140_000, expected: 100_000, differs: true },
    hints: { free: 2, unpriced: 0 },
  });
  // Algeria has no line of its own, so it stands under its group and agrees.
  expect(about('africa', 'marketing')).toMatchObject({ counted: 3, expected: 150_000, differs: false });
  expect(about('EG', 'service')).toMatchObject({ quantity: 2, counted: 0, differs: true });
  // Counted here and missing from the invoice, on the last evening of the month.
  expect(about('EG', 'utility')).toMatchObject({
    ...{ quantity: 0, counted: 4, expected: 16_000, differs: true },
    hints: { edge: 4 },
  });
  expect(invoice).toMatchObject({ reference: 'INV-7', closedAt: null });
});

test('PH-Q7 · a month is settled only when every difference has a reason, and then stays as it was read', async () => {
  const at = await busy('Settled shop');
  const lead = await colleague(at, 'Invoice Lead', 'manager');
  const first = await does(at, {
    action: 'save',
    id: null,
    ...march,
    lines: [line('EG', 'marketing', 7, '0.14'), line('*', 'marketing', 3, '0.15')],
  });
  const { id } = first.invoices[0];
  await expect(does(at, { action: 'close', id })).rejects.toMatchObject({ code: 'invoiceUnexplained' });
  const explain = (market: string, category: string, note: string | null, by = at.owner) =>
    does(at, { action: 'explain', id, market, category, note }, by);
  await explain('EG', 'marketing', 'Two were answers to an advert. Asked for them back.', lead);
  await expect(does(at, { action: 'close', id })).rejects.toMatchObject({ code: 'invoiceUnexplained' });
  await expect(explain('FR', 'marketing', 'Nothing here')).rejects.toMatchObject({ code: 'missing' });
  await explain('EG', 'utility', 'Late');
  await explain('EG', 'utility', null);
  expect((await look(at, at.owner, '2026-03')).invoices[0].lines).toHaveLength(3);
  await explain('EG', 'utility', 'On the invoice of April');
  const closed = (await does(at, { action: 'close', id }, lead)).invoices[0];
  expect(closed).toMatchObject({ closedBy: 'Invoice Lead' });
  // A price that is corrected afterwards leaves the settled month alone.
  await price(at, 'EG', 'marketing', '0.09');
  const kept = (await look(at, at.owner, '2026-03')).invoices[0];
  expect(
    kept.lines.find(({ category, market }) => category === 'marketing' && market === 'EG'),
  ).toMatchObject({
    ...{ counted: 5, expected: 100_000, notedBy: 'Invoice Lead' },
    note: 'Two were answers to an advert. Asked for them back.',
  });
  for (const action of ['close', 'remove'])
    await expect(does(at, { action, id })).rejects.toMatchObject({ code: 'invoiceClosed' });
  await expect(
    does(at, { action: 'save', id, ...march, lines: [line('EG', 'marketing', 5, '0.10')] }),
  ).rejects.toMatchObject({ code: 'invoiceClosed' });

  await does(at, { action: 'reopen', id });
  // A corrected line needs its reason again, and an unchanged one keeps it.
  const again = await does(at, {
    action: 'save',
    id,
    ...march,
    lines: [line('EG', 'marketing', 6, '0.12'), line('*', 'marketing', 3, '0.15')],
  });
  const notes = Object.fromEntries(
    again.invoices[0].lines.map(({ market, category, note }) => [`${market} ${category}`, note]),
  );
  expect(notes).toEqual({
    'EG marketing': null,
    '* marketing': null,
    'EG utility': 'On the invoice of April',
  });
  expect((await does(at, { action: 'remove', id })).invoices).toEqual([]);
  expect(await query(at.workspace, 'select 1 from message_invoice_lines')).toEqual([]);
  const log = await query<{ action: string }>(
    at.workspace,
    "select action from tenant_audit where action like 'invoice.%' group by 1 order by 1",
  );
  // A person's own words stand in the log as a note, and never among the figures.
  expect(
    await query(
      at.workspace,
      "select detail from tenant_audit where action='invoice.explained' and detail->>'note' like 'Two were%'",
    ),
  ).toEqual([
    {
      detail: {
        after: { market: 'EG', category: 'marketing' },
        note: 'Two were answers to an advert. Asked for them back.',
      },
    },
  ]);
  expect(log.map(({ action }) => action)).toEqual([
    'invoice.closed',
    'invoice.explained',
    'invoice.removed',
    'invoice.reopened',
    'invoice.saved',
  ]);
});

test('PH-Q7 · an uploaded invoice is checked first, and lines about the same thing are added up', async () => {
  const at = await busy('Upload shop');
  const csv = [
    'Country,Type,Messages,Cost',
    'Egypt,Marketing,"1,004",$20.08',
    'Egypt,Marketing Lite,1,0.02',
    'Rest of Africa,marketing,3,0.15',
  ].join('\n');
  expect(await uploads(at, { csv, save: true })).toMatchObject({
    status: 'invalid',
    issues: [{ code: 'mapping' }],
  });
  const mapping = { market: 'Country', category: 'Type', quantity: 'Messages', amount: 'Cost' };
  const seen = await uploads(at, { csv, mapping, save: false });
  expect(seen).toMatchObject({ status: 'ready', total: 2, quantity: 1008, amount: 20_250_000 });
  expect(seen.lines[0]).toEqual({ market: 'EG', category: 'marketing', quantity: 1005, amount: 20_100_000 });
  expect((await look(at, at.owner, '2026-03')).invoices).toEqual([]);
  expect(await uploads(at, { csv, mapping, save: true })).toMatchObject({ status: 'saved' });
  const [invoice] = (await look(at, at.owner, '2026-03')).invoices;
  expect(invoice.lines.find(({ market }) => market === 'EG')).toMatchObject({ quantity: 1005, counted: 5 });
  const bad = await uploads(at, {
    csv: 'market,category,quantity,amount,currency\nEG,marketing,2.5,1,EUR\nNowhere,calls,1,1,USD',
    save: true,
  });
  expect(bad.issues).toEqual([
    { record: 2, field: 'quantity', code: 'value' },
    { record: 2, field: 'currency', code: 'otherCurrency' },
    { record: 3, field: 'market', code: 'value' },
    { record: 3, field: 'category', code: 'value' },
  ]);
  // Rows that are possible one by one and not together are named, not refused without a word.
  const huge = await uploads(at, {
    csv: `market,category,quantity,amount\n${'EG,marketing,900000000,900000000\n'.repeat(3)}`,
    save: true,
  });
  expect(huge).toMatchObject({
    status: 'invalid',
    issues: [
      { record: 3, field: 'quantity', code: 'value' },
      { record: 3, field: 'amount', code: 'value' },
      { record: 4, field: 'quantity', code: 'value' },
      { record: 4, field: 'amount', code: 'value' },
    ],
  });
});

test('PH-Q7 · one month is compared once for each number, only after it ended, and only by those who may', async () => {
  const at = await busy('Careful shop');
  const [{ id: channel }] = await query<{ id: string }>(
    at.workspace,
    "select id from channels where kind='whatsapp'",
  );
  const lines = [line('EG', 'marketing', 5, '0.10')];
  const { invoices } = await does(at, { action: 'save', id: null, ...march, channel, lines });
  for (const again of [channel, null])
    await expect(
      does(at, { action: 'save', id: null, ...march, channel: again, lines }),
    ).rejects.toMatchObject({ code: 'invoiceOverlap' });
  await does(at, { action: 'save', id: null, ...march, currency: 'EUR', lines });
  await expect(
    does(at, { action: 'save', id: null, ...march, month: '2026-02', lines: [...lines, ...lines] }),
  ).rejects.toMatchObject({ code: 'invoiceTwice' });
  const thisMonth = cairoToday().slice(0, 7);
  await expect(
    does(at, { action: 'save', id: null, ...march, month: thisMonth, lines }),
  ).rejects.toMatchObject({ code: 'monthNotOver' });
  // A link to a month that is still running reads as a wrong address, which the screen answers with the last one.
  await expect(look(at, at.owner, thisMonth)).rejects.toMatchObject({ status: 400, code: 'monthNotOver' });

  const agent = await colleague(at, 'Invoice Agent');
  const narrow = await colleague(at, 'Invoice Narrow', 'manager');
  await asOwner("update memberships set scope='teams' where workspace_id=$1 and user_id=$2", [
    at.workspace,
    narrow.id,
  ]);
  const { id } = invoices[0];
  for (const one of [agent, await person('Invoice Stranger')]) {
    await expect(look(at, one, '2026-03')).rejects.toMatchObject({ code: 'denied' });
    await expect(does(at, { action: 'remove', id }, one)).rejects.toMatchObject({ code: 'denied' });
  }
  expect(await look(at, narrow, '2026-03')).toMatchObject({ mayEdit: false });
  await expect(does(at, { action: 'remove', id }, narrow)).rejects.toMatchObject({ code: 'denied' });
  const other = await busy('Other invoice shop');
  await expect(does(other, { action: 'remove', id })).rejects.toMatchObject({ code: 'missing' });
});
