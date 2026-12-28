import { type Browser, expect, type Page, test, type TestInfo } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { marketName } from '../src/charges/markets';
import { checkScreen } from './screens';

const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;
type Look = (typeof looks)[number];

async function owner(browser: Browser, info: TestInfo, [locale, theme]: Look) {
  const origin = new URL(info.project.use.baseURL!).origin;
  const context = await browser.newContext({
    baseURL: origin,
    reducedMotion: 'reduce',
    colorScheme: theme,
  });
  await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  const page = await context.newPage();
  const post = async (path: string, data: object) => {
    const answer = await page.request.post(path, { headers: { origin }, data });
    expect(answer.ok(), await answer.text()).toBeTruthy();
  };
  await post('/api/auth/sign-up/email', {
    email: `costs-${crypto.randomUUID()}@example.test`,
    name: 'Costs Owner',
    password: 'costs-screen-password',
  });
  await post('/api/workspace', {
    action: 'create',
    name: 'Bicycle shop',
    locale,
    currency: 'GBP',
    timeZone: 'UTC',
    template: 'retail',
  });
  return { page, context, shot: (file: string) => info.outputPath(`${file}-${locale}.png`) };
}
/** Lets a test add to what the server says, since this server has no WhatsApp number to deliver anything. */
const answers = async (page: Page, path: string, change: (body: Record<string, unknown>) => object) => {
  await page.route(path, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: response.ok() ? { ...body, ...change(body) } : body });
  });
};
const csv = (text: string) => ({ name: 'sheet.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
const section = (page: Page, name: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) });
const [shop, branch] = [crypto.randomUUID(), crypto.randomUUID()];
const numbers = [
  { id: shop, name: 'Shop number', address: '+201000000001' },
  { id: branch, name: 'Branch number', address: '+201000000002' },
];

