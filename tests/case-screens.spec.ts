import { expect, test, type Locator, type Page } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

const password = 'case-screen-only-password';
const picture = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-D9, PH-D10, PH-D11 · a payment that a customer reports and a customer's cases work in ${locale}, ${theme} theme`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(300_000);
    const problems: string[] = [];
    const origin = new URL(info.project.use.baseURL!).origin;
    const prepare = async (screen: Page) => {
      screen.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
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
    const get = async (path: string) =>
      (await page.request.get(path, { headers: { 'x-workspace': workspace } })).json();
    const screen = (name: string, on: Page) =>
      checkScreen(on, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const button = (name: string, within: Page | Locator) =>
      within.getByRole('button', { name, exact: true });
    const summary = (name: string, within: Page | Locator) =>
      within.locator('summary').getByText(name, { exact: true });
    const sees = (text: string | RegExp, within: Page | Locator) =>
      expect(within.getByText(text).first()).toBeVisible();
    const starts = (text: string) => new RegExp(`${text.split(/[\u2068{(]/)[0].trim()}`);

    await post('/api/auth/sign-up/email', {
      email: `cases-${crypto.randomUUID()}@example.test`,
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
      const screen = await desk.newPage();
      await prepare(screen);
      await post('/api/auth/sign-up/email', { email, name, password }, screen);
      await act({ action: 'join', token: url.split('.').at(-1) }, screen);
      await post('/api/learning', { action: 'mark', mark: 'welcome' }, screen);
      return screen;
    };
    const rep = await join('Sam Rep', 'agent');
    const money = await join('Finn Finance', 'finance');
    const { colleagues } = await get('/api/workspace');
    const sam = colleagues.find(({ name }: { name: string }) => name === 'Sam Rep').user_id;
    const { conversation } = (await get('/api/inbox')).rows[0];
    await act({ action: 'assign', conversation, member: sam, note: 'Knows this customer' });

    // Nobody can say that a customer paid before there is something to pay.
    await rep.goto(`/inbox/${conversation}`);
    await expect(rep.getByLabel(t.compose)).toBeVisible();
    const tools = rep.locator('.composer-tools');
    await expect(button(t.saysPaid, tools)).toHaveCount(0);
    const offer = async (name: string) => {
      await summary(t.addDeal, rep).click();
      await rep.getByLabel(t.dealName).fill(name);
      await button(t.addDeal, rep).click();
      const sold = rep.getByRole('article', { name, exact: true });
      await summary(t.prepareOffer, sold).click();
      await button(t.quote, sold).click();
      await button(t.copyDraft, sold).click();
      await button(t.send, rep).click();
      await expect(rep.getByLabel(t.compose)).toHaveValue('');
      return sold;
    };
    const deal = await offer('City bike');

    // One tap beside the reply. The order says who passed it on, and takes a picture as a hint.
    await button(t.saysPaid, tools).click();
    await sees(t.claimSent, rep);
    await expect(button(t.saysPaid, rep)).toHaveCount(0);
    const order = deal.locator('.order');
    await sees(starts(t.claimOpen), order);
    await expect(deal.getByText(t.paymentDue, { exact: true }).first()).toBeVisible();
    await summary(t.proofAdd, order).click();
    await sees(t.proofHelp, order);
    await order
      .getByLabel(t.proofUpload)
      .setInputFiles({ name: 'transfer.png', mimeType: 'image/png', buffer: picture });
    await button(t.addFile, order).click();
    const proof = (within: Page | Locator) =>
      within.getByRole('link', { name: fill(t.proofOpen, { name: 'transfer.png' }) });
    await expect(proof(order)).toBeVisible();
    // The same picture is offered again, because it is one of this chat's files now.
    await summary(t.proofChange, order).click();
    await expect(button(`${t.proofUse}: transfer.png`, order)).toBeVisible();
    await screen('chat-claim', rep);

    // Finance is told, sees the picture without the chat, and says why nothing was found.
    await money.goto('/today');
    await money.getByRole('link', { name: new RegExp(t.noticeClaim) }).click();
    await expect(money).toHaveURL(/\/sales\/review/);
    const told = money.getByRole('region', { name: t.claimsTitle });
    await sees(/Sam Rep/, told);
    const address = await proof(told).getAttribute('href');
    expect((await money.request.get(address!)).ok()).toBeTruthy();
    await summary(t.claimFound, told).click();
    await expect(told.getByLabel(t.paymentReference)).toBeVisible();
    await screen('review-claim', money);
    await summary(t.claimNotFound, told).focus();
    await money.keyboard.press('Enter');
    await told.getByLabel(t.claimNotFoundWhy).fill('Nothing on the statement');
    await money.keyboard.press('Enter');
    await sees(t.nothingToReview, money);
    await money.goto('/today');
    await expect(money.getByRole('link', { name: new RegExp(t.noticeClaim) })).toHaveCount(0);

    // The rep reads the reason and can pass it on again, from the order this time.
    await sees(/Nothing on the statement/, order);
    await button(t.saysPaid, order).click();
    await sees(starts(t.claimOpen), order);

    // The owner finds the payment. From then on the order has a reference and an owner everywhere.
    await page.goto('/sales');
    await page.locator('a[href="/sales/review"]').click();
    await summary(t.claimFound, page).click();
    await expect(page.getByText('\\u', { exact: false })).toHaveCount(0);
    await screen('review-claim-owner', page);
    await page.getByLabel(t.paymentMethod).selectOption('bank');
    await page.getByLabel(t.paymentReference).fill('TRANSFER-88');
    await button(t.confirmPayment, page).click();
    await sees(t.nothingToReview, page);
    await page.goto('/sales');
    await page.getByLabel(t.searchDeals).fill('transfer-88');
    const line = page.locator('.lines > li').filter({ hasText: 'City bike' });
    await sees(/TRANSFER-88/, line);
    await sees(starts(t.orderOwner), line);
    await screen('sales-orders', page);
    await sees(/TRANSFER-88/, order);
    await sees(/Sam Rep/, order);

    // The rep opens a case about that order and gives it to the owner. Sales messages say that they wait.
    const here = rep.getByRole('region', { name: t.cases, exact: true });
    await summary(t.caseOpen, here).click();
    await here.getByLabel(t.caseAbout).selectOption({ label: locale === 'en' ? 'Refund' : 'استرداد المبلغ' });
    await here.getByLabel(t.caseWrong).fill('The wheel is bent');
    await here.getByLabel(t.caseOrder).selectOption({ index: 1 });
    await here.getByLabel(t.caseOwner).selectOption({ label: 'Olive Owner' });
    await here.getByLabel(t.caseWhen).selectOption('specific');
    await here.getByLabel(t.time, { exact: true }).fill('2040-01-01T10:00');
    await button(t.caseOpen, here).click();
    const mine = here.locator('.case');
    await sees('The wheel is bent', mine);
    await sees(t.caseHolds, here);
    await sees(t.caseHolds, rep.getByRole('region', { name: t.followupsHere }));
    await screen('chat-case', rep);

    // The owner is told, answers, and closes it with the keyboard alone.
    await page.goto('/today');
    await sees(t.cases, page.getByRole('region', { name: t.workQueues }));
    await page.getByRole('link', { name: new RegExp(t.noticeCase) }).click();
    await expect(page).toHaveURL(/\/cases/);
    const one = page.locator('.case');
    await sees('The wheel is bent', one);
    await summary(t.caseUpdate, one).click();
    await one.getByLabel(t.caseNew).fill('Asked for a photo');
    // A colleague adds something meanwhile. It shows at once, and what is being written stays.
    const [{ id }] = (await get('/api/cases')).rows;
    await post(
      '/api/cases',
      { action: 'update', case: id, note: 'Rang the customer', due: '2040-03-01T10:00:00Z' },
      rep,
    );
    await sees('Rang the customer', one);
    await expect(one.getByLabel(t.caseNew)).toHaveValue('Asked for a photo');
    await one.getByLabel(t.caseStatus).selectOption('waiting');
    await button(t.caseSave, one).click();
    await sees('Asked for a photo', one);
    await sees(t.caseIsWaiting, one);
    // What the colleague changed meanwhile stands, though the form was opened before that.
    expect((await get('/api/cases')).rows[0].due_at).toMatch(/^2040-03-01T10:00/);
    // The line starts on the side the screen reads from, whatever script the name is in.
    await expect(one.getByRole('link').first()).toHaveCSS('direction', locale === 'ar' ? 'rtl' : 'ltr');
    await screen('cases', page);
    await summary(t.caseClose, one).focus();
    await page.keyboard.press('Enter');
    await one.getByLabel(t.caseHow).fill('Sent a new wheel');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await sees(t.casesMineNone, page);
    await expect(mine).toBeHidden();
    await expect(rep.getByText(t.caseHolds)).toHaveCount(0);
    await screen('cases-empty', page);
    await button(t.casesClosed, page).click();
    await sees('Sent a new wheel', one);
    await one
      .locator('summary')
      .filter({ hasText: starts(t.caseHistory) })
      .click();
    await sees('Asked for a photo', one);
    await summary(t.caseReopen, one).click();
    await one.getByLabel(t.caseWhyAgain).fill('The new one is bent too');
    await button(t.caseReopen, one).click();
    await sees(t.casesClosedNone, page);
    await button(t.casesOpen, page).click();
    await sees('The new one is bent too', one);
    await one.getByRole('link').first().click();
    await page.getByRole('link', { name: t.openCustomer }).click();
    await expect(page).toHaveURL(/\/customers\//);
    await expect(page.getByLabel(t.compose)).toHaveCount(0);
    await sees('The new one is bent too', page.getByRole('region', { name: t.cases, exact: true }));
    await screen('customer-case', page);

    // With two unpaid offers the rep says which one was paid.
    await offer('Bell');
    const second = await offer('Lock');
    await summary(t.saysPaid, tools).click();
    const which = tools.getByRole('group', { name: t.saysPaidWhich }).getByRole('button');
    await expect(which).toHaveCount(2);
    // Both offers are for the same thing at the same price, so only the order number tells them apart.
    expect(new Set(await which.allTextContents()).size).toBe(2);
    await which.last().focus();
    await rep.keyboard.press('Enter');
    await sees(t.claimSent, rep);
    await expect(rep.getByText(starts(t.claimOpen))).toHaveCount(1);
    await expect(button(t.saysPaid, rep.getByRole('article', { name: /^(Bell|Lock)$/ }))).toHaveCount(1);
    await expect(second).toBeVisible();

    // The categories are the business's own words.
    await page.goto('/settings/cases');
    await summary(t.categoryAdd, page).click();
    // The rows below keep a form of their own, which stays closed.
    const adding = page.locator('form').filter({ has: button(t.categoryAdd, page) });
    await adding.locator('input[name="en"]').fill('Lost key');
    await adding.locator('input[name="ar"]').fill('مفتاح مفقود');
    await button(t.categoryAdd, adding).click();
    const [added, other] = locale === 'en' ? ['Lost key', 'Something else'] : ['مفتاح مفقود', 'موضوع آخر'];
    await expect(button(`${t.stageHide}: ${added}`, page)).toBeVisible();
    await button(`${t.stageHide}: ${other}`, page).click();
    await expect(button(`${t.stageShow}: ${other}`, page)).toBeVisible();
    await page
      .locator('summary')
      .filter({ hasText: `${t.stageEdit}: ${added}` })
      .click();
    await screen('case-categories', page);
    await button(`${t.stageShow}: ${other}`, page).click();
    await expect(button(`${t.stageHide}: ${other}`, page)).toBeVisible();

    // Without a connection the list says so, and tries again when asked.
    await page.goto('/today');
    await page.route('**/api/cases?**', (route) => route.abort());
    await page
      .getByRole('link', { name: starts(t.cases) })
      .first()
      .click();
    await sees(t.casesLoadError, page);
    await page.unroute('**/api/cases?**');
    // Automatic retry can resolve between unrouting and clicking, detaching the fault button.
    await button(t.retry, page)
      .click()
      .catch((error: unknown) => {
        if (!/detached|not visible|timeout/i.test(String(error))) throw error;
      });
    await sees('The new one is bent too', page);

    expect(problems.filter((problem) => !/ERR_FAILED/.test(problem))).toEqual([]);
  });
