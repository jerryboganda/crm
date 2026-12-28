import { expect, test, type Locator, type Page } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { signMerchant } from '../src/merchant';
import { fakeSite } from './fake-site';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`PH-T1, PH-T3, PH-T7 · an owner follows a sale back to its ad and settles its source in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(300_000);
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    const origin = new URL(info.project.use.baseURL!).origin;
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    let workspace = '';
    const headers = () => ({ origin, 'x-workspace': workspace });
    const post = async (path: string, data: object) => {
      const answer = await page.request.post(path, { headers: headers(), data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const act = (action: object) => post('/api/workspace', action);
    const get = async (path: string) => (await page.request.get(path, { headers: headers() })).json();
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const button = (name: string, within: Page | Locator = page) =>
      within.getByRole('button', { name, exact: true });
    const summary = (name: string, within: Page | Locator = page) =>
      within.locator('summary').getByText(name, { exact: true });
    const sees = (text: string | RegExp, within: Page | Locator = page) =>
      expect(within.getByText(text).first()).toBeVisible();
    const region = (name: string) =>
      page.locator('section.section').filter({ has: page.getByRole('heading', { name, exact: true }) });

    await post('/api/auth/sign-up/email', {
      email: `attribution-${crypto.randomUUID()}@example.test`,
      name: 'Olive Owner',
      password: 'attribution-screen-only-password',
    });
    workspace = (
      await act({
        ...{ action: 'create', name: 'Bicycle shop', locale, currency: 'GBP' },
        ...{ timeZone: 'UTC', template: 'retail' },
      })
    ).id;
    const site = await fakeSite();
    try {
      const connect = async (endpoint: string | null) =>
        (await post('/api/integrations', { action: 'commerce-site', endpoint, paymentLink: null })).key;
      // Without an address the items of this app are for sale, and the website still reports payments.
      const key = await connect(null);
      const { products } = await get('/api/workspace');
      const conversation = (await get('/api/inbox')).rows[0].conversation as string;
      const sold = async (name: string) => {
        const { id } = await act({ action: 'opportunity', conversation, name });
        const quote = await act({ action: 'quote', opportunity: id, product: products[0].id });
        const { messages } = await get(`/api/conversations/${conversation}`);
        await act({
          ...{ action: 'reply', conversation, text: quote.url, lastMessage: messages.at(-1).id },
          request: crypto.randomUUID(),
        });
        return quote as { ref: string; offer: { amount: number } };
      };

      // The report before anything was sold or imported.
      await page.goto('/overview/campaigns');
      await sees(t.attPlatformsNone);
      await sees(fill(t.repWindow, { days: locale === 'ar' ? '30 يومًا' : '30 days' }));

      const unknown = await sold('Helmet');
      await act({ action: 'sandbox-payment', ref: unknown.ref });
      const { ref, offer } = await sold('City bicycle');
      const raw = JSON.stringify({
        ...{ id: crypto.randomUUID(), occurredAt: new Date().toISOString(), event: 'payment', ref },
        ...{ orderId: 'shop-1', amount: offer.amount, currency: 'GBP' },
        visit: {
          address:
            'https://shop.example.test/bicycles?utm_source=facebook&utm_medium=cpc&utm_campaign=Spring&campaign_id=1201&ad_id=1203',
        },
      });
      const time = String(Math.floor(Date.now() / 1000));
      const told = await page.request.post(`/api/webhooks/merchant/${workspace}`, {
        headers: {
          'content-type': 'application/json',
          'x-event-time': time,
          'x-event-signature': signMerchant(key, time, raw),
        },
        data: raw,
      });
      expect(told.ok(), await told.text()).toBeTruthy();

      // A campaign that nobody has claimed yet opens its orders as well.
      await page.goto('/overview/campaigns');
      await region(t.repCampaigns)
        .getByRole('row')
        .nth(1)
        // The one paying customer stands beside the one paid order.
        .getByRole('link', { name: '1', exact: true })
        .and(page.locator('[href*="measure=advertised"]'))
        .click();
      await expect(page.getByRole('heading', { name: t.recAdvertised, exact: true })).toBeVisible();
      await sees('Spring');
      await expect(page.getByText(t.eviOpen, { exact: true })).toHaveCount(1);

      // The numbers of the platform come in with its costs, and stand beside ours with the reasons.
      const day = new Date().toISOString().slice(0, 10);
      await page.goto('/overview/campaigns');
      await summary(t.spendTitle).click();
      await page.getByLabel(t.spendFile).setInputFiles({
        name: 'costs.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(
          `source,campaign,id,date,amount,conversations,purchases,purchase_value\nfacebook,Spring,1201,${day},20.00,9,3,250.00\n`,
        ),
      });
      await button(t.spendCheck).click();
      await sees(fill(t.spendCounts, { add: '1', update: '0', same: '0' }));
      await expect(page.getByRole('columnheader', { name: t.spendValue, exact: true })).toBeVisible();
      await button(t.spendCommit).click();
      const theirs = region(t.attPlatforms).getByRole('row').nth(1);
      await expect(theirs).toContainText('9');
      await expect(theirs).toContainText('250.00');
      await sees(t.attWhy);
      await sees(fill(t.attWhyUnknown, { count: '1' }));
      await expect(region(t.attEnds).getByRole('row')).toHaveCount(3);
      await screen('attribution-report');

      // The owner chooses how many days count, and the report says so at once.
      await summary(t.attWindow).click();
      await page.getByLabel(t.attDays).fill('14');
      await button(t.attSave).click();
      await sees(fill(t.repWindow, { days: locale === 'ar' ? '14 يومًا' : '14 days' }));

      // From the count of unknown sources to the order, and to its evidence.
      const counted = (label: string) =>
        region(t.attTitle)
          .locator('dl > div')
          .filter({ has: page.getByText(label, { exact: true }) })
          .getByRole('link');
      await expect(counted(t.attAd)).toHaveText('1');
      await counted(t.jUnknown).click();
      await expect(page.getByRole('heading', { name: t.jUnknown, exact: true })).toBeVisible();
      await screen('attribution-records');
      await page.getByText(t.eviOpen, { exact: true }).click();
      await expect(page.getByRole('heading', { name: t.eviTitle, exact: true })).toBeVisible();
      await sees(t.eviBecauseUnknown);
      await sees(t.eviNoVisit);
      await screen('evidence-unknown');
      // Back leads to the same list, with everything it was narrowed to.
      const [asked] = (await page.getByRole('link', { name: t.recBack }).getAttribute('href'))!
        .split('?')
        .slice(1);
      expect(Object.fromEntries(new URLSearchParams(asked))).toMatchObject({ measure: 'unknownSource' });
      await page.getByRole('link', { name: t.recBack }).click();
      await expect(page.getByRole('heading', { name: t.jUnknown, exact: true })).toBeVisible();
      await page.getByText(t.eviOpen, { exact: true }).click();
      await sees(t.eviBecauseUnknown);

      // A decision by hand needs a reason. It counts at once, and can be taken back.
      await summary(t.eviMatch).click();
      await page.getByRole('combobox', { name: t.repCampaign, exact: true }).selectOption('new');
      await page.getByLabel(t.eviCampaignName).fill('Window poster');
      await button(t.eviSave).click();
      await expect(page.getByRole('heading', { name: t.jUnknown, exact: true })).toBeVisible();
      await page.getByLabel(t.eviReason).fill('Sam sent a picture of the ad');
      await screen('evidence-match');
      await button(t.eviSave).click();
      await sees(t.sourceSaved);
      await expect(page.getByRole('heading', { name: t.attAd, exact: true })).toBeVisible();
      await sees(fill(t.eviBecauseHand, { name: 'Olive Owner' }));
      await sees('Sam sent a picture of the ad');
      await screen('evidence-by-hand');
      await summary(t.eviMatch).click();
      await page.getByRole('combobox', { name: t.eviChoice, exact: true }).selectOption('automatic');
      await page.getByLabel(t.eviReason).fill('Wrong customer');
      await button(t.eviSave).press('Enter');
      await expect(page.getByRole('heading', { name: t.jUnknown, exact: true })).toBeVisible();

      // The order that an ad brought shows the whole chain with the ids behind it.
      await page.goto(`/overview/evidence?order=${ref}`);
      await expect(page.getByRole('heading', { name: t.attAd, exact: true })).toBeVisible();
      await sees(new RegExp(t.eviCredited));
      await summary(t.eviDetails).click();
      await sees('1203');
      await sees('https://shop.example.test/bicycles');
      await sees(t.eviByWebsite);
      await sees(t.eviJoinId);
      await screen('evidence-ad');
      await page.goto(`/overview/evidence?order=${'0'.repeat(32)}`);
      await sees(t.eviGone);

      // With two open deals, staff say which one a registration link is for.
      const { id: chosen } = await act({ action: 'opportunity', conversation, name: 'Bell' });
      await act({ action: 'opportunity', conversation, name: 'Lock' });
      site.key = (await connect(site.address)) ?? key;
      const { rows } = await get('/api/contacts');
      await page.goto(`/customers/${rows[0].id}`);
      await summary(t.findAccount).click();
      await page.getByLabel(t.askForDeal).selectOption(chosen);
      await button(t.askSignIn).click();
      await expect(page.getByLabel(t.signInLink)).toHaveValue(/^http/);
      expect(problems).toEqual([]);
    } finally {
      await site.stop();
    }
  });
