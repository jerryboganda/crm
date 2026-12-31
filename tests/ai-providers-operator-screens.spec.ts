import { expect, test, type Browser, type Locator, type Page, type TestInfo } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { asOwner, takesTurns } from './people';
import { fakeAiCli } from './fake-ai-cli';
import { aiCliPort, aiCliToken } from '../playwright.config';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.skip(!process.env.CRM_TEST_DATABASE_URL, 'only the database owner can appoint an operator');
takesTurns(test);

const origin = (info: TestInfo) => new URL(info.project.use.baseURL!).origin;
const password = 'operator-ai-screens-password';

async function someone(browser: Browser, info: TestInfo, locale: 'en' | 'ar', theme: 'light' | 'dark') {
  const context = await browser.newContext({
    baseURL: origin(info),
    reducedMotion: 'reduce',
    colorScheme: theme,
  });
  await context.addCookies([{ name: 'crm-locale', value: locale, url: origin(info) }]);
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const problems: string[] = [];
  page.on(
    'console',
    (message) =>
      message.type() === 'error' &&
      !message.text().startsWith('Failed to load resource') &&
      problems.push(message.text()),
  );
  page.on('pageerror', (error) => problems.push(error.message));
  return {
    page,
    problems,
    sees: (text: string | RegExp, within: Locator | Page = page) =>
      expect(within.getByText(text).first()).toBeVisible(),
    button: (name: string | RegExp, within: Locator | Page = page) =>
      within.getByRole('button', { name, exact: true }),
    screen: (name: string) => checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`)),
    async join(name: string) {
      const email = `${name.replaceAll(' ', '-').toLowerCase()}-${crypto.randomUUID()}@example.test`;
      const answer = await page.request.post('/api/auth/sign-up/email', {
        headers: { origin: origin(info) },
        data: { email, name, password },
      });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return { id: (await answer.json()).user.id as string, email };
    },
  };
}

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`AI providers in the service console and the client's locked page in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(600_000);
    const fake = await fakeAiCli(aiCliToken, aiCliPort);
    try {
      const staff = await someone(browser, info, locale, theme);
      const client = await someone(browser, info, locale, theme);
      // The platform pool is shared by every workspace, so this test starts from an empty pool.
      await asOwner('delete from ai_usage');
      await asOwner('delete from platform_ai_accounts');
      await asOwner('delete from platform_ai_sign_ins');
      await asOwner(
        'update platform_ai_settings set default_provider=null,default_model_id=null,default_effort=null',
      );
      const operator = await staff.join('Service Staff');
      await asOwner('insert into operators (user_id) values ($1)', [operator.id]);
      const { page } = staff;

      await page.goto('/operator/ai');
      await staff.sees(t.plAiAccounts);
      await staff.sees(t.plAiNoAccounts);
      await staff.sees(t.plAiDefaultTitle);
      await staff.sees(t.plAiClientsTitle);
      await expect(page.getByRole('link', { name: t.plAi })).toHaveAttribute('aria-current', 'page');

      // Connect Claude Code through its official CLI sign-in: the link is shown, the code pasted back here.
      const connect = page
        .locator('details')
        .filter({ has: page.locator('summary', { hasText: fill(t.plAiSignIn, { name: 'Claude Code' }) }) })
        .first();
      await connect.locator('summary').click();
      await staff.button(fill(t.plAiSignIn, { name: 'Claude Code' }), connect).click();
      await staff.sees('https://login.test/claude-code');
      fake.expectedCode = 'op-code';
      fake.approved = true;
      await page.getByLabel(t.plAiPendingPaste).fill('op-code');
      await staff.button(t.plAiPendingSend).click();
      await expect(page.getByText('claude-code account').first()).toBeVisible({ timeout: 20_000 });
      await staff.sees(fill(t.plAiModelCount, { count: '2' }));

      // Platform default: Claude Code, opus, high.
      const defaults = page.locator('section[aria-labelledby="platform-default"]');
      await defaults.getByLabel(t.plAiProvider).selectOption('claude-code');
      await defaults.getByLabel(t.plAiEffort).selectOption('high');
      await staff.button(t.plAiSaveDefault, defaults).click();
      await expect
        .poll(async () => (await page.request.get('/api/operator/ai')).json().then((view) => view.default))
        .toEqual({ provider: 'claude-code', model: 'opus', effort: 'high' });

      // A client joins and opens a business; the operator puts them on the platform pool using the platform default.
      await client.join('Clinic Owner');
      const tag = crypto.randomUUID().slice(0, 6);
      const name = `Clinic ${tag}`;
      const made = await client.page.request.post('/api/workspace', {
        headers: { origin: origin(info), 'x-workspace': '' },
        data: { action: 'create', name, locale, currency: 'GBP', timeZone: 'UTC', template: 'education' },
      });
      expect(made.ok(), await made.text()).toBeTruthy();
      await page.reload();
      const row = page.locator('li.line', { hasText: name }).first();
      await expect(row).toBeVisible();
      await row.locator('summary').first().click();
      const form = row.locator('form');
      await expect(form.getByRole('radio', { name: t.plAiPoolPlatform })).toBeChecked();
      await staff.button(t.plAiSaveRouting, form).click();
      await expect(row.getByText(t.plAiRoutingDefault).first()).toBeVisible({ timeout: 20_000 });
      await staff.screen('operator-ai');

      // The client's Settings, AI now shows the service's routing and nothing to edit.
      const cpage = client.page;
      await cpage.goto('/settings/ai');
      await expect(cpage.getByRole('heading', { name: t.aiManagedTitle }).first()).toBeVisible();
      await expect(cpage.getByText(t.aiManagedLockNote).first()).toBeVisible();
      await expect(cpage.getByText('Claude Code').first()).toBeVisible();
      await expect(cpage.getByRole('cell', { name: 'opus' }).first()).toBeVisible();
      await expect(cpage.getByRole('cell', { name: t.aiEffortHigh }).first()).toBeVisible();
      await expect(cpage.getByRole('button', { name: t.aiLinkSignIn, exact: true })).toHaveCount(0);
      await expect(cpage.getByRole('button', { name: t.pauseAll, exact: true })).toHaveCount(0);
      await client.screen('ai-managed-client');

      expect(staff.problems).toEqual([]);
      expect(client.problems).toEqual([]);
    } finally {
      await fake.stop();
    }
  });
