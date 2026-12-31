import { writeFileSync } from 'node:fs';
import { expect, test, type Browser, type Locator, type Page, type TestInfo } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { asOwner } from './people';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.skip(!process.env.CRM_TEST_DATABASE_URL, 'only the database owner can appoint an operator');

const origin = (info: TestInfo) => new URL(info.project.use.baseURL!).origin;
const password = 'operator-screens-only-password';

async function someone(browser: Browser, info: TestInfo, locale: 'en' | 'ar', theme: 'light' | 'dark') {
  const context = await browser.newContext({
    baseURL: origin(info),
    reducedMotion: 'reduce',
    colorScheme: theme,
  });
  await context.addCookies([{ name: 'crm-locale', value: locale, url: origin(info) }]);
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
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
  test(`PH-W1 and PH-W9 · the operator opens, limits, bills, suspends and restores a business in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const staff = await someone(browser, info, locale, theme);
    const admin = await someone(browser, info, locale, theme);
    const tag = crypto.randomUUID().slice(0, 6);
    const [name, planName] = [`Harbour Bicycles ${tag}`, `By agreement ${tag}`];
    const { email } = await admin.join('First Admin');
    const { page } = staff;
    const operator = await staff.join('Service Staff');

    // Nobody else finds the page.
    await page.goto('/operator/businesses');
    await staff.sees(t.operatorDenied);
    await asOwner('insert into operators (user_id) values ($1)', [operator.id]);

    // With no business of their own they land in the console, not on the form for opening one.
    await page.goto('/today');
    await expect(page).toHaveURL(/\/operator$/);

    // A plan that is agreed by hand.
    await page.goto('/operator/plans');
    const add = page.locator('details').filter({ has: page.getByText(t.handAdd, { exact: true }) });
    await add.locator('summary').click();
    await add.getByLabel(t.handName).fill(planName);
    await add.getByLabel(t.handSeatPrice).fill('15');
    await add.getByLabel(t.handCurrency).selectOption('GBP');
    await add.getByLabel(t.opsLimitChannels, { exact: true }).fill('3');
    await staff.button(t.opsSavePlan, add).click();
    await expect(page.locator('strong').filter({ hasText: planName })).toBeVisible();

    // The keyboard reaches the page from the console.
    await page.goto('/operator');
    const door = page.getByRole('link', { name: t.bizTitle, exact: true });
    await door.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: t.bizTitle, level: 1 })).toBeVisible();

    // A failed load says so and can be tried again.
    await page.route('**/api/operator/businesses', (route) => route.abort());
    await page.reload();
    await staff.sees(t.bizLoadError);
    await page.unroute('**/api/operator/businesses');
    await staff.button(t.retry).click();

    const create = page
      .locator('details')
      .filter({ has: page.getByLabel(t.bizAdmin) })
      .first();
    if ((await create.getAttribute('open')) === null) await create.locator('summary').first().click();
    await create.getByLabel(t.business).fill(name);
    await create.getByLabel(t.bizAdmin).fill(email);
    await create.getByLabel(t.currency).selectOption('GBP');
    await create.getByLabel(t.timeZone).selectOption('UTC');
    await create.getByRole('radio', { name: t.bizByHand }).check();
    await expect(create.getByLabel(t.handSeats)).toBeVisible();
    const plans = create.locator('select[name="plan"]');
    if (await plans.count()) await plans.selectOption({ label: planName });
    await create.getByLabel(t.handSeats).fill('4');
    await create.getByLabel(t.handMonths).fill('6');
    await create.getByLabel(fill(t.handAmount, { currency: '' }).split('\u2068')[0].trim()).fill('360');
    await create.getByLabel(t.payAlready).check();
    await create.getByLabel(t.payReference).fill('TR-2201');
    await create.getByLabel(t.planSeats, { exact: true }).fill('4');
    await create.getByLabel(t.bizNumbers).fill('1');
    await staff.screen('business-new');
    await staff.button(t.bizCreate, create).click();
    const shared = page.getByRole('textbox', { name: `${t.linkToShare}: ${name}` });
    await expect(shared).toHaveValue(/#|\?/);
    const link = await shared.inputValue();
    const row = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name }) });
    await expect(row).toContainText(t.bizWaiting);
    await expect(row).toContainText(email);

    // The first admin takes the business over with that link.
    await admin.page.goto(link);
    await admin.button(t.accept).click();
    await expect(admin.page.getByRole('heading', { name: t.today })).toBeVisible();
    await admin.page.goto('/settings/plan');
    await expect(admin.page.getByRole('heading', { name: planName })).toBeVisible();
    await admin.sees(t.handHelp);
    await admin.sees('TR-2201');
    await expect(admin.button(t.planStop)).toHaveCount(0);
    await admin.screen('plan-by-hand');

    await page.reload();
    await expect(row).toContainText(t.bizSeats);
    await expect(row).toContainText(t.bizAtWork);
    await row.locator('summary').filter({ hasText: t.bizCaps }).click();
    await row.getByLabel(t.planSeats, { exact: true }).fill('1');
    await staff.button(t.bizSaveCaps, row).click();
    await expect(row).toContainText(t.bizFull);

    // Suspending reaches a page that is already open.
    await admin.page.goto('/inbox');
    await row.locator('summary').filter({ hasText: t.bizSuspend }).click();
    const reason = 'The transfer for this period has not arrived';
    await row.getByLabel(t.bizReason).fill(reason);
    await staff.button(t.bizSuspend, row).click();
    await expect(row).toContainText(reason);
    await staff.screen('businesses');
    const stopped = admin.page.getByRole('heading', { name: fill(t.holdTitle, { business: name }) });
    await expect(stopped).toBeVisible({ timeout: 20_000 });
    await admin.sees(reason);
    await admin.screen('suspended');
    await admin.button(t.holdCheck).click();
    await admin.sees(t.holdStill);
    await expect(admin.page.getByRole('navigation')).toHaveCount(0);

    await staff.button(`${t.bizRestore}: ${name}`, row).click();
    await staff.button(t.bizRestore, page.getByRole('dialog')).click();
    await expect(row).not.toContainText(reason);
    await admin.button(t.holdCheck).click();
    await expect(stopped).toHaveCount(0);

    // Renewing and the history of payments.
    await page.goto('/operator/plans');
    const account = page
      .getByRole('listitem')
      .filter({ has: page.locator('summary').filter({ hasText: t.handHistory }) })
      .filter({ hasText: name });
    await account.locator('summary').filter({ hasText: t.handRenew }).click();
    await expect(account.getByLabel(t.handSeats)).toHaveValue('4');
    await account.getByLabel(t.handMonths).fill('12');
    await account.getByLabel(fill(t.handAmount, { currency: '' }).split('\u2068')[0].trim()).fill('700');
    await staff.button(t.handRenew, account).click();
    await staff.sees(t.saved);
    const history = account
      .locator('details')
      .filter({ has: page.locator('summary').filter({ hasText: t.handHistory }) })
      .first();
    if (!(await history.evaluate((el: HTMLDetailsElement) => el.open)))
      await history.locator('summary').first().click();
    await expect(account.locator('summary').filter({ hasText: t.payRecord })).toBeVisible();
    await account.locator('summary').filter({ hasText: t.payRecord }).click();
    await account.getByLabel(t.payReference).first().fill('TR-2202');
    await staff.button(t.paySave, account).first().click();
    await expect(account).toContainText('TR-2202');
    await account.locator('summary').filter({ hasText: t.payRefund }).first().click();
    await account
      .getByLabel(fill(t.refundAmount, { currency: 'GBP' }))
      .first()
      .fill('50');
    await staff.button(t.payRefund, account).first().click();
    const back = new RegExp(fill(t.invoiceRefunded, { amount: '.*50.*' }));
    await expect(account).toContainText(back);
    await staff.screen('plans-by-hand');
    await admin.page.goto('/settings/plan');
    await admin.sees(back);
    await admin.screen('plan-refunded');

    for (const one of [staff, admin]) {
      writeFileSync(info.outputPath('problems.txt'), one.problems.join('\n'));
      // The refusals and the broken load above are answers the page asked for, and the browser logs each one.
      expect(one.problems.filter((text) => !/40[34]|Failed to fetch|ERR_FAILED/.test(text))).toEqual([]);
      await one.page.context().close();
    }
  });
