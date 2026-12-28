import { expect, test, type Locator, type Page } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';
import { periodOf } from '../src/target-periods';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

const password = 'target-screen-only-password';

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-R6, PH-R8, PH-R9 · targets, the owner of a sale and commission work in ${locale}, ${theme} theme`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(300_000);
    const problems: string[] = [];
    const origin = new URL(info.project.use.baseURL!).origin;
    const prepare = async (screen: Page) => {
      screen.on('pageerror', (error) => problems.push(error.message));
      await screen.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
      await screen.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    };
    await prepare(page);
    let workspace = '';
    const post = async (path: string, data: object, from = page) => {
      const answer = await from.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const act = (action: object, from = page) => post('/api/workspace', action, from);
    const get = async (path: string, from = page) =>
      (await from.request.get(path, { headers: { 'x-workspace': workspace } })).json();
    const screen = (name: string, on: Page) =>
      checkScreen(on, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const button = (name: string, within: Page | Locator) =>
      within.getByRole('button', { name, exact: true });
    const summary = (name: string, within: Page | Locator) =>
      within.locator('summary').getByText(name, { exact: true });
    const sees = (text: string | RegExp, within: Page | Locator) =>
      expect(within.getByText(text).first()).toBeVisible();
    const starts = (text: string) => new RegExp(text.split(/[\u2068{]/)[0].trim());

    await post('/api/auth/sign-up/email', {
      email: `targets-${crypto.randomUUID()}@example.test`,
      name: 'Olive Owner',
      password,
    });
    workspace = (
      await act({
        action: 'create',
        name: 'Bicycle shop',
        locale,
        currency: 'GBP',
        timeZone: 'UTC',
        template: 'retail',
      })
    ).id;
    const join = async (name: string, role: string, permissions?: string[]) => {
      const email = `${role}-${crypto.randomUUID()}@example.test`;
      const { url } = await act({ action: 'invite', email, role, ...(permissions && { permissions }) });
      const desk = await browser.newContext({ baseURL: origin });
      const joined = await desk.newPage();
      await prepare(joined);
      await post('/api/auth/sign-up/email', { email, name, password }, joined);
      await act({ action: 'join', token: url.split('.').at(-1) }, joined);
      return joined;
    };
    const rep = await join('Sam Rep', 'agent');
    await join('Kit Rep', 'agent');
    // One of the two managers may not verify payments, and still decides who sold something.
    const verifies = locale === 'en';
    const mia = await join('Mia Manager', 'manager', verifies ? undefined : []);
    await act({ action: 'team', name: 'North', members: [] });
    const { colleagues, products } = await get('/api/workspace');
    const sam = colleagues.find(({ name }: { name: string }) => name === 'Sam Rep').user_id;
    const { conversation } = (await get('/api/inbox')).rows[0];
    await act({ action: 'assign', conversation, member: sam, note: 'Knows this customer' });

    // Before anything is set the page says so, and never shows a nought in its place.
    await page.goto('/sales');
    await page.getByRole('link', { name: t.targetsLink, exact: true }).first().click();
    const lineOf = (name: string, within = page) => within.locator('tr').filter({ hasText: name });
    await expect(lineOf('Sam Rep').getByText(t.targetNotSet, { exact: true })).toHaveCount(3);
    await expect(page.getByRole('heading', { name: t.commissionTitle })).toHaveCount(0);

    await page.getByRole('link', { name: t.targetsSet, exact: true }).click();
    await sees(t.setTargetNone, page);
    await sees(t.commissionOff, page);
    await button(t.setTargetSave, page).focus();
    await page.keyboard.press('Enter');
    await sees(t.setTargetNeed, page);
    const form = page.locator('form').filter({ has: button(t.setTargetSave, page) });
    const aim = async (whom: string, deals: string, value: string) => {
      await form.getByRole('combobox', { name: t.setTargetFor, exact: true }).selectOption({ label: whom });
      await form.getByLabel(t.setTargetDeals).fill(deals);
      await form.getByLabel(fill(t.setTargetMoney, { currency: 'GBP' })).fill(value);
      await form.getByLabel(fill(t.setTargetMoney, { currency: 'GBP' })).press('Enter');
    };
    const targets = page.locator('.lines > li');
    // Digits as they are typed in this language.
    await aim('Sam Rep', locale === 'ar' ? '٣' : '3', '1000');
    await expect(targets).toHaveCount(1);
    await aim('North', '2', '');
    await expect(targets).toHaveCount(2);
    await aim(t.targetBusiness, '', '5000.50');
    await expect(targets).toHaveCount(3);
    await aim('Kit Rep', '', '1.234');
    await sees(fill(t.amountInvalid, { digits: new Intl.NumberFormat(locale).format(2) }), form);
    await screen('set-targets', page);

    // Commission is off until there is a rule.
    const month = periodOf('month', new Date().toISOString().slice(0, 10));
    const before = periodOf('month', month.from, -1);
    const rule = page.locator('form').filter({ has: button(t.commissionSave, page) });
    await rule.getByLabel(t.setTargetFrom).fill(before.from);
    await rule.getByLabel(t.commissionRate).fill('101');
    await button(t.commissionSave, rule).click();
    await sees(t.commissionRateWrong, rule);
    await rule.getByLabel(t.commissionRate).fill('7.5');
    await button(t.commissionSave, rule).click();
    await expect(page.getByText(t.commissionOff)).toHaveCount(0);

    // One that has not begun can be taken back, and the question says what follows.
    await rule.getByRole('combobox', { name: t.setTargetFor }).selectOption({ label: 'Kit Rep' });
    await rule.getByLabel(t.setTargetFrom).fill(periodOf('month', month.from, 1).from);
    await rule.getByLabel(t.commissionRate).fill('9');
    await button(t.commissionSave, rule).click();
    await page.getByRole('button', { name: new RegExp(`^${t.commissionEnd}.*Kit Rep`) }).click();
    await sees(t.commissionEndLater, page.getByRole('dialog'));
    await button(t.commissionEnd, page.getByRole('dialog')).click();
    await sees(fill(t.commissionEnds, { name: 'Kit Rep' }), page);

    // Sam sells, the money is confirmed, and the sale is Sam's.
    const deal = await act({ action: 'opportunity', conversation, name: 'City bike' }, rep);
    const quote = await act({ action: 'quote', opportunity: deal.id, product: products[0].id }, rep);
    await rep.goto(`/inbox/${conversation}`);
    await rep.getByLabel(t.compose).fill(quote.url);
    await button(t.send, rep).click();
    await expect(rep.getByLabel(t.compose)).toHaveValue('');
    const paid = await post(
      '/api/sales',
      {
        action: 'record-payment',
        ref: quote.ref,
        method: 'bank',
        reference: 'BANK-1',
        paidAt: new Date().toISOString(),
      },
      rep,
    );
    await post('/api/sales', { action: 'review-payment', payment: paid.id, approve: true });

    // A rep sees their own figures and nothing about anyone else.
    await rep.goto('/sales/targets');
    await sees(t.targetsOwnHelp, rep);
    const share = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
    await sees(`${t.targetDeals}: ${share.format(0.333)}`, rep);
    await sees(t.commissionEstimate, rep);
    await expect(rep.getByText('Kit Rep')).toHaveCount(0);
    await expect(rep.getByRole('link', { name: t.targetsSet })).toHaveCount(0);
    await screen('own-results', rep);
    await rep.goto('/settings/targets');
    await sees(t.denied, rep);

    // Sam says that Kit sold it. With the keyboard alone.
    await rep.goto(`/inbox/${conversation}`);
    const order = rep.locator('.order').first();
    await sees(starts(t.orderNumber), order);
    await summary(t.ownerAsk, order).focus();
    await rep.keyboard.press('Enter');
    await order.getByLabel(t.ownerTo).selectOption({ label: 'Kit Rep' });
    await order.getByLabel(t.ownerWhy).fill('Kit showed the bike');
    // The whole screen is looked at once the request stands: a change of width closes the form.
    await order.screenshot({ path: info.outputPath(`ask-owner-${locale}.png`) });
    await order.getByLabel(t.ownerWhy).press('Enter');
    await sees(t.ownerSent, rep);
    await sees(starts(t.ownerReason), order);
    await expect(summary(t.ownerAsk, order)).toHaveCount(0);

    await mia.goto('/sales');
    await mia.getByRole('link', { name: starts(t.ownerRequests) }).click();
    const request = mia.locator('.reviews > li').filter({ hasText: 'Kit showed the bike' });
    await expect(request).toBeVisible();
    await screen('new-owner', mia);
    await button(t.ownerApprove, request).focus();
    await mia.keyboard.press('Enter');
    await sees(t.ownerRequestsNone, mia);
    await expect(order.getByText(starts(t.ownerApproved)).first()).toBeVisible();
    await screen('owner-trace', rep);

    // The sale and its commission stand under Kit now, and under Sam no longer.
    await page.goto('/sales/targets');
    const cell = (name: string) => lineOf(name).getByRole('cell').first();
    const number = new Intl.NumberFormat(locale);
    await expect(cell('Kit Rep')).toHaveText(number.format(1));
    await expect(cell('Sam Rep')).toHaveText(number.format(0));
    const commission = page.getByRole('region', { name: t.commissionTitle });
    await expect(commission.locator('li')).toHaveCount(1);
    await sees('Kit Rep', commission);
    await expect(button(t.commissionClose, commission)).toHaveCount(0);
    await summary(t.repHow, page).click();
    await screen('results', page);

    // Each figure opens the sales behind it, and leads back to the same period.
    for (const [open, title] of [
      [cell('Kit Rep').getByRole('link'), t.targetDeals],
      [lineOf(t.targetBusiness).getByRole('cell').nth(1).getByRole('link'), t.repPaidOrders],
      [commission.locator('.money-sum').getByRole('link'), t.commissionTitle],
    ] as const) {
      await open.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
      await expect(page.locator('.lines > li')).toHaveCount(1);
      await sees(products[0].name, page);
      if (title === t.commissionTitle) await screen('commission-sales', page);
      await page.getByRole('link', { name: t.recBack }).click();
      await expect(cell('Kit Rep')).toHaveText(number.format(1));
    }
    await expect(cell('Sam Rep').getByRole('link')).toHaveCount(0);

    // Last month is over, so the owner may close it, and it says from then on that it stands.
    await button(t.targetBack, page).click();
    await sees(t.commissionNone, commission);
    await button(t.commissionClose, commission).click();
    await button(t.commissionClose, page.getByRole('dialog')).click();
    await sees(starts(t.commissionClosedBy), commission);
    await expect(button(t.commissionClose, commission)).toHaveCount(0);
    await button(t.targetNow, page).click();
    await sees(t.commissionEstimate, commission);
    await button(t.targetWeek, page).click();
    await expect(lineOf('Kit Rep').getByText(t.targetNotSet, { exact: true })).toHaveCount(3);
    await expect(commission).toHaveCount(0);

    // A target that ends reads "Not set" again.
    await page.goto('/settings/targets');
    await page.getByRole('button', { name: new RegExp(`^${t.setTargetRemove}.*Sam Rep`) }).click();
    await button(t.setTargetRemove, page.getByRole('dialog')).click();
    await expect(
      page.getByRole('button', { name: new RegExp(`^${t.setTargetRemove}.*Sam Rep`) }),
    ).toHaveCount(0);

    // A line that drops says so and tries again.
    await page.route('**/api/targets?*', (route) => route.abort());
    await page.goto('/sales/targets');
    await sees(t.targetsLoadError, page);
    await page.unroute('**/api/targets?*');
    await button(t.retry, page).click();
    await expect(lineOf('Sam Rep').getByText(t.targetNotSet, { exact: true })).toHaveCount(3);

    await page.goto('/settings/activity');
    for (const text of [t.did_ownerChanged, t.did_target, t.did_commission, t.did_commissionClosed])
      await sees(text, page);
    expect(problems).toEqual([]);
  });
