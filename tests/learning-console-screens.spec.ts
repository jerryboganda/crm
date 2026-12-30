import { expect, test, type Browser, type TestInfo } from '@playwright/test';
import { ar, en } from '../app/language';
import { asOwner } from './people';
import { checkScreen } from './screens';

// Only the database owner can appoint an operator, and an embedded server's database is out of reach from here.
test.skip(!process.env.CRM_TEST_OWNER_URL, 'needs PostgreSQL');
test.use({ actionTimeout: 20_000 });

const password = 'learning-console-only-password';

async function someone(browser: Browser, info: TestInfo, locale: 'en' | 'ar', theme: 'light' | 'dark') {
  const origin = new URL(info.project.use.baseURL!).origin;
  const context = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce', colorScheme: theme });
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
  const email = `learn-${crypto.randomUUID()}@example.test`;
  const { user } = await post('/api/auth/sign-up/email', { email, name: 'Sam Support', password });
  return {
    ...{ page, post, problems, id: user.id as string },
    screen: (name: string) => checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`)),
  };
}

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const) {
  test(`LEARN-22 · the console has lessons of its own, only for whoever runs the service, in ${locale}`, async ({
    browser,
  }, info) => {
    test.setTimeout(150_000);
    const { page, problems, id, screen } = await someone(browser, info, locale, theme);
    await page.goto('/operator/learn');
    await expect(page.getByText(t.operatorDenied)).toBeVisible();
    await page.goto('/operator/learn/ops-health');
    await expect(page.getByText(t.operatorDenied)).toBeVisible();
    problems.length = 0;

    await asOwner('insert into operators (user_id) values ($1)', [id]);
    await page.goto('/operator');
    await page.getByRole('link', { name: t.learn, exact: true }).click();
    await expect(page.getByRole('heading', { name: t.learn, level: 1 })).toBeVisible();
    await screen('console-learn');
    await page.getByRole('link', { name: t.learnStart }).click();
    await expect(page.getByRole('heading', { name: t['learn_ops-health'], level: 1 })).toBeVisible();
    await screen('console-lesson');
    // The last button of the bar goes on, also past the practice.
    const real = page.getByRole('button', { name: t.learnShowReal });
    await expect(async () => {
      if (!(await real.isVisible()))
        await page.locator('.player-bar > button').last().click({ timeout: 2000 });
      await expect(real).toBeVisible({ timeout: 300 });
    }).toPass({ timeout: 60_000 });
    await expect(page.getByRole('heading', { name: t.learnEnd })).toBeVisible();
    await real.click();
    await expect(page).toHaveURL(/\/operator($|\?)/);
    await expect(page.getByRole('region', { name: t.learnTour })).toBeVisible();
    await screen('console-tour');
    await page.keyboard.press('Escape');

    // A page of the console leads to its lessons, and a lesson of a business is not here.
    await page.goto('/operator/plans');
    await expect(page.locator('.learn-this')).toBeVisible();
    await page.goto('/operator/learn/reply');
    await expect(page.getByRole('heading', { name: t.learn_reply })).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test(`LEARN-23 · a support visitor finds one lesson and nothing of it is saved, in ${locale}`, async ({
    browser,
  }, info) => {
    test.setTimeout(150_000);
    const owner = await someone(browser, info, locale, theme);
    const staff = await someone(browser, info, locale, theme);
    const { page, problems } = staff;
    await asOwner('insert into operators (user_id) values ($1)', [staff.id]);
    const about = { locale, currency: 'GBP', timeZone: 'UTC', template: 'retail' };
    const name = `Visit house ${crypto.randomUUID().slice(0, 6)}`;
    const { id } = await owner.post('/api/workspace', { action: 'create', name, ...about });
    await page.goto('/operator');
    const row = page.getByRole('listitem').filter({ hasText: name });
    await row.locator('summary').click();
    await row.getByLabel(t.askAccessReason).fill('The owner says offers do not open');
    await row.getByRole('button', { name: t.sendRequest }).click();
    await expect(row.getByText(t.accessWaiting)).toBeVisible();
    await owner.page.goto('/settings/support');
    await owner.page.getByRole('button', { name: t.supportApprove }).click();
    await expect(owner.page.getByRole('button', { name: t.supportEnd })).toBeVisible();
    await page.reload();
    await row.getByRole('link', { name: `${t.openAsSupport}: ${name}` }).click();
    await expect(page.locator('.support-banner')).toContainText(name);
    // No welcome, and one row that leads to the lesson.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const link = page.getByRole('link', { name: new RegExp(t.learn_visit) });
    await expect(link).toBeVisible();
    const writes: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET' && request.url().includes('learning')) writes.push(request.url());
    });
    await link.click();
    await expect(page.getByRole('heading', { name: t.learn_visit, level: 1 })).toBeVisible();
    await staff.screen('visit-lesson');
    for (const lesson of ['reply', 'close-business']) {
      await page.goto(`/learn/${lesson}`);
      await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(
        t[`learn_${lesson as 'reply'}`] as string,
      );
    }
    expect(writes).toEqual([]);
    const { rows } = await asOwner('select 1 from lesson_progress where workspace_id=$1 and user_id=$2', [
      id,
      staff.id,
    ]);
    expect(rows).toEqual([]);
    expect(problems.filter((text) => !/40[34]/.test(text))).toEqual([]);
  });
}
