import { expect, test, type Locator } from '@playwright/test';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;

for (const [locale, theme, t] of looks)
  test(`5.09 · a visitor can play a sale and reach the door in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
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
    const log: string[] = [];
    const press = async (target: Locator, outcome: () => Promise<unknown>) => {
      const name = ((await target.textContent()) ?? '').trim();
      await target.focus();
      await page.keyboard.press('Enter');
      await outcome();
      log.push(name);
    };
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: t.landingTitle })).toBeVisible();
    await screen('landing');
    const sale = page.getByRole('region', { name: t.saleTitle });
    await press(button(t.saleSendOffer), () => expect(sale.getByText(t.saleChecked)).toBeVisible());
    await press(button(t.salePay), () => expect(sale.getByText(/45/)).toHaveCount(2));
    await press(button(t.saleDeliver), () => expect(sale.getByText(t.saleThanks)).toBeVisible());
    await screen('landing-sold');
    await press(button(t.saleAgain), () => expect(sale.getByText(t.saleThanks)).toHaveCount(0));

    const people = page.locator('.morning-list > li');
    for (const left of [3, 2, 1, 0])
      await press(button(t.morningAnswer), () => expect(people).toHaveCount(left));
    await screen('landing-empty');
    await press(button(t.morningReset), () => expect(people).toHaveCount(4));

    await page
      .getByRole('radio', {
        name: theme === 'dark' ? t.themeLight : t.themeDark,
      })
      .check();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme === 'dark' ? 'light' : 'dark');
    await press(button(t.language), () =>
      expect(page.locator('html')).toHaveAttribute('dir', locale === 'en' ? 'rtl' : 'ltr'),
    );
    const other = locale === 'en' ? ar : en;
    await expect(page.getByRole('heading', { level: 1, name: other.landingTitle })).toBeVisible();
    // The sign-in screen asks who is there and is told nobody, which the browser logs as a 401.
    expect(problems).toEqual([]);
    await press(page.getByRole('link', { name: other.landingCreate }).first(), () =>
      expect(page.getByRole('heading', { name: other.signUp })).toBeVisible(),
    );
    await page.goto('/');
    await press(page.getByRole('link', { name: other.signIn }), () =>
      expect(page.getByRole('heading', { name: other.signIn })).toBeVisible(),
    );
    console.log(log.join(' | '));
    await context.close();
  });

test('5.09 · old invitation and reset links still arrive, and staff skip the front page', async ({
  page,
}, info) => {
  const origin = new URL(info.project.use.baseURL!).origin;
  await page.goto(`/#invite=${crypto.randomUUID()}.${'0'.repeat(64)}`);
  await expect(page.getByText(en.invitationNotice)).toBeVisible();
  await expect(page).toHaveURL(`${origin}/today`);
  await page.goto('/?checkout=abc');
  await expect(page).toHaveURL(/\/today/);
  const joined = await page.request.post('/api/auth/sign-up/email', {
    headers: { origin },
    data: {
      email: `front-${crypto.randomUUID()}@example.test`,
      name: 'Front',
      password: 'front-page-password',
    },
  });
  expect(joined.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page).toHaveURL(`${origin}/today`);
  expect(await (await page.request.get('/robots.txt')).text()).toContain('Disallow: /');
});
