import { expect, test } from '@playwright/test';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;

for (const [locale, theme, t] of looks)
  test(`PH-W7 · an owner sees who looked at a customer and chooses how long that is kept, in ${locale}`, async ({
    browser,
  }, info) => {
    test.setTimeout(120_000);
    const origin = new URL(info.project.use.baseURL!).origin;
    const context = await browser.newContext({
      baseURL: origin,
      reducedMotion: 'reduce',
      colorScheme: theme,
      timezoneId: 'UTC',
    });
    await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const page = await context.newPage();
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    const post = async (path: string, data: object, workspace = '') => {
      const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    await post('/api/auth/sign-up/email', {
      email: `views-${crypto.randomUUID()}@example.test`,
      name: 'Olive Owner',
      password: 'who-looked-screen-password',
    });
    const { id } = await post('/api/workspace', {
      ...{
        action: 'create',
        name: 'Bicycle shop',
        locale,
        currency: 'GBP',
        timeZone: 'UTC',
        template: 'retail',
      },
    });

    // Nothing was opened yet, and the page says so.
    await page.goto('/settings');
    await page.getByRole('link', { name: t.viewsTitle, exact: true }).click();
    await expect(page.getByRole('heading', { name: t.viewsTitle })).toBeVisible();
    await expect(page.getByText(t.viewsEmpty)).toBeVisible();

    await page.goto('/customers');
    await page.locator('main a.line').first().click();
    const toViews = page.getByRole('link', { name: t.viewsOfCustomer });
    await expect(toViews).toBeVisible();
    const customer = page.url().split('/').at(-1)!;
    await page.goto(`/settings/views?customer=${customer}`);
    const rows = page.locator('main .line');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Olive Owner');
    await page.goto('/settings/views');
    await expect(rows).toHaveCount(2);
    await checkScreen(page, 'views', (file) => info.outputPath(`${file}-${locale}.png`));

    await page.getByLabel(t.viewsKind).selectOption('list');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(t.list_customers);
    await page.getByLabel(t.viewsKind).selectOption('');
    await expect(rows).toHaveCount(2);
    await page.getByLabel(t.viewsThrough).fill('2026-01-01');
    await expect(page.getByText(t.viewsNone)).toBeVisible();
    await page.getByLabel(t.viewsThrough).fill('');
    await expect(rows).toHaveCount(2);

    // A shorter time deletes at once, so it is asked about first. A longer one is not.
    const keep = page.getByLabel(t.viewsKeepMonths);
    await expect(keep).toHaveValue('6');
    await keep.selectOption('1');
    await page.getByRole('button', { name: t.saveFlow }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(t.viewsKeepConfirm);
    await dialog.getByRole('button', { name: t.viewsKeepGo }).click();
    await expect(dialog).toBeHidden();
    await expect
      .poll(
        async () =>
          (await (await page.request.get('/api/views', { headers: { 'x-workspace': id } })).json()).months,
      )
      .toBe(1);
    await keep.selectOption('12');
    await page.getByRole('button', { name: t.saveFlow }).click();
    await expect
      .poll(
        async () =>
          (await (await page.request.get('/api/views', { headers: { 'x-workspace': id } })).json()).months,
      )
      .toBe(12);
    expect(problems).toEqual([]);

    // The service is out of reach: the page says so and offers another try.
    await page.route('**/api/views**', (route) => route.abort());
    await page.goto('/settings/views');
    await expect(page.getByText(t.viewsError)).toBeVisible();
    await page.unroute('**/api/views**');
    await page.getByRole('button', { name: t.retry }).click();
    await expect(rows).toHaveCount(2);
    await context.close();
  });
