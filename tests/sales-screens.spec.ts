import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { stageLabels } from '../app/stages';
import { signMerchant } from '../src/merchant';
import { fakeSite } from './fake-site';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

type Words = typeof en;
const languages = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;

/** Signs somebody up with one business, and gives short names to what the specs do on screen. */
async function visit(
  page: Page,
  info: TestInfo,
  locale: 'en' | 'ar',
  theme: 'light' | 'dark',
  t: Words,
  template: 'retail' | 'education',
) {
  const problems: string[] = [];
  const log: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
  const origin = new URL(info.project.use.baseURL!).origin;
  let workspace = '';
  const post = async (path: string, data: object) => {
    const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
    expect(answer.ok(), await answer.text()).toBeTruthy();
    return answer.json();
  };
  await post('/api/auth/sign-up/email', {
    email: `sales-${crypto.randomUUID()}@example.test`,
    name: 'Sales Owner',
    password: 'sales-screen-only-password',
  });
  workspace = (
    await post('/api/workspace', {
      action: 'create',
      name: 'Harbour goods',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template,
    })
  ).id;
  await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  const button = (name: string, within: Page | Locator = page) =>
    within.getByRole('button', { name, exact: true });
  const summary = (name: string, within: Page | Locator = page) =>
    within.locator('summary').getByText(name, { exact: true });
  const sees = (text: string | RegExp, within: Page | Locator = page) =>
    expect(within.getByText(text).first()).toBeVisible();
  const press = async (target: Locator, outcome: () => Promise<unknown>) => {
    const name = await target.evaluate((element) =>
      (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 70),
    );
    await target.click();
    await outcome();
    log.push(`${new URL(page.url()).pathname.replace(/[a-f0-9-]{36}/, ':id')} | ${name}`);
  };
  const screen = (name: string) =>
    checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
  const addDeal = async (name: string) => {
    await summary(t.addDeal).click();
    await page.getByLabel(t.dealName).fill(name);
    await button(t.addDeal).click();
    const deal = page.getByRole('article', { name });
    await expect(deal).toBeVisible();
    return deal;
  };
  const openChat = async () => {
    await page.goto('/inbox');
    await page.locator('.thread-row a, a.thread-row').first().click();
    await expect(page.getByLabel(t.compose)).toBeVisible();
  };
  /** Prepares the offer already filled in on the form, sends it, and answers with the customer's link. */
  const send = async (deal: Locator) => {
    await button(t.quote, deal).click();
    await button(t.copyDraft, deal).click();
    const text = await page.getByLabel(t.compose).inputValue();
    await button(t.send).click();
    await expect(page.getByLabel(t.compose)).toHaveValue('');
    return new URL(text.match(/https?:\S+\/pay\/\S+/)![0]).pathname;
  };
  const finish = () => {
    writeFileSync(info.outputPath(`clicks-${locale}.txt`), log.join('\n'));
    expect(problems).toEqual([]);
  };
  return {
    workspace: () => workspace,
    post,
    button,
    summary,
    sees,
    press,
    screen,
    addDeal,
    openChat,
    send,
    finish,
    problems,
  };
}

