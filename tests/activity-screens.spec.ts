import { expect, test } from '@playwright/test';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;

for (const [locale, theme, t] of looks)
  test(`B.044 · an owner reads and filters the activity log in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(90_000);
    const origin = new URL(info.project.use.baseURL!).origin;
    const context = await browser.newContext({
      baseURL: origin,
      reducedMotion: 'reduce',
      colorScheme: theme,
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
      email: `log-${crypto.randomUUID()}@example.test`,
      name: 'Log Owner',
      password: 'activity-screen-password',
    });
    const { id } = await post('/api/workspace', {
      action: 'create',
      name: 'Logged goods',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    });
    await post('/api/workspace', { action: 'invite', email: 'new@example.test', role: 'agent' }, id);

    await page.goto('/settings');
    await page.getByRole('link', { name: t.activityTitle, exact: true }).click();
    await expect(page.getByRole('heading', { name: t.activityTitle })).toBeVisible();
    const rows = page.locator('main .line');
    await expect(rows.first()).toBeVisible();
    await checkScreen(page, 'activity', (file) => info.outputPath(`${file}-${locale}.png`));

    const all = await rows.count();
    const topic = page.locator('main select').first();
    const values = await topic
      .locator('option')
      .evaluateAll((items) => items.map((item) => (item as HTMLOptionElement).value));
    expect(values.length).toBeGreaterThan(3);
    const counts: number[] = [];
    for (const value of values.slice(1)) {
      const answered = page.waitForResponse((response) => response.url().includes('/api/activity'));
      await topic.selectOption(value);
      counts.push((await (await answered).json()).rows.length);
      await expect(rows).toHaveCount(counts.at(-1)!);
    }
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(all);
    expect(counts.some((count) => count > 0 && count < all)).toBe(true);
    expect(problems).toEqual([]);
    await context.close();
  });