for (const look of looks) {
  const [locale, theme, t] = look;

  test(`PH-Q6 · an owner keeps prices, free replies, the limit and the switch in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(180_000);
    const { page, context, shot } = await owner(browser, info, look);
    await page.route('**/api/charges', (route) => route.abort());
    await page.goto('/settings/costs');
    await expect(page.getByText(t.costsLoadError)).toBeVisible();
    await page.unroute('**/api/charges');
    await page.getByRole('button', { name: t.retry }).click();
    await expect(page.getByText(t.costsEmpty)).toBeVisible();
    await expect(page.getByText(t.pricesNone)).toBeVisible();
    await expect(page.getByText(t.costsAiNone)).toBeVisible();
    await checkScreen(page, 'costs-empty', shot);

    const limits = section(page, t.costsSwitchTitle);
    const saved = page.getByText(t.saved, { exact: true });
    await limits.getByLabel(t.costsCap).fill('250');
    await limits.getByLabel(t.costsCurrency).selectOption('USD');
    await limits.getByRole('button', { name: t.costsSave }).click();
    await expect(page.getByText(t.capNeedsPrices)).toBeVisible();

    const prices = section(page, t.pricesTitle);
    const form = prices.locator('form').first();
    await form.getByLabel(t.pricesMarket).selectOption('EG');
    await form.getByLabel(t.costsKind).selectOption('marketing');
    await form.getByLabel(t.pricesEach).fill('0.0201');
    await form.getByLabel(t.repCurrency).selectOption('USD');
    await form.getByLabel(t.pricesFrom).fill('2026-01-01');
    await form.getByRole('button', { name: t.pricesSave }).click();
    const egypt = prices.locator('.lines > li').filter({ hasText: marketName('EG', locale) });
    await expect(egypt).toHaveCount(1);
    await expect(egypt).toContainText(/0\.0201|٠٫٠٢٠١/);

    await limits.getByLabel(t.costsCap).fill('250');
    await limits.getByLabel(t.costsCurrency).selectOption('USD');
    await limits.getByRole('checkbox', { name: t.costsSwitch }).uncheck();
    await limits.getByRole('button', { name: t.costsSave }).click();
    await expect(page.getByRole('progressbar', { name: t.costsLimitUsed })).toBeVisible();
    await page.reload();
    await expect(limits.getByLabel(t.costsCap)).toHaveValue('250.00');
    await expect(limits.getByRole('checkbox', { name: t.costsSwitch })).not.toBeChecked();

    // A provider's own headings are matched by hand, and nothing is saved before it was shown.
    const upload = prices
      .locator('details')
      .filter({ has: page.locator('summary', { hasText: t.pricesUpload }) });
    await upload.locator('summary').click();
    await upload
      .getByLabel(t.spendFile)
      .setInputFiles(csv('Where,Promo\nRest of Africa,0.03\nAtlantis,0.01'));
    await upload.getByRole('button', { name: t.spendCheck }).click();
    await upload.getByRole('combobox', { name: t.pricesMarket, exact: true }).selectOption('Where');
    await upload.getByRole('combobox', { name: t.kind_marketing, exact: true }).selectOption('Promo');
    await upload.getByRole('button', { name: t.spendCheck }).click();
    await expect(upload.getByText(`${t.pricesMarket} · ${t.csvValue}`)).toBeVisible();
    await upload
      .getByLabel(t.spendFile)
      .setInputFiles(csv('market,marketing,utility\nRest of Africa,0.03,\nOther,0.06,0.01'));
    await upload.getByRole('button', { name: t.spendCheck }).click();
    await expect(upload.getByRole('table')).toContainText(marketName('africa', locale));
    await expect(prices.locator('.lines > li')).toHaveCount(1);
    await checkScreen(page, 'costs-prices', shot);
    await upload.getByRole('button', { name: t.pricesSaveFile }).click();
    await expect(prices.locator('.lines > li')).toHaveCount(3);

    await egypt.getByRole('button').click();
    await page.getByRole('dialog').getByRole('button', { name: t.remove }).click();
    await expect(egypt).toHaveCount(0);

    // A provider's whole list stays folded, and one saved with the wrong day is taken back in one go.
    const markets = ['EG', 'DZ', 'MA', 'TN', 'SA', 'AE', 'KW', 'QA', 'BH', 'OM', 'JO', 'LB', 'IQ'];
    await upload.getByLabel(t.pricesFrom).fill('2026-02-01');
    await upload
      .getByLabel(t.spendFile)
      .setInputFiles(csv(`market,marketing\n${markets.map((code) => `${code},0.02`).join('\n')}`));
    await upload.getByRole('button', { name: t.spendCheck }).click();
    await upload.getByRole('button', { name: t.pricesSaveFile }).click();
    const count = new Intl.NumberFormat(locale);
    const whole = prices
      .locator('details')
      .filter({ has: page.locator('summary', { hasText: `(${count.format(markets.length)})` }) });
    await expect(whole).toBeVisible();
    await expect(whole.getByRole('list')).toBeHidden();
    await whole.locator('summary').click();
    await expect(whole.getByRole('listitem')).toHaveCount(markets.length);
    await checkScreen(page, 'costs-price-days', shot);
    await whole.getByRole('button', { name: t.pricesRemoveAll }).click();
    await page.getByRole('dialog').getByRole('button', { name: t.pricesRemoveAll }).click();
    await expect(whole).toHaveCount(0);
    await expect(prices.locator('.lines > li')).toHaveCount(2);

    const free = section(page, t.freeTitle);
    await free.getByLabel(t.freeCount).fill('1000');
    await free.getByRole('button', { name: t.freeSave }).click();
    await expect(free.locator('.lines > li')).toHaveCount(1);
    await expect(saved).toBeVisible();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await context.close();
  });

  test(`PH-Q6 · a month shows what arrived, what was free and how near the limit is in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(120_000);
    const { page, context, shot } = await owner(browser, info, look);
    const row = (fields: object) => ({
      channel: shop,
      country: 'EG',
      category: 'marketing',
      exempt: null,
      free: false,
      followup: true,
      count: 10,
      currency: 'USD',
      price: 20_100,
      ...fields,
    });
    const free = { free: true, followup: false, currency: null, price: null };
    await answers(page, '**/api/charges', (body) => ({
      numbers,
      rows: [
        row({ count: 400 }),
        row({ channel: branch, country: 'DZ', category: 'utility', count: 30, price: 4000 }),
        row({ ...free, exempt: 'advert', count: 12 }),
        row({ ...free, exempt: 'phone', category: 'service', count: 3 }),
        row({ ...free, category: 'service', count: 55 }),
        row({ country: null, category: 'unknown', currency: null, price: null, count: 2 }),
      ],
      amounts: [{ currency: 'USD', amount: 8_160_000 }],
      unpriced: 2,
      rules: { ...(body.rules as object), cap: 1000, currency: 'USD', warnShare: 80 },
      standing: { spent: 8_160_000, leaving: 40_200, held: 0, level: 1 },
      ai: [{ operation: 'draft', calls: 14, failed: 0, tokens: 9000, seconds: 0, cost: 0.42 }],
    }));
    await page.goto('/settings/costs');
    const table = page.getByRole('region', { name: t.costsTable });
    await expect(table.getByRole('row')).toHaveCount(7);
    await expect(table).toContainText('Branch number');
    for (const text of [t.freeAdvert, t.freePhone, t.freeAllowance, t.costsNoPrice, t.kind_unknown])
      await expect(table).toContainText(text);
    const count = new Intl.NumberFormat(locale);
    await expect(page.getByText(fill(t.costsNear, { share: count.format(80) }))).toBeVisible();
    await expect(page.getByText(fill(t.costsUnpriced, { count: count.format(2) }))).toBeVisible();
    // AI use has its own place and its own total.
    await expect(section(page, t.costsAi)).toContainText(/0\.42|٠٫٤٢/);
    await checkScreen(page, 'costs-month', shot);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await context.close();
  });

  test(`PH-Q6 · Today says when the limit is near and an invoice waits, and the service console counts in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(120_000);
    const { page, context, shot } = await owner(browser, info, look);
    const snapshot = /\/api\/workspace(\?|$)/;
    const said = (spending: object | null) =>
      page.route(snapshot, async (route) => {
        if (route.request().method() !== 'GET') return route.continue();
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...(await response.json()), spending } });
      });
    await said({ level: 1, invoice: '2026-11' });
    await page.goto('/today');
    const near = page.locator('.setup-prompt').filter({ hasText: t.spendingNear });
    await expect(near).toContainText(t.spendingNearHelp);
    await checkScreen(page, 'today-costs', shot);
    const invoice = page.locator('.setup-prompt').filter({ hasText: t.spendingInvoice });
    await expect(invoice).toHaveAttribute('href', '/settings/invoices?month=2026-11');
    await near.click();
    await expect(page.getByRole('heading', { name: t.costsTitle, level: 1 })).toBeVisible();
    await page.unroute(snapshot);
    await said({ level: 2, invoice: null });
    await page.goto('/today');
    await expect(page.locator('.setup-prompt').filter({ hasText: t.spendingFull })).toBeVisible();
    await expect(invoice).toHaveCount(0);

    // Only the database's owner can appoint who runs the service, so the console gets its answer from here.
    await page.route('**/api/operator/plans', (route) =>
      route.fulfill({
        json: {
          payments: 'live',
          month: '2026-12',
          plans: [],
          clients: [],
          income: [],
          costs: [],
          messages: [
            {
              workspace_id: shop,
              name: 'Bicycle shop',
              month: '2026-12',
              messages: 1240,
              followups: 300,
              exempt: 41,
            },
          ],
          totals: { trials: 0, paying: 0, late: 0, ended: 0, cancelled: 0 },
          money: [],
        },
      }),
    );
    await page.goto('/operator/plans');
    const table = page.getByRole('region', { name: t.opsMessages });
    await expect(table.getByRole('row')).toHaveCount(2);
    await expect(table).toContainText(new Intl.NumberFormat(locale).format(1240));
    await checkScreen(page, 'operator-messages', shot);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await context.close();
  });

  test(`PH-Q7 · a difference names only what can explain it, and a number without an invoice is named, in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(120_000);
    const { page, context, shot } = await owner(browser, info, look);
    const hints = { free: 7, undelivered: 5, unknownKind: 3, unpriced: 0, edge: 2 };
    const line = (fields: object) => ({
      ...{
        market: 'EG',
        category: 'marketing',
        quantity: 10,
        amount: 200_000,
        counted: 10,
        expected: 200_000,
      },
      ...{ differs: true, hints, note: null, notedBy: null, ...fields },
    });
    await answers(page, '**/api/charges/invoices*', () => ({
      numbers,
      counted: [
        { channel: shop, market: 'EG', category: 'marketing', count: 40 },
        { channel: branch, market: 'EG', category: 'marketing', count: 9 },
      ],
      invoices: [
        {
          ...{ id: crypto.randomUUID(), channel: shop, currency: 'USD', reference: 'INV-7' },
          ...{ addedBy: 'Costs Owner', addedAt: '2026-12-03T09:00:00Z', closedBy: null, closedAt: null },
          lines: [
            line({ quantity: 14 }),
            line({ market: 'DZ', quantity: 6 }),
            line({ market: 'MA', category: 'unknown', quantity: 0, amount: 0, hints: { ...hints, edge: 0 } }),
            line({ market: 'TN', amount: 300_000 }),
          ],
        },
      ],
    }));
    const now = new Date().toISOString().slice(0, 7);
    await page.goto(`/settings/invoices?month=${now}`);
    // A month that is still running has no invoice, so asking again leads to the last one that ended.
    await expect(page.getByText(t.invoicesLoadError)).toBeVisible();
    await page.getByRole('button', { name: t.retry }).click();
    const invoice = section(page, 'INV-7');
    await expect(invoice).toBeVisible();
    await expect(page.getByText(fill(t.invoiceLeft, { numbers: '\u2068Branch number\u2069' }))).toBeVisible();
    const count = new Intl.NumberFormat(locale);
    const told = (code: string) =>
      invoice
        .locator('.line-field')
        .filter({ hasText: marketName(code, locale) })
        .getByRole('listitem');
    const said = (hint: 'free' | 'undelivered' | 'unknownKind' | 'edge', number: number) =>
      fill(t[`hint_${hint}`], { count: count.format(number) });
    await expect(told('EG')).toHaveText([
      ...[said('free', 7), said('undelivered', 5), said('unknownKind', 3), said('edge', 2)],
      t.hint_outside,
    ]);
    await expect(told('DZ')).toHaveText([said('edge', 2), t.hint_given]);
    await expect(told('MA')).toHaveText([t.hint_named]);
    await expect(told('TN')).toHaveText([t.hint_tiers]);
    await checkScreen(page, 'invoice-differences', shot);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await context.close();
  });

  test(`PH-Q6 · a broadcast says why some of its messages wait in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(120_000);
    const { page, context, shot } = await owner(browser, info, look);
    await answers(page, '**/api/broadcasts?view=list*', () => ({
      channels: [{ id: shop, kind: 'whatsapp', name: 'Shop number' }],
      rows: [
        {
          ...{ id: crypto.randomUUID(), name: 'Spring service', channel: shop, audience: {} },
          ...{ en: 'Your spring service is due.', ar: 'حان موعد صيانة الربيع.', templates: {}, due: null },
          ...{ dueLocal: null, perMinute: 30, state: 'sending', revision: '1', createdBy: 'Costs Owner' },
          ...{ askedBy: null, approvedBy: 'Costs Owner', approvedAt: '2026-12-03T09:00:00Z' },
          ...{ stoppedBy: null, stoppedAt: null, waiting: 45, sent: 200, delivered: 180, read: 90 },
          ...{ failed: 0, replied: 4, left: 1, missed: [], held: [{ reason: 'spendCap', count: 40 }] },
        },
      ],
    }));
    await page.goto('/settings/broadcasts');
    const held = page.getByRole('list', { name: t.broadcastWaiting }).getByRole('listitem');
    await expect(held).toHaveText(
      `${t.broadcastWaiting}: ${new Intl.NumberFormat(locale).format(40)} · ${t.why_spendCap}`,
    );
    await checkScreen(page, 'broadcast-held', shot);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await context.close();
  });

  test(`PH-Q7 · an invoice is entered, explained and settled in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(180_000);
    const { page, context, shot } = await owner(browser, info, look);
    await answers(page, '**/api/charges/invoices*', () => ({
      counted: [
        { channel: shop, market: 'EG', category: 'marketing', count: 400 },
        { channel: shop, market: 'DZ', category: 'utility', count: 30 },
      ],
    }));
    await page.goto('/settings/invoices');
    const count = new Intl.NumberFormat(locale);
    const first = page.getByRole('group', { name: fill(t.invoiceLine, { number: count.format(1) }) });
    // It starts from the kinds of message that were counted.
    await expect(first.getByLabel(t.pricesMarket)).toHaveValue('EG');
    const second = page.getByRole('group', { name: fill(t.invoiceLine, { number: count.format(2) }) });
    await expect(second.getByLabel(t.costsKind)).toHaveValue('utility');
    await checkScreen(page, 'invoice-empty', shot);
    await page.getByLabel(t.invoiceReference).fill('INV-2041');
    await page.getByRole('combobox', { name: t.repCurrency, exact: true }).selectOption('USD');
    await first.getByLabel(t.invoiceQuantity).fill('1,2');
    await first.getByLabel(t.invoiceAmount).fill('8.04');
    await page.getByRole('button', { name: t.invoiceSave }).click();
    await expect(page.getByText(t.invoiceBadLine)).toBeVisible();
    await first.getByLabel(t.invoiceQuantity).fill('1,400');
    await second.getByRole('button').click();
    await page.getByRole('button', { name: t.invoiceSave }).click();

    const invoice = section(page, 'INV-2041');
    const more = count.format(1400);
    await expect(invoice.getByText(fill(t.invoiceMoreThere, { count: more }))).toBeVisible();
    await expect(invoice.getByText(t.hint_outside)).toBeVisible();
    const settle = invoice.getByRole('button', { name: t.invoiceClose });
    await expect(settle).toBeDisabled();
    await expect(invoice.getByText(fill(t.invoiceCloseHelp, { count: count.format(1) }))).toBeVisible();
    await invoice.getByRole('textbox', { name: t.invoiceReason }).fill('Sent with the old tool');
    await invoice.getByRole('button', { name: t.invoiceReasonSave }).click();
    await expect(invoice.getByText(fill(t.invoiceReasonBy, { name: 'Costs Owner' }))).toBeVisible();
    await checkScreen(page, 'invoice-compared', shot);
    await settle.click();
    await expect(invoice.getByRole('button', { name: t.invoiceReopen })).toBeVisible();
    await expect(invoice.getByText('Sent with the old tool')).toBeVisible();
    await expect(invoice.getByRole('textbox')).toHaveCount(0);
    await invoice.getByRole('button', { name: t.invoiceReopen }).click();

    // The lines can also come from the provider's file.
    await invoice.locator('summary').filter({ hasText: t.invoiceEdit }).click();
    await invoice.locator('summary').filter({ hasText: t.invoiceUpload }).click();
    await invoice
      .getByLabel(t.spendFile)
      .setInputFiles(
        csv('market,category,quantity,amount\nEG,Marketing,900,18.09\nEG,marketing lite,500,8.04'),
      );
    await invoice.getByRole('button', { name: t.spendCheck }).click();
    await expect(invoice.getByRole('status')).toContainText(more);
    await invoice.getByRole('button', { name: t.invoiceSaveFile }).click();
    // Another amount needs its reason again.
    await expect(settle).toBeDisabled();
    await invoice.getByRole('button', { name: t.invoiceRemove }).click();
    await page.getByRole('dialog').getByRole('button', { name: t.invoiceRemove }).click();
    await expect(invoice).toHaveCount(0);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await context.close();
  });
}