for (const [locale, theme, t] of languages)
  test(`PH-D10 · a reference that another way of paying already has is asked about before it is saved in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    const crm = await visit(page, info, locale, theme, t, 'retail');
    const { button, summary, sees, press } = crm;
    await crm.openChat();
    const pay = async (name: string, method: string, reference: string) => {
      const deal = page.getByRole('article', { name });
      await press(summary(t.recordPayment, deal), () =>
        expect(deal.getByLabel(t.paymentReference)).toBeVisible(),
      );
      await deal.getByLabel(t.paymentMethod).selectOption(method);
      await deal.getByLabel(t.paymentReference).fill(reference);
      return button(t.recordPayment, deal);
    };
    for (const name of ['First tray', 'Second tray']) {
      const deal = await crm.addDeal(name);
      await press(summary(t.prepareOffer, deal), () => expect(button(t.quote, deal)).toBeVisible());
      const list = deal.getByRole('combobox', { name: t.product, exact: true });
      await list.selectOption(
        (await list.locator('option[value]:not([value=""])').first().getAttribute('value'))!,
      );
      await crm.send(deal);
    }
    await press(await pay('First tray', 'bank', 'TRANSFER-88'), () => sees(/TRANSFER-88/));

    const record = await pay('Second tray', 'wallet', 'transfer-88');
    const question = page.getByRole('dialog', { name: fill(t.sameReference, { method: t.payBank }) });
    await press(record, () => expect(question).toBeVisible());
    // Going back saves nothing and keeps what was typed.
    await press(button(t.cancel, question), () => expect(question).toHaveCount(0));
    const second = page.getByRole('article', { name: 'Second tray' });
    await expect(second.getByLabel(t.paymentReference)).toHaveValue('transfer-88');
    await press(button(t.recordPayment, second), () => expect(question).toBeVisible());
    await crm.screen('same-reference');
    await press(button(t.countBoth, question), () => expect(question).toHaveCount(0));
    await expect(second.getByText(/transfer-88/).first()).toBeVisible();

    // Whoever confirms them reads it on both.
    await page.goto('/sales/review');
    for (const method of [t.payBank, t.payWallet]) await sees(fill(t.referenceAlso, { method }));
    await crm.screen('review-same-reference');
    // The browser writes down each question as a refused request.
    crm.problems.splice(0, crm.problems.length, ...crm.problems.filter((text) => !text.includes('409')));
    crm.finish();
  });

for (const [locale, theme, t] of languages)
  test(`S1.10, 2.08 and 2.10 · a shop sells, reviews, sends and refunds in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const crm = await visit(page, info, locale, theme, t, 'retail');
    const { button, summary, sees, press } = crm;

    // Catalogue: a counted item that has to be sent, an edit, and a recount.
    await page.goto('/settings/catalogue');
    await button(t.addProduct).click();
    const add = page.locator('form').filter({ has: page.getByRole('heading', { name: t.addProduct }) });
    await add.getByLabel(t.name, { exact: true }).fill('Oak tray');
    await add.getByLabel(t.sku, { exact: true }).fill('TRAY-1');
    await add.locator('input[name="price"]').fill('40.00');
    // What few items need waits behind one press.
    await summary(t.moreAboutItem, add).click();
    await add.getByLabel(t.inclusionsField).fill('Gift box\nCare card');
    await add.getByLabel(t.needsDispatch).check();
    await add.getByLabel(t.countsStock).check();
    await add.getByLabel(t.stockLeft).fill('5');
    const tray = page.locator('.lines > li').filter({ hasText: 'TRAY-1' });
    await press(button(t.saveProduct, add), () => sees(fill(t.inStock, { count: '5' }), tray));
    await press(tray.locator('summary').filter({ hasText: t.change }), () =>
      expect(tray.locator('input[name="price"]')).toHaveValue('40.00'),
    );
    await tray.locator('input[name="stock"]').fill('3');
    await press(button(t.saveStock, tray), () => sees(fill(t.inStock, { count: '3' }), tray));
    await expect(tray.locator('textarea')).toHaveValue('Gift box\nCare card');
    await tray.locator('input[name="price"]').fill('42.50');
    await tray.getByLabel(t.priceUntil).fill('2040-01-01T10:00');
    await press(button(t.saveProduct, tray), () => sees(/42[.,]50/, tray));
    await crm.screen('catalogue-stock');

    // Offer: two items, delivery, address.
    await crm.openChat();
    const deal = await crm.addDeal('Tray order');
    await press(summary(t.prepareOffer, deal), () =>
      expect(deal.getByRole('combobox', { name: t.product, exact: true })).toBeVisible(),
    );
    const trayValue = await deal
      .locator('option')
      .filter({ hasText: 'Oak tray' })
      .first()
      .getAttribute('value');
    await deal.getByRole('combobox', { name: t.product, exact: true }).selectOption(trayValue!);
    await sees(/Gift box/, deal);
    await deal.getByLabel(t.quantity).fill('2');
    await press(button(t.addItem, deal), () =>
      expect(deal.getByRole('combobox', { name: fill(t.item, { number: '2' }), exact: true })).toBeVisible(),
    );
    await press(button(fill(t.removeItem, { number: '2' }), deal), () =>
      expect(deal.getByRole('combobox', { name: t.product, exact: true })).toBeVisible(),
    );
    await deal.locator('input[name="delivery"]').fill('nonsense');
    await press(button(t.quote, deal), () => expect(deal.getByRole('alert')).toBeVisible());
    await deal.locator('input[name="delivery"]').fill('5');
    await deal.locator('textarea[name="deliverTo"]').fill('1 Quay Street');
    await page.screenshot({ path: info.outputPath(`offer-form-${locale}.png`) });
    const address = await crm.send(deal);

    // The customer's page, with no payment page connected yet.
    const customer = await page
      .context()
      .browser()!
      .newContext({ baseURL: new URL(page.url()).origin });
    const theirs = await customer.newPage();
    const theirProblems: string[] = [];
    theirs.on('console', (message) => message.type() === 'error' && theirProblems.push(message.text()));
    theirs.on('pageerror', (error) => theirProblems.push(error.message));
    await theirs.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    await theirs.goto(address);
    await expect(theirs.locator('main')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
    await expect(theirs.getByText(t.payAsk)).toBeVisible();
    await expect(theirs.locator('.pay-total')).toContainText(/90[.,]00/);
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);
    await checkScreen(theirs, 'pay-open', shot);
    const other = locale === 'en' ? ar : en;
    await theirs.getByRole('button', { name: t.language, exact: true }).click();
    await expect(theirs.getByText(other.payAsk)).toBeVisible();
    await theirs.getByRole('button', { name: other.language, exact: true }).click();

    // Staff record the bank transfer. It waits for a person, then the sale counts.
    const order = deal.locator('.order');
    await press(summary(t.recordPayment, order), () =>
      expect(order.getByLabel(t.paymentReference)).toBeVisible(),
    );
    await order.getByLabel(t.paymentMethod).selectOption('bank');
    await order.getByLabel(t.paymentReference).fill('TRANSFER-77');
    await order.getByLabel(t.paymentNote).fill('Seen on the statement');
    await press(button(t.recordPayment, order), () => sees(/TRANSFER-77/, order));
    await expect(deal.getByText(t.paymentDue, { exact: true }).first()).toBeVisible();

    await press(page.getByRole('link', { name: t.sales, exact: true }), () =>
      expect(page.getByRole('heading', { name: t.sales, exact: true })).toBeVisible(),
    );
    await expect(page.locator('.money-steps > div').nth(1)).toContainText(/90[.,]00/);
    await press(page.locator('a[href="/sales/review"]'), () => sees(/TRANSFER-77/));
    await crm.screen('review-payment');
    await press(summary(t.refusePayment), () => expect(page.getByLabel(t.refuseWhy)).toBeVisible());
    await press(button(t.confirmPayment), () => sees(t.nothingToReview));
    await crm.screen('review-empty');

    // The customer sees it paid, then on its way.
    await theirs.reload();
    await expect(theirs.getByRole('heading', { name: t.payDone })).toBeVisible();
    await checkScreen(theirs, 'pay-done', shot);
    await crm.openChat();
    await press(summary(t.markSent, order), () => expect(order.getByLabel(t.tracking)).toBeVisible());
    await order.getByLabel(t.carrier).fill('Harbour Post');
    await order.getByLabel(t.tracking).fill('HP-900');
    await press(button(t.markSent, order), () => sees(/HP-900/, order));
    await theirs.reload();
    await expect(theirs.getByRole('heading', { name: t.payShipped })).toBeVisible();
    await expect(theirs.getByText('HP-900')).toBeVisible();
    await press(button(t.markDelivered, order), () => expect(button(t.markDelivered, order)).toHaveCount(0));
    await press(summary(t.recordRefund, order), () =>
      expect(order.locator('input[name="amount"]')).toBeVisible(),
    );
    await order.locator('input[name="amount"]').fill('10');
    await order.getByLabel(t.refundReference).fill('BACK-1');
    await order.getByLabel(t.refundWhy).fill('Scratched corner');
    await press(button(t.recordRefund, order), () => sees(/10[.,]00/, order));
    await crm.screen('order-delivered');

    // How they found us.
    await press(summary(t.heardAsk), () => expect(page.getByLabel(t.heardWhere)).toBeVisible());
    await page.getByLabel(t.heardWhere).selectOption('friend');
    await press(button(t.heardAsk), () => sees(new RegExp(t.heardTold)));

    // Sales: filters, search and the board.
    await crm.addDeal('Second order');
    await crm.addDeal('Third order');
    await page.goto('/sales');
    await sees('Third order');
    await expect(page.locator('.money-steps > div').nth(2)).toContainText(/80[.,]00/);
    await crm.screen('sales');
    await page.getByRole('searchbox').fill('Second');
    await expect(page).toHaveURL(/q=Second/);
    await expect(page.getByText('Third order')).toHaveCount(0);
    await press(button(t.clearChoices), () => sees('Third order'));
    await press(page.locator('summary').filter({ hasText: t.dealFilters }), () =>
      expect(page.getByRole('combobox', { name: t.stage, exact: true })).toBeVisible(),
    );
    await page.getByRole('combobox', { name: t.stage, exact: true }).selectOption('Fulfilled');
    await expect(page.getByText('Third order')).toHaveCount(0);
    await sees('Tray order');
    await page.getByLabel(t.openedFrom).fill('2020-01-01');
    await page.getByLabel(t.openedUntil).fill('2020-01-02');
    await sees(t.noDealsMatch);
    await crm.screen('sales-filters');
    await press(button(t.clearChoices), () => sees('Third order'));

    await press(button(t.asBoard), () => expect(page.locator('.board')).toBeVisible());
    const column = (name: string) => page.getByRole('region', { name, exact: true });
    const card = (name: string) => page.locator('.board-card').filter({ hasText: name });
    await crm.screen('sales-board');
    await card('Second order').getByRole('combobox').selectOption('Interested');
    await expect(column(t.interested).getByRole('link', { name: 'Second order' })).toBeVisible();
    await press(button(t.undo), () =>
      expect(column(t.new).getByRole('link', { name: 'Second order' })).toBeVisible(),
    );
    await expect(card('Tray order').getByRole('combobox')).toHaveCount(0);

    // Dragging, with motion on, because reduced motion turns the flight off but must not turn dragging off.
    for (const reducedMotion of ['reduce', 'no-preference'] as const) {
      await page.emulateMedia({ reducedMotion, colorScheme: theme });
      await page.reload();
      const name = reducedMotion === 'reduce' ? 'Second order' : 'Third order';
      await card(name).scrollIntoViewIfNeeded();
      await card(name).locator('.small').first().hover();
      const from = (await card(name).boundingBox())!;
      await page.mouse.move(from.x + from.width / 2, from.y + from.height - 90);
      await page.mouse.down();
      await page.mouse.move(from.x + from.width / 2 + 20, from.y + from.height - 70, { steps: 5 });
      const drop = page.locator('.board-tray [data-drop="Interested"]');
      await expect(drop).toBeVisible();
      await page.waitForTimeout(300);
      const to = (await drop.boundingBox())!;
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
      await expect(drop).toHaveClass(/is-over/);
      if (reducedMotion === 'reduce')
        await page.screenshot({ path: info.outputPath(`board-drag-${locale}.png`) });
      await page.mouse.up();
      await expect(column(t.interested).getByRole('link', { name: name })).toBeVisible();
      await expect(page).toHaveURL(/\/sales\?view=board/);
      await expect(button(t.undo)).toBeVisible();
    }
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    await card('Third order').getByRole('combobox').selectOption('Lost');
    await expect(page.getByRole('dialog', { name: t.markLost })).toBeVisible();
    await crm.screen('board-lost');
    await press(button(t.cancel, page.getByRole('dialog')), () =>
      expect(column(t.interested).getByRole('link', { name: 'Third order' })).toBeVisible(),
    );
    await card('Third order').getByRole('combobox').selectOption('Lost');
    await press(button(t.lossPrice, page.getByRole('dialog')), () =>
      expect(column(t.lost).getByRole('link', { name: 'Third order' })).toBeVisible(),
    );
    await press(button(t.asList), () => expect(page.locator('.board')).toHaveCount(0));

    // Finance staff see the money and the review page, but no customer and no way into a chat.
    const email = `finance-${crypto.randomUUID()}@example.test`;
    const invitation = await crm.post('/api/workspace', { action: 'invite', email, role: 'finance' });
    const origin = new URL(page.url()).origin;
    const desk = await page.context().browser()!.newContext({ baseURL: origin });
    const clerk = await desk.newPage();
    await clerk.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const call = async (path: string, data: object) => {
      const answer = await clerk.request.post(path, {
        headers: { origin, 'x-workspace': crm.workspace() },
        data,
      });
      expect(answer.ok(), await answer.text()).toBeTruthy();
    };
    await call('/api/auth/sign-up/email', {
      email,
      name: 'Fin Clerk',
      password: 'sales-screen-only-password',
    });
    await call('/api/workspace', { action: 'join', token: invitation.url.split('.').at(-1) });
    await desk.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    await clerk.goto('/sales');
    await expect(clerk.getByText('Tray order')).toBeVisible();
    await expect(clerk.getByLabel(t.dealName)).toBeVisible();
    await expect(clerk.getByText('Sam Example')).toHaveCount(0);
    await expect(clerk.locator('#main a[href^="/inbox"]')).toHaveCount(0);
    await clerk.getByRole('button', { name: t.asBoard, exact: true }).click();
    await expect(clerk.locator('.board-card')).toHaveCount(3);
    await expect(clerk.locator('.board-card select')).toHaveCount(0);
    await checkScreen(clerk, 'sales-finance', shot);
    await clerk.locator('a[href="/sales/review"]').click();
    await expect(clerk.getByText(t.nothingToReview)).toBeVisible();
    await desk.close();

    // Every customer sentence avoids course words in a shop.
    await expect(page.locator('body')).not.toContainText(/course|student|دورة|طالب/i);
    await customer.close();
    expect(theirProblems).toEqual([]);
    crm.finish();
  });

