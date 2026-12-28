import { expect, test, type Locator } from '@playwright/test';
import { ar, en } from '../app/language';
import { live } from '../playwright.config';
import { signMerchant } from '../src/merchant';
import { fakeMeta } from './fake-meta';
import { button, fill, liveApp } from './live-app';
import { checkScreen } from './screens';

test.use({ baseURL: live.origin, actionTimeout: 20_000 });
const app = liveApp(test);
let meta: Awaited<ReturnType<typeof fakeMeta>>;
test.beforeAll(async () => void (meta = await fakeMeta(live.metaPort)));
test.afterAll(() => meta.close());

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-T4, PH-T5 · an owner connects a dataset, sees who reports which sale, and settles what is not certain, in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(300_000);
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const shop = await app.shop(page, locale);
    const post = (path: string, data: object) => app.post(page, path, data, shop.workspace);
    const act = (action: object) => post('/api/workspace', action);
    const dataset = String(Math.floor(1e14 + Math.random() * 8e14));
    const told = () => meta.events.filter((one) => one.dataset === dataset);
    const sees = (text: string, within: Locator = page.locator('main')) =>
      expect(within.getByText(text).first()).toBeVisible();
    const save = async () => {
      await button(page, t.cvSave).click();
      await expect(page.getByText(t.saved, { exact: true }).first()).toBeVisible();
    };
    const row = (customer: string) => page.locator('li.rehearsal-row').filter({ hasText: customer });

    const { key } = await post('/api/integrations', {
      ...{ action: 'commerce-site', endpoint: null, paymentLink: null },
    });
    const { products } = await shop.read('/api/workspace');
    const pay = async (called: string, how: 'chat' | 'website') => {
      const customer = shop.customer(called);
      await customer.says('Is it still for sale?', {
        content_attributes: {
          referral: { source_type: 'ad', source_id: '1201', ctwa_clid: `click-${called}` },
        },
      });
      const chat = () =>
        shop
          .read('/api/inbox')
          .then(({ rows }) => rows.find(({ name }: { name: string }) => name === called)?.conversation);
      await expect.poll(chat).toBeTruthy();
      const conversation = await chat();
      const { id } = await act({ action: 'opportunity', conversation, name: `Bicycle for ${called}` });
      const quote = await act({ action: 'quote', opportunity: id, product: products[0].id });
      const { messages } = await shop.read(`/api/conversations/${conversation}`);
      await act({
        ...{ action: 'reply', conversation, text: quote.url, lastMessage: messages.at(-1).id },
        request: crypto.randomUUID(),
      });
      await expect.poll(() => customer.got().length).toBe(1);
      if (how === 'chat') {
        const { id: payment } = await post('/api/sales', {
          ...{ action: 'record-payment', ref: quote.ref, method: 'cash', reference: `cash-${called}` },
          paidAt: new Date().toISOString(),
        });
        await post('/api/sales', { action: 'review-payment', payment, approve: true });
        return quote.ref as string;
      }
      const raw = JSON.stringify({
        ...{ id: crypto.randomUUID(), occurredAt: new Date().toISOString(), event: 'payment' },
        ...{ ref: quote.ref, orderId: `shop-${called}`, amount: quote.offer.amount, currency: 'GBP' },
      });
      const time = String(Math.floor(Date.now() / 1000));
      const answer = await page.request.post(`/api/webhooks/merchant/${shop.workspace}`, {
        headers: {
          'content-type': 'application/json',
          'x-event-time': time,
          'x-event-signature': signMerchant(key, time, raw),
        },
        data: raw,
      });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return quote.ref as string;
    };

    // Nothing is connected, and the screen says what is needed.
    await page.goto('/settings');
    await page.getByRole('link', { name: t.salesToMeta, exact: true }).first().click();
    await sees(t.salesToMetaHelp);
    await expect(page.getByRole('heading', { name: t.cvLog })).toHaveCount(0);
    await screen('conversions-empty');
    await page.getByLabel(t.cvDataset).fill(dataset);
    await page.getByLabel(t.cvToken).fill('a-token-from-events-manager');
    await page.getByLabel(t.cvTestCode).fill('TEST42');
    await page.getByLabel(t.cvConsent).uncheck();
    await save();
    await sees(t.cvIsOff);
    await sees(t.cvNone);
    await page.getByLabel(t.cvOn, { exact: false }).last().check();
    await save();
    await sees(t.cvWebsiteThem);
    await sees(t.cvChatUs);
    await sees(t.cvTesting);
    // The stored token stays, and never comes back to the screen.
    await expect(page.getByLabel(t.cvToken)).toHaveValue('');
    await sees(t.cvTokenKept);
    await button(page, t.cvTry).click();
    await sees(t.cvTryTaken);
    expect(told().map(({ body }) => [body.test_event_code, body.data[0].event_name])).toEqual([
      ['TEST42', 'TestEvent'],
    ]);

    // One sale of each kind: taken, the website's own, unanswered, and refused.
    const ref = await pay('Amira', 'chat');
    await expect.poll(() => told().length).toBe(2);
    await pay('Basil', 'website');
    meta.failEvents('lost');
    await pay('Carim', 'chat');
    await expect.poll(() => told().length).toBe(3);
    meta.failEvents({ code: 190 });
    await pay('Dalia', 'chat');
    await expect.poll(() => told().length).toBe(4);
    await expect
      .poll(async () =>
        (await shop.read('/api/conversions')).rows.map(({ state }: { state: string }) => state),
      )
      .toEqual(['failed', 'unsure', 'skipped', 'sent']);
    await page.reload();
    await sees(t.cvSent, row('Amira'));
    await sees(t.cvTest, row('Amira'));
    await sees(t.cvWhyWebsiteSends, row('Basil'));
    await sees(t.cvUnsureHelp, row('Carim'));
    await sees(t.cvWhyToken, row('Dalia'));
    await row('Amira').locator('summary').click();
    await sees('trace-yes', row('Amira'));
    await sees(t.cvHasClick, row('Amira'));
    await screen('conversions-log');

    await page.locator('main').getByLabel(t.cvShow).selectOption('not_sent');
    await expect(page.locator('li.rehearsal-row')).toHaveCount(1);
    await page.locator('main').getByLabel(t.cvShow).selectOption('all');

    // The repairs name the refused token, and a new one sends the sale that waited for it.
    await page.goto('/sales/review');
    await sees(t.whyConversions);
    await page.goto('/settings/conversions');
    await page.getByLabel(t.cvToken).fill('a-second-token-from-events-manager');
    await save();
    // Saving takes the token off the screen, and the answer shows up by itself.
    await expect(page.getByLabel(t.cvToken)).toHaveValue('');
    await expect.poll(() => told().length).toBe(5);
    await sees(t.cvSent, row('Dalia'));

    // Somebody looked at Meta, and says with the keyboard that the unanswered one had arrived.
    await row('Carim').getByRole('button', { name: t.cvArrived }).focus();
    await page.keyboard.press('Enter');
    await sees(fill(t.cvSettledBy, { name: '\u2068Mona Owner\u2069' }), row('Carim'));
    expect(told()).toHaveLength(5);

    await page.goto(`/overview/evidence?order=${ref}`);
    await sees(t.eviMeta);
    await sees(t.cvPurchase);
    await screen('conversions-evidence');

    // Removing the connection takes the token away and keeps the log.
    await page.goto('/settings/conversions');
    await button(page, t.cvRemove).click();
    await button(page.getByRole('dialog'), t.remove).click();
    await expect(page.getByRole('heading', { name: t.cvWho })).toHaveCount(0);
    await expect(page.locator('li.rehearsal-row')).toHaveCount(4);
    expect(problems).toEqual([]);
  });
