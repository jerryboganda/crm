import { expect, test } from '@playwright/test';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

const password = 'settings-overview-password';

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`the settings say what is set up, and are found by what they do, in ${locale}, ${theme} theme`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(120_000);
    const origin = new URL(info.project.use.baseURL!).origin;
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const post = async (at: typeof page, path: string, data: object, workspace = '') => {
      const answer = await at.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const email = `overview-${locale}-${crypto.randomUUID()}@example.test`;
    await post(page, '/api/auth/sign-up/email', { email, name: 'Overview Owner', password });
    const { id: workspace } = await post(page, '/api/workspace', {
      ...{ action: 'create', name: 'Paper shop', locale, currency: 'GBP', timeZone: 'UTC' },
      template: 'retail',
    });

    await page.goto('/settings/overview');
    await expect(page.getByRole('heading', { level: 1, name: t.settingsOverview })).toBeVisible();
    const main = page.locator('#settings-page');
    const row = (name: string) => main.locator('.overview-line').filter({ hasText: name });
    // The shop starts with items of its own and with nobody but the owner.
    await expect(row(t.catalogue)).toContainText(t.settingsReady);
    await expect(row(t.team).first()).toContainText(t.settingsMissing);
    await checkScreen(page, 'settings-overview', (file) => info.outputPath(`${file}-${locale}.png`));
    await row(t.team).first().click();
    await expect(page.getByRole('heading', { level: 1, name: t.team })).toBeVisible();

    // A setting is found by its name, and the arrow keys and Enter reach it.
    const menu = page.getByRole('navigation', { name: t.settings, exact: true });
    const find = menu.getByRole('searchbox', { name: t.settingsFind });
    await find.fill(t.labels);
    await expect(menu.getByRole('link', { name: t.labels, exact: true })).toBeVisible();
    await expect(menu.getByRole('link', { name: t.webAddress, exact: true })).toHaveCount(0);
    await find.press('ArrowDown');
    await expect(menu.getByRole('link').first()).toBeFocused();
    await find.fill(t.ratesTitle);
    await find.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: t.ratesTitle })).toBeVisible();
    await expect(find).toHaveValue('');
    // Someone who learned the other language finds it by that word too.
    await find.fill(locale === 'en' ? ar.ratesTitle : en.ratesTitle);
    await expect(menu.getByRole('link', { name: t.ratesTitle, exact: true })).toBeVisible();
    await find.fill('zzzz');
    await expect(menu.getByRole('status')).toHaveText(t.settingsNone);
    expect(problems).toEqual([]);

    // A manager sees only what a manager can open.
    const other = await browser.newContext({ baseURL: origin, colorScheme: theme, reducedMotion: 'reduce' });
    await other.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const lead = await other.newPage();
    const second = `overview-lead-${locale}-${crypto.randomUUID()}@example.test`;
    await post(lead, '/api/auth/sign-up/email', { email: second, name: 'Overview Lead', password });
    const invited = await post(
      page,
      '/api/workspace',
      { action: 'invite', role: 'manager', email: second },
      workspace,
    );
    const token = new URL(invited.url).hash.split('.')[1];
    await post(lead, '/api/workspace', { action: 'join', token }, workspace);
    await lead.goto('/settings/overview');
    await expect(lead.getByRole('heading', { level: 1, name: t.settingsOverview })).toBeVisible();
    const seen = lead.locator('.overview-line');
    await expect(seen.filter({ hasText: t.catalogue })).toBeVisible();
    await expect(seen.filter({ hasText: t.look })).toHaveCount(0);
    await checkScreen(lead, 'settings-overview-lead', (file) => info.outputPath(`${file}-${locale}.png`));
    await other.close();
  });