for (const [locale, theme, t] of languages)
  test(`2.01, 2.02, 2.04 to 2.09 · a connected website sets prices, accounts and payments in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const crm = await visit(page, info, locale, theme, t, 'education');
    const { button, summary, sees, press } = crm;
    const site = await fakeSite();
    try {
      site.offers = [
        {
          id: 'PACK-3M',
          name: 'Three month pack',
          amount: 9000,
          regularAmount: 12000,
          currency: 'GBP',
          region: 'United Kingdom',
          inclusions: ['Two mock tests'],
          validUntil: '2040-01-01T00:00:00Z',
        },
        {
          id: 'OLD',
          name: 'Last year pack',
          amount: 7000,
          currency: 'GBP',
          validUntil: '2020-01-01T00:00:00Z',
        },
      ];
      site.accounts = [
        { id: 'a-1', hint: 'S••• (Leeds)', phone: '+447700900123' },
        { id: 'a-2', hint: 'M••• (York)', phone: '+447700900123' },
      ];

      // Connect it.
      await page.goto('/settings/connections');
      await page.getByLabel(t.shopAddress).fill('https://user:pass@shop.example.test');
      await press(button(t.saveSite), () => sees(t.siteInvalid));
      await page.getByLabel(t.shopAddress).fill(site.address);
      const saved = page.waitForResponse(
        (answer) => answer.url().endsWith('/api/integrations') && answer.request().method() === 'POST',
      );
      await press(button(t.saveSite), () => expect(page.getByLabel(t.copyKeyNow)).toBeVisible());
      const answer = await (await saved).json();
      site.key = answer.key;
      const { webhook } = answer.connected.find((item: { kind: string }) => item.kind === 'commerce');
      expect(await page.getByLabel(t.copyKeyNow).inputValue()).toBe(site.key);
      await crm.screen('connections-site');
      await page.reload();
      await press(button(t.checkSite), () => sees(t.comparing));
      const event = async (fields: object) => {
        const raw = JSON.stringify({
          id: crypto.randomUUID(),
          occurredAt: new Date().toISOString(),
          ...fields,
        });
        const time = String(Math.floor(Date.now() / 1000));
        const got = await page.request.post(new URL(webhook).pathname, {
          headers: {
            'content-type': 'application/json',
            'x-event-time': time,
            'x-event-signature': signMerchant(site.key, time, raw),
          },
          data: raw,
        });
        expect(got.ok(), await got.text()).toBeTruthy();
      };

      await page.goto('/settings/hours');
      await page.getByLabel(t.delayLimit).fill('2');
      await page.getByLabel(t.delayUnit).selectOption('hours');
      await press(button(t.saveLimit), () => sees(t.saved));
      await crm.screen('settings-delay');

      // Two people share this number, so the website's answer is only ever a choice.
      await crm.openChat();
      await summary(t.addPhone).click();
      await page.getByLabel(t.phone, { exact: true }).fill('+44 7700 900123');
      await button(t.addPhone).click();
      await sees('+447700900123');
      const accounts = page.getByRole('region', { name: t.linkedAccounts });
      await press(summary(t.findAccount, accounts), () =>
        expect(accounts.getByLabel(t.findBy)).toBeVisible(),
      );
      const phone = await accounts
        .locator('option')
        .filter({ hasText: '447700900123' })
        .getAttribute('value');
      await accounts.getByLabel(t.findBy).selectOption(phone!);
      await press(button(t.findAccount, accounts), () => sees(t.accountChoices, accounts));
      await expect(accounts.getByText('S••• (Leeds)')).toBeVisible();
      await page.screenshot({ path: info.outputPath(`account-choice-${locale}.png`) });
      await press(accounts.getByRole('button', { name: `${t.askSignIn}: S••• (Leeds)` }), () =>
        expect(accounts.getByLabel(t.signInLink)).toBeVisible(),
      );
      await event({
        event: 'registration',
        account: { id: 'a-1', hint: 'Sam Example' },
        link: site.links.at(-1)!.link,
      });
      await expect(accounts.getByText(new RegExp(t.linkedBySignIn))).toBeVisible();

      // An offer at today's price for that account.
      const deal = await crm.addDeal('Course place');
      await press(summary(t.prepareOffer, deal), () => sees(/United Kingdom/, deal));
      await sees(/120[.,]00/, deal);
      await press(deal.locator('summary').filter({ hasText: fill(t.notAvailableNow, { count: '1' }) }), () =>
        sees('Last year pack', deal.locator('.lines')),
      );
      await page.screenshot({ path: info.outputPath(`offer-site-${locale}.png`) });
      site.down = true;
      await summary(t.prepareOffer, deal).click();
      await press(summary(t.prepareOffer, deal), () => sees(t.siteUnavailable, deal));
      site.down = false;
      await press(button(t.retry, deal), () => sees(/United Kingdom/, deal));
      // The same form inside the phone sheet.
      await page.setViewportSize({ width: 390, height: 844 });
      await button(t.customerAndOffers).click();
      const sheet = page.getByRole('dialog');
      await summary(t.prepareOffer, sheet).click();
      await sees(/United Kingdom/, sheet);
      await page.waitForTimeout(400);
      const held = await sheet.evaluate((box) => box.scrollWidth - box.clientWidth);
      expect(held, 'the offer form is wider than the phone sheet').toBeLessThanOrEqual(0);
      await page.screenshot({ path: info.outputPath(`offer-phone-${locale}.png`) });
      await button(t.close, sheet).click();
      await page.setViewportSize({ width: 1280, height: 800 });
      await summary(t.prepareOffer, deal).click();
      await sees(/United Kingdom/, deal);
      const address = await crm.send(deal);
      const ref = address.split('/').at(-1)!;

      // The customer's page hands over to the website and comes back unpaid until the website says so.
      const customer = await page
        .context()
        .browser()!
        .newContext({ baseURL: new URL(page.url()).origin });
      const theirs = await customer.newPage();
      await theirs.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
      await theirs.route('https://shop.example.test/**', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<title>Checkout</title>' }),
      );
      await theirs.goto(address);
      await theirs.getByRole('button', { name: t.payNow }).click();
      await expect(theirs).toHaveURL(`https://shop.example.test/checkout/${ref}`);
      await theirs.goto(address);
      await expect(theirs.getByText(t.payWaiting)).toBeVisible();
      await expect(theirs.getByRole('heading', { name: t.payDone })).toHaveCount(0);
      await checkScreen(theirs, 'pay-waiting', (file) => info.outputPath(`${file}-${locale}.png`));
      await theirs.goto('/pay/00000000-0000-4000-8000-000000000000');
      // Nothing says whose link it was, so the page opens in the browser's language.
      await expect(theirs.getByRole('heading', { name: en.payMissing })).toBeVisible();
      if (locale === 'ar') await theirs.getByRole('button', { name: en.language, exact: true }).click();
      await expect(theirs.getByRole('heading', { name: t.payMissing })).toBeVisible();
      // The title follows the new language a moment after the page does.
      await expect(theirs).toHaveTitle(t.payMissing);
      await checkScreen(theirs, 'pay-missing', (file) => info.outputPath(`${file}-${locale}.png`));

      const money = { orderId: 'web-1', amount: 9000, currency: 'GBP' };
      await event({ event: 'payment', ref, ...money });
      await expect(deal.locator('.stage')).toHaveText(t[stageLabels.Paid]);
      await event({ event: 'activation', orderId: 'web-1', accessUntil: '2040-05-01T00:00:00Z' });
      await expect(deal.locator('.stage')).toHaveText(t[stageLabels.Active]);
      await event({ event: 'refund', orderId: 'web-1', refundId: 'r-1', amount: 2000, currency: 'GBP' });
      await expect(deal.locator('.order')).toContainText(/20[.,]00/);
      await customer.close();

      // A payment nobody can place, and one that does not add up.
      await event({ event: 'payment', orderId: 'web-9', amount: 5000, currency: 'GBP' });
      const second = await crm.addDeal('Second place');
      await summary(t.prepareOffer, second).click();
      const next = (await crm.send(second)).split('/').at(-1);
      await event({ event: 'payment', ref: next, orderId: 'web-2', amount: 100, currency: 'GBP' });
      await page.goto('/sales/review');
      await expect(page.locator('.reviews > li')).toHaveCount(2);
      await crm.screen('review-reports');
      const wrong = page.locator('.reviews > li').filter({ hasText: 'web-2' });
      await press(summary(t.closeReport, wrong), () => expect(wrong.getByLabel(t.closeWhy)).toBeVisible());
      await wrong.getByLabel(t.closeWhy).fill('Test charge');
      await press(button(t.closeReport, wrong), () => expect(wrong).toHaveCount(0));
      const lone = page.locator('.reviews > li').filter({ hasText: 'web-9' });
      await press(summary(t.countSale, lone), () => expect(lone.getByLabel(t.belongsTo)).toBeVisible());
      await lone.getByLabel(t.belongsTo).fill('Second');
      await press(lone.getByRole('button', { name: `${t.countSale}: Second place` }), () =>
        sees(t.nothingToReview),
      );
      await press(button(t.compareSite), () => sees(t.comparing));

      await page.goto('/sales');
      await expect(page.locator('.money-steps > div').nth(2)).toContainText(/120[.,]00/);
      await page.goto('/customers');
      await page.locator('#main a[href^="/customers/"]').first().click();
      await expect(page.getByRole('heading', { name: t.history })).toBeVisible();
      await crm.screen('customer-orders');
      await press(accounts.getByRole('button', { name: new RegExp(t.unlinkAccount) }), () =>
        expect(page.getByRole('dialog')).toBeVisible(),
      );
      await press(button(t.unlinkAccount, page.getByRole('dialog')), () => sees(t.noAccounts, accounts));
      // The refused address and the silent website are answers this test asks for.
      const asked = crm.problems.filter((text) => /status of (400|502)/.test(text));
      expect(asked).toHaveLength(2);
      crm.problems.splice(0, crm.problems.length, ...crm.problems.filter((text) => !asked.includes(text)));
      crm.finish();
    } finally {
      await site.stop();
    }
  });
