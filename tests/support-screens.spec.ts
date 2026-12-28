import { expect, test, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { asOwner } from './people';
import { checkScreen } from './screens';

// Only the database owner can appoint an operator, and an embedded server's database is out of reach from here.
test.skip(!process.env.CRM_TEST_OWNER_URL, 'needs PostgreSQL');
test.use({ actionTimeout: 20_000 });

const password = 'support-screens-only-password';

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`S1.08 · support asks, the owner decides, and support looks without changing in ${locale}`, async ({
    page: owner,
    browser,
  }, info) => {
    test.setTimeout(180_000);
    const origin = new URL(info.project.use.baseURL!).origin;
    const staffContext = await browser.newContext({
      baseURL: origin,
      reducedMotion: 'reduce',
      colorScheme: theme,
    });
    const staff = await staffContext.newPage();
    const problems: string[] = [];
    for (const page of [owner, staff]) {
      page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
      page.on('pageerror', (error) => problems.push(error.message));
      await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    }
    const screen = (page: Page, name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const post = async (page: Page, path: string, data: object) => {
      const answer = await page.request.post(path, { headers: { origin }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const business = `Tea house ${crypto.randomUUID().slice(0, 6)}`;
    const address = (name: string) => `${name}-${crypto.randomUUID()}@example.test`;
    await post(owner, '/api/auth/sign-up/email', { email: address('owner'), name: 'Mona Owner', password });
    const { user } = await post(staff, '/api/auth/sign-up/email', {
      email: address('staff'),
      name: 'Sam Support',
      password,
    });
    const { id } = await post(owner, '/api/workspace', {
      action: 'create',
      name: business,
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    });

    expect((await staff.request.get('/api/operator')).status()).toBe(404);
    await staff.goto('/operator');
    await expect(staff.getByText(t.operatorDenied)).toBeVisible();
    await asOwner('insert into operators (user_id) values ($1)', [user.id]);
    await asOwner(
      "insert into jobs (workspace_id,kind,subject,run_at,attempts,failed_at,last_error) values ($1,'chatwoot.provision','x',now()+interval '1 day',8,now(),'The messaging server refused the request')",
      [id],
    );
    await asOwner(
      "insert into worker_beats (name,beat_at) values ('main',now()+interval '1 hour') on conflict (name) do update set beat_at=excluded.beat_at",
    );

    await staff.goto('/today');
    await staff.getByRole('link', { name: t.operatorConsole }).click();
    await expect(staff.getByRole('heading', { name: t.operatorConsole })).toBeVisible();
    const retry = staff.getByRole('button', { name: `${t.retryJob}: ${t.jobMessaging}, ${business}` });
    await retry.click();
    await expect(retry).toHaveCount(0);

    const row = staff.getByRole('listitem').filter({ hasText: business });
    const ask = async () => {
      await row.locator('summary').click();
      await row.getByLabel(t.askAccessReason).fill('The owner says offers do not open');
      await row.getByRole('button', { name: t.sendRequest }).click();
      await expect(row.getByText(t.accessWaiting)).toBeVisible();
    };
    await ask();
    await row.getByRole('button', { name: `${t.withdraw}: ${business}` }).click();
    await expect(row.getByText(t.accessWaiting)).toHaveCount(0);
    await ask();
    let worker: string | null = null;
    await staff.route('**/api/operator', async (route) => {
      const answer = await route.fetch();
      const shown = await answer.json();
      // The local server has open registration and no authenticators, so the closed state is only drawn here.
      await route.fulfill({
        response: answer,
        json: {
          ...shown,
          health: { ...shown.health, worker_at: worker, overdue_jobs: 0 },
          signupOpen: false,
          recovery: true,
          clients: shown.clients.filter((client: { id: string }) => client.id === id),
          failed: [
            {
              workspace_id: id,
              id,
              business,
              kind: 'chatwoot.provision',
              attempts: 8,
              failed_at: '2026-01-02T10:00:00Z',
              last_error: 'The messaging server refused the request',
            },
          ],
          owners: [{ id, email: 'new.owner@example.test', expires_at: '2026-02-01T10:00:00Z' }],
          resets: [
            {
              id,
              email: 'lost.phone@example.test',
              reason: 'Confirmed by phone',
              run_at: '2026-01-03T10:00:00Z',
            },
          ],
        },
      });
    });
    await staff.reload();
    await expect(staff.locator('.health').first()).toHaveText(t.healthNever);
    worker = new Date().toISOString();
    await staff.reload();
    await expect(staff.locator('.health').first()).toHaveText(t.healthGood);
    await expect(staff.getByText('lost.phone@example.test')).toBeVisible();
    await screen(staff, 'console');
    await staff.unroute('**/api/operator');

    await owner.goto('/today');
    await expect(owner.getByRole('heading', { name: t.supportWaiting })).toBeVisible();
    await owner.getByRole('link', { name: t.supportReview }).click();
    await expect(owner.getByText('The owner says offers do not open').first()).toBeVisible();
    await screen(owner, 'support-request');
    await owner.getByRole('button', { name: t.supportDecline }).click();
    await expect(owner.getByRole('button', { name: t.supportApprove })).toHaveCount(0);
    await staff.reload();
    await ask();
    await owner.reload();
    await owner.getByRole('button', { name: t.supportApprove }).click();
    const end = owner.getByRole('button', { name: t.supportEnd });
    await expect(end).toBeVisible();

    await staff.reload();
    await row.getByRole('link', { name: `${t.openAsSupport}: ${business}` }).click();
    const banner = staff.locator('.support-banner');
    await expect(banner).toContainText(business);
    await screen(staff, 'support-today');
    await staff.getByRole('link', { name: t.openConversation }).click();
    await expect(staff.getByRole('list', { name: t.timeline })).toBeVisible();
    await expect(staff.locator('textarea')).toHaveCount(0);
    for (const hidden of [t.addDeal, t.editProfile, t.addPhone, t.handOver])
      await expect(staff.getByText(hidden, { exact: true }).filter({ visible: true })).toHaveCount(0);
    await screen(staff, 'support-conversation');
    await staff.goto('/customers');
    await staff.locator('a.line').first().click();
    await expect(staff.getByRole('heading', { name: t.history })).toBeVisible();
    await expect(staff.getByRole('button', { name: t.editProfile })).toHaveCount(0);
    // Whoever helps sees no results and no pay, so nothing leads there either.
    await staff.goto('/sales');
    await expect(staff.getByRole('heading', { name: t.sales, level: 1 })).toBeVisible();
    await expect(staff.getByRole('link', { name: t.targetsLink })).toHaveCount(0);
    await staff.goto('/sales/targets');
    await expect(staff.getByText(t.denied)).toBeVisible();
    await expect(staff.getByRole('button', { name: t.retry })).toHaveCount(0);
    await staff.goto('/settings/team');
    await expect(staff.getByText(t.denied)).toBeVisible();

    await owner.reload();
    await owner.getByText(t.supportOpened).click();
    await expect(
      owner.getByRole('main').getByRole('region').getByText(t.supportOpenedWork, { exact: true }),
    ).toBeVisible();
    await screen(owner, 'support-live');
    await end.click();
    await owner.getByRole('dialog').getByRole('button', { name: t.supportEnd }).click();
    await expect(owner.getByRole('heading', { name: t.supportEarlier })).toBeVisible();
    // The visitor's open screen clears itself at its next look, without a reload.
    await expect(banner).toHaveCount(0, { timeout: 20_000 });
    expect((await staff.request.get('/api/workspace', { headers: { 'x-workspace': id } })).status()).toBe(
      403,
    );

    // The visitor can also leave early, from the banner.
    await staff.goto('/operator');
    await ask();
    await owner.reload();
    await owner.getByRole('button', { name: t.supportApprove }).click();
    await expect(end).toBeVisible();
    await staff.reload();
    await row.getByRole('link', { name: `${t.openAsSupport}: ${business}` }).click();
    await banner.getByRole('button', { name: t.supportEnd }).click();
    await expect(banner).toHaveCount(0);
    await owner.reload();
    await expect(end).toHaveCount(0);
    expect(problems.filter((text) => !/40[34]/.test(text))).toEqual([]);
    await staffContext.close();
  });

test('S1.04 · the emailed link needs a press, and an old link says so', async ({ page }, info) => {
  await page.goto('/keep-authenticator');
  await expect(page.getByText(en.linkIncomplete)).toBeVisible();
  await page.goto('about:blank');
  await page.goto(`/keep-authenticator#${'0'.repeat(64)}`);
  await expect(page.getByText(en.keepText)).toBeVisible();
  await checkScreen(page, 'keep', (file) => info.outputPath(`${file}.png`));
  await page.getByRole('button', { name: en.keepButton }).click();
  await expect(page.getByText(en.resetClosed)).toBeVisible();
});
