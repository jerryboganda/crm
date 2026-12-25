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
    await prices.locator('summary').click();
    const upload = prices.locator('details');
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

    const free = section(page, t.freeTitle);
    await free.getByLabel(t.freeCount).fill('1000');
    await free.getByRole('button', { name: t.freeSave }).click();
    await expect(free.locator('.lines > li')).toHaveCount(1);
    await expect(saved).toBeVisible();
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
    await context.close();
  });
}
