import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { asOwner } from './people';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
const password = 'alert-screens-only-password';
const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;

async function someone(browser: Browser, info: TestInfo, locale: string, theme: 'light' | 'dark') {
  const origin = new URL(info.project.use.baseURL!).origin;
  const context = await browser.newContext({ baseURL: origin, reducedMotion: 'reduce', colorScheme: theme });
  await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  const page: Page = await context.newPage();
  page.setDefaultTimeout(7000);
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  let workspace = '';
  const post = async (path: string, data: object) => {
    const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
    expect(answer.ok(), await answer.text()).toBeTruthy();
    return answer.json();
  };
  return {
    page,
    problems,
    post,
    screen: (name: string) => checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`)),
    async join(name: string) {
      const email = `${name.replaceAll(' ', '-').toLowerCase()}-${crypto.randomUUID()}@example.test`;
      const { user } = await post('/api/auth/sign-up/email', { email, name, password });
      return { id: user.id as string, email };
    },
    async open(name: string) {
      const about = { name, locale, currency: 'GBP', timeZone: 'UTC', template: 'retail' };
      workspace = (await post('/api/workspace', { action: 'create', ...about })).id;
      return workspace;
    },
  };
}

for (const [locale, theme, t] of looks) {
  test(`PH-H6a · an owner names who takes the alerts in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(180_000);
    const [owner, lead] = [
      await someone(browser, info, locale, theme),
      await someone(browser, info, locale, theme),
    ];
    await owner.join('Alert Owner');
    await owner.open('Named goods');
    const { email } = await lead.join('Alert Lead');
    const { url } = await owner.post('/api/workspace', { action: 'invite', email, role: 'manager' });
    await lead.page.goto(url);
    await lead.page.getByRole('button', { name: t.accept, exact: true }).click();
    await expect(lead.page.getByRole('heading', { name: t.today })).toBeVisible();
    // A manager does not decide this.
    await lead.page.goto('/settings');
    await expect(lead.page.getByRole('navigation', { name: t.settings, exact: true })).toBeVisible();
    await expect(lead.page.getByRole('link', { name: t.alertsTitle, exact: true })).toHaveCount(0);

    const { page } = owner;
    await page.goto('/settings');
    const door = page.getByRole('link', { name: t.alertsTitle, exact: true }).first();
    await door.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: t.alertsTitle, level: 1 })).toBeVisible();
    await expect(page.getByText(t.trouble_channel)).toBeVisible();
    const contact = page.getByLabel(t.alertsContact);
    await expect(contact).toHaveValue('');
    await contact.selectOption({ label: 'Alert Lead' });
    await page.getByLabel(t.alertsLateCount).fill('5');
    await owner.screen('alerts');
    await page.getByRole('button', { name: t.alertsSave, exact: true }).click();
    await expect(page.getByRole('button', { name: t.alertsSave, exact: true })).toBeEnabled();
    await expect(async () => {
      await page.reload();
      await expect(contact.locator('option:checked')).toHaveText('Alert Lead', { timeout: 3000 });
    }).toPass();
    await expect(page.getByLabel(t.alertsLateCount)).toHaveValue('5');
    // Without a number nothing is raised for late follow-ups.
    await page.getByLabel(t.alertsLate, { exact: true }).uncheck();
    await expect(page.getByLabel(t.alertsLateCount)).toHaveCount(0);
    await page.getByRole('button', { name: t.alertsSave, exact: true }).click();
    await expect(async () => {
      await page.reload();
      await expect(page.getByLabel(t.alertsLate, { exact: true })).not.toBeChecked({ timeout: 3000 });
    }).toPass();
    // Whoever leads the team cannot repair a channel, so Today says whom to ask and what comes after.
    const today = async (one: typeof lead, steps: string[]) => {
      await one.page.route('**/api/workspace*', async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const response = await route.fetch();
        const seen = await response.json();
        if (seen.care) seen.care.troubles = ['channel'];
        await route.fulfill({ response, json: seen });
      });
      await one.page.goto('/');
      const alert = one.page.locator('.setup-prompt').filter({ hasText: t.trouble_channel });
      await expect(alert).toBeVisible();
      await expect(alert.locator('.steps > li')).toHaveText(steps);
      await one.screen(steps.length ? 'channel-lost-lead' : 'channel-lost-owner');
    };
    await today(lead, [t.channelStepAsk, t.channelStepWait, t.channelStepCheck]);
    // An owner goes to the card of the channel, which has the steps.
    await today(owner, []);
    for (const one of [owner, lead]) {
      expect(one.problems).toEqual([]);
      await one.page.context().close();
    }
  });

  test(`PH-H6b · the console shows what is wrong, who has it and where the copies are in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.skip(!process.env.CRM_TEST_DATABASE_URL, 'only the database owner can appoint an operator');
    test.setTimeout(180_000);
    const staff = await someone(browser, info, locale, theme);
    const { page } = staff;
    const name = `Console staff ${crypto.randomUUID().slice(0, 6)}`;
    const { id } = await staff.join(name);
    await asOwner('insert into operators (user_id) values ($1)', [id]);
    await asOwner(
      `insert into service_alerts (code,told_to,detail) values ('backup-failed',$1,'The storage is full')
       on conflict (code) do update set cleared_at=null,told_to=excluded.told_to,detail=excluded.detail`,
      [name],
    );
    await page.goto('/operator');
    const service = page.locator('section').filter({ hasText: t.opsServiceTitle });
    const line = service.getByRole('listitem').filter({ hasText: t.svc_backup_failed });
    await expect(line).toContainText(t.svc_backup_failed_do);
    // An English reason starts on the same side as the words around it.
    const edge = (text: string) =>
      line.getByText(text).evaluate((item, rtl) => {
        const words = document.createRange();
        words.selectNodeContents(item);
        const { left, right } = words.getBoundingClientRect();
        return Math.round(rtl ? right : left);
      }, locale === 'ar');
    expect(Math.abs((await edge('The storage is full')) - (await edge(t.svc_backup_failed)))).toBeLessThan(3);
    await expect(line).toContainText(fill(t.opsWith, { name }));
    await expect(page.getByText(t.copyRestoredNever)).toBeVisible();
    const form = page.locator('section').filter({ hasText: t.opsContactTitle });
    await form.getByRole('combobox').selectOption({ label: name });
    await form.getByRole('button', { name: t.opsContactSave, exact: true }).click();
    await expect(async () => {
      await page.reload();
      await expect(form.getByRole('combobox')).toHaveValue(id, { timeout: 3000 });
    }).toPass();
    await staff.screen('operator-alerts');
    await asOwner('update operators set takes_alerts=false where user_id=$1', [id]);
    await asOwner("update service_alerts set cleared_at=now() where code='backup-failed'");
    expect(staff.problems).toEqual([]);
    await page.context().close();
  });
}
