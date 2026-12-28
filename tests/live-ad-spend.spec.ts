import { expect, test, type Locator } from '@playwright/test';
import { ar, en } from '../app/language';
import { zoneName } from '../app/ui/clock';
import { live } from '../playwright.config';
import { fakeMeta } from './fake-meta';
import { button, fill, liveApp } from './live-app';
import { checkScreen } from './screens';

test.use({ baseURL: live.origin, actionTimeout: 20_000 });
const app = liveApp(test);
let meta: Awaited<ReturnType<typeof fakeMeta>>;
test.beforeAll(async () => void (meta = await fakeMeta(live.metaPort)));
test.afterAll(() => meta.close());

const date = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-T6, PH-T8 · an owner connects an ad account and compares campaigns, ad sets and ads, in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(300_000);
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const shop = await app.shop(page, locale);
    const main = page.locator('main');
    const sees = (text: string, within: Locator = main) =>
      expect(within.getByText(text).first()).toBeVisible();

    // One buyer who came through the blue ad.
    const ad = String(Math.floor(1e14 + Math.random() * 8e14));
    const customer = shop.customer('Amira');
    await customer.says('Is it still for sale?', {
      content_attributes: { referral: { source_type: 'ad', source_id: ad, ctwa_clid: 'click-1' } },
    });
    const chat = () =>
      shop
        .read('/api/inbox')
        .then(({ rows }) => rows.find(({ name }: { name: string }) => name === 'Amira')?.conversation);
    await expect.poll(chat).toBeTruthy();
    const conversation = await chat();
    const act = (action: object) => app.post(page, '/api/workspace', action, shop.workspace);
    const { products } = await shop.read('/api/workspace');
    const deal = await act({ action: 'opportunity', conversation, name: 'Bicycle' });
    const quote = await act({ action: 'quote', opportunity: deal.id, product: products[0].id });
    const { messages } = await shop.read(`/api/conversations/${conversation}`);
    await act({
      ...{ action: 'reply', conversation, text: quote.url, lastMessage: messages.at(-1).id },
      request: crypto.randomUUID(),
    });
    await expect.poll(() => customer.got().length).toBe(1);
    const sell = (action: object) => app.post(page, '/api/sales', action, shop.workspace);
    const { id: payment } = await sell({
      ...{ action: 'record-payment', ref: quote.ref, method: 'cash', reference: 'cash-1' },
      paidAt: new Date().toISOString(),
    });
    await sell({ action: 'review-payment', payment, approve: true });

    // Nothing is connected, and the page says what an owner has to bring.
    await page.goto('/overview/campaigns');
    await sees(t.costNothing);
    await main.getByRole('link', { name: t.costConnect, exact: true }).click();
    await sees(t.adNone);
    await screen('ad-accounts-empty');

    const account = String(Math.floor(1e14 + Math.random() * 8e14));
    const campaign = ['100', 'Spring'] as [string, string];
    const set = ['110', 'City'] as [string, string];
    meta.adAccounts.set(account, {
      ...{ name: 'Bicycle ads', currency: 'GBP', timezone_name: 'America/New_York' },
      token: 'a-key-that-only-reads-adverts',
      hours: [
        { campaign, set, ad: [ad, 'Blue bicycle'], day: date(3), hour: 9, spend: 40, conversations: 3 },
        { campaign, set, ad: ['112', 'Red bicycle'], day: date(2), hour: 9, spend: 10 },
        {
          ...{ campaign: ['200', 'Winter'], set: ['210', 'Everyone'], ad: ['211', 'Coat'] },
          ...{ day: date(2), hour: 9, spend: 0 },
        },
      ],
    });
    const form = page.getByRole('region', { name: t.adAdd });
    await form.getByLabel(t.adNumber).fill(`act_${account}`);
    await form.getByLabel(t.cvToken).fill('a-key-that-nobody-gave-out');
    await button(page, t.adConnect).click();
    await expect(page.getByText(t.adToken).first()).toBeVisible();
    await form.getByLabel(t.cvToken).fill('a-key-that-only-reads-adverts');
    await form.getByLabel(t.adFrom).fill(date(10));
    // The keyboard is enough.
    await form.getByLabel(t.adFrom).press('Enter');
    const row = page.locator('li.rehearsal-row').filter({ hasText: 'Bicycle ads' });
    await expect(row).toBeVisible();
    await expect(form.getByLabel(t.cvToken)).toHaveValue('');
    // The page hears by itself that the reading is over.
    await expect(row.getByRole('status')).toContainText(
      fill(t.costRead, { time: '' })
        .replace(/[\u2068\u2069]/g, '')
        .trim(),
      {
        timeout: 30_000,
      },
    );
    await sees('America/New_York', row);
    await sees(fill(t.adShifted, { zone: zoneName('UTC', locale) }), row);
    await screen('ad-accounts');

    // The report: one row for each campaign, then the same money by ad set and by ad.
    await page.goto('/overview/campaigns');
    await sees(t.costWhole);
    const table = page.getByRole('table').first();
    const line = (name: string) => table.getByRole('row').filter({ hasText: name });
    await expect(line('Spring')).toContainText('50.00');
    await expect(line('Winter')).toContainText(t.repZeroSpend);
    await screen('ad-costs-campaigns');
    const level = page.getByRole('group', { name: t.costLevel });
    await button(level, t.costSet).click();
    await expect(line('City')).toContainText('50.00');
    await button(level, t.costAd).focus();
    await page.keyboard.press('Enter');
    await expect(line('Blue bicycle')).toContainText('40.00');
    await expect(line('Red bicycle')).toContainText(t.costNoPayer);
    await screen('ad-costs-ads');
    await line('Blue bicycle').locator('a[href*="measure=payers"]').click();
    await expect(page.getByRole('heading', { name: t.costPayers, exact: true })).toBeVisible();
    await sees('Blue bicycle');
    await sees('Amira');

    // Days before the first one that was read are missing, and nothing is divided by half a cost.
    await page.goto(`/overview/campaigns?days=own&from=${date(20)}&through=${date(0)}`);
    await sees(t.costNoReturn);
    await sees(fill(t.costMissing, { count: '10' }));
    await expect(line('Spring')).toContainText(t.costIncomplete);
    await screen('ad-costs-missing');

    // A key that Meta took back is named here, in the report and among the repairs.
    meta.adAccounts.get(account)!.token = 'another-key-at-meta-entirely';
    await page.goto('/settings/ad-accounts');
    await row.getByRole('button', { name: t.adRefresh }).click();
    await expect(row.getByRole('alert')).toContainText(t.adToken, { timeout: 30_000 });
    await screen('ad-accounts-refused');
    await page.goto('/sales/review');
    await sees(t.whyAds);
    await page.goto('/settings/ad-accounts');
    // The field for the new token opens by itself once Meta refused the old one.
    await expect(row.getByLabel(t.cvToken)).toBeVisible();
    await row.getByLabel(t.cvToken).fill('another-key-at-meta-entirely');
    await row.getByRole('button', { name: new RegExp(`^${t.adSave}`) }).click();
    await expect(row.getByRole('alert')).toHaveCount(0);

    await row.getByRole('button', { name: t.adStop }).click();
    await button(page.getByRole('dialog'), t.adStop).click();
    await sees(t.costEnded, row);
    await row.getByRole('button', { name: t.adRemove }).click();
    await button(page.getByRole('dialog'), t.adRemove).click();
    await sees(t.adNone);
    expect(problems).toEqual([]);
  });
