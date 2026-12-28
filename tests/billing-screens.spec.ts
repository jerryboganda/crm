import { writeFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { stripePort } from '../playwright.config';
import { fakeStripe, type FakeStripe } from './fake-stripe';
import { asOwner } from './people';
import { checkScreen } from './screens';

// The console needs an operator, whom only the database owner can appoint, and plans on offer reach every business.
test.skip(process.env.CRM_TEST_BILLING !== '1', 'runs after the other PostgreSQL specs');
test.use({ actionTimeout: 20_000 });

let stripe: FakeStripe;
test.beforeAll(async () => {
  if (process.env.CRM_TEST_BILLING !== '1') return;
  stripe = await fakeStripe(stripePort);
  stripe.price('price_core_month', 2000, 'Core (test price)');
  stripe.price('price_core_year', 20_000, 'Core yearly (test price)', 'year');
  stripe.metered('price_more_messages', 'extra_messages', '2.5');
  stripe.metered('price_more_ai', 'extra_ai', '10');
});
test.afterAll(async () => {
  if (!stripe) return;
  await asOwner('update platform_plans set offered=false');
  await stripe.close();
});

for (const [locale, theme, t] of [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const)
  test(`S2.01 to S2.04 · an operator sells a plan and an owner runs it alone in ${locale}, ${theme} theme`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const origin = new URL(info.project.use.baseURL!).origin;
    const problems: string[] = [];
    const log: string[] = [];
    const staff = await (
      await browser.newContext({ baseURL: origin, reducedMotion: 'reduce', colorScheme: theme })
    ).newPage();
    for (const one of [page, staff]) {
      one.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
      one.on('pageerror', (error) => problems.push(error.message));
      await one.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
      await one.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    }
    let workspace = '';
    const post = async (from: Page, path: string, data: object) => {
      const answer = await from.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const button = (name: string, within: Locator | Page = page) =>
      within.getByRole('button', { name, exact: true });
    const sees = (text: string | RegExp, within: Locator | Page = page) =>
      expect(within.getByText(text).first()).toBeVisible();
    const press = async (target: Locator, outcome: () => Promise<unknown>) => {
      const name = await target.evaluate((element) =>
        (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 70),
      );
      await target.click();
      await outcome();
      log.push(`${new URL(target.page().url()).pathname} | ${name}`);
    };
    const screen = (name: string, of = page) =>
      checkScreen(of, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const heading = (name: string | RegExp, of = page) =>
      expect(of.getByRole('heading', { name }).first()).toBeVisible();
    const join = async (one: Page, name: string) =>
      (
        await post(one, '/api/auth/sign-up/email', {
          email: `${name.replace(' ', '-')}-${crypto.randomUUID()}@example.test`,
          name,
          password: 'billing-screens-only-password',
        })
      ).user.id as string;

    // The operator puts a plan on offer
    await asOwner('insert into operators (user_id) values ($1)', [await join(staff, 'Operator')]);
    await staff.goto('/operator');
    await press(staff.getByRole('link', { name: t.opsPlans, exact: true }), () => heading(t.opsPlans, staff));
    await sees(t.opsPaymentsTest, staff);
    const add = staff.locator('details').filter({ hasText: t.opsAddHelp });
    if (!(await add.getAttribute('open').then((open) => open !== null)))
      await press(add.locator('summary'), () => expect(add.getByLabel(t.opsPrice)).toBeVisible());
    await add.getByLabel(t.opsPrice).fill('price_wrong');
    const offer = button(t.opsSavePlan, add);
    await press(offer, () => sees(t.priceMissing, staff));
    await add.getByLabel(t.opsPrice).fill('price_core_month');
    for (const [label, value] of [
      [t.opsLimitMessages, '5'],
      [t.opsLimitAi, '40'],
      [t.opsLimitChannels, '2'],
      [t.opsLimitStorage, '500'],
      [t.opsExtraMessages, 'price_more_messages'],
      [t.opsExtraAi, 'price_more_ai'],
    ])
      await add.getByLabel(label, { exact: true }).fill(value);
    await press(offer, () => sees('Core (test price)', staff));
    await staff.reload();
    const later = staff.locator('details').filter({ hasText: t.opsAddHelp });
    await later.locator('summary').click();
    await later.getByLabel(t.opsPrice).fill('price_core_year');
    await later.getByLabel(t.opsLimitMessages, { exact: true }).fill('900');
    await press(button(t.opsSavePlan, later), () => sees('Core yearly (test price)', staff));

    // A new business is on a trial, and its owner chooses a plan
    await join(page, 'Plan Owner');
    const business = `Lantern tea ${locale}`;
    workspace = (
      await post(page, '/api/workspace', {
        action: 'create',
        name: business,
        locale,
        currency: 'GBP',
        timeZone: 'UTC',
        template: 'retail',
      })
    ).id;
    await page.goto('/settings/plan');
    const trial = new RegExp(`^${fill(t.planTrialUntil, { date: '.+' })}$`);
    await heading(trial);
    await sees(t.planTest);
    await page.getByLabel(t.planTrialSeats).fill('4');
    await press(button(t.planSaveSeats), () => sees(t.saved));
    await screen('plan-trial');
    await page.getByLabel(t.planSeats, { exact: true }).fill('2');
    await page.getByRole('radio', { name: /Core yearly/ }).check();
    await sees(/400/);
    await page.getByRole('radio', { name: /^Core \(test/ }).check();
    await page.route('https://checkout.example.test/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>Payment</title>' }),
    );
    await press(button(t.planPay), () => page.waitForURL('https://checkout.example.test/**'));
    stripe.pay(page.url().split('/').at(-1)!);
    await page.goto('/settings/plan?paid=1');
    await sees(t.planThanks);
    await expect(page).toHaveURL(`${origin}/settings/plan`);
    await heading('Core (test price)');
    await sees(t.planFirstPayment);
    const customer = [...stripe.state.customers.values()].find(({ name }) => name === business).id;
    stripe.renew(customer);

    // The provider tells the service, and only a signed message counts
    const tell = async (type: string) => {
      const { payload, signature } = stripe.event(type, { object: 'subscription', customer });
      const say = (sign: string) =>
        fetch(`${origin}/api/webhooks/billing`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'stripe-signature': sign },
          body: payload,
        });
      expect((await say('t=1,v1=00')).status).toBe(401);
      expect((await say(signature)).status).toBe(200);
      const { rows } = await asOwner("select 1 from jobs where workspace_id=$1 and kind='billing.sync'", [
        workspace,
      ]);
      expect(rows).toHaveLength(1);
      // This server runs no worker, so the look at the provider happens here.
      await post(page, '/api/billing', { action: 'refresh' });
      await page.reload();
    };
    await tell('invoice.paid');
    await sees(t.planRenews);
    await sees(t.invoicePaid);
    await screen('plan-active');

    // Seats, with the cost shown first
    const seats = page.getByLabel(t.planSeats, { exact: true });
    await expect(button(t.planSeeCost)).toBeDisabled();
    await seats.fill('3');
    await press(button(t.planSeeCost), () => sees(new RegExp(fill(t.planDueNow, { amount: '.+' }))));
    await screen('plan-preview');
    await press(button(t.cancel), () => expect(button(t.planSeeCost)).toBeVisible());
    await button(t.planSeeCost).click();
    const pay = page.getByRole('button', { name: new RegExp(fill(t.planPayAmount, { amount: '.+' })) });
    stripe.state.declines = true;
    await press(pay, () => sees(t.cardDeclined));
    stripe.state.declines = false;
    await button(t.planSeeCost).click();
    await press(pay, () => sees(fill(t.planOf, { used: '1', all: '3' })));

    // Extra use needs a yes and a cap
    await page.getByRole('checkbox', { name: new RegExp(t.planMoreMessages) }).check();
    await page.getByLabel(/^(Most to spend|أقصى إنفاق)/).fill('12.50');
    await press(button(t.planSaveExtra), () => sees(t.saved));
    await page.reload();
    await expect(page.getByLabel(/^(Most to spend|أقصى إنفاق)/)).toHaveValue('12.5');
    await page.getByRole('checkbox', { name: new RegExp(t.planMoreMessages) }).uncheck();
    await press(button(t.planSaveExtra), () => sees(t.saved));

    for (const [name, address] of [
      [t.planCard, 'https://portal.example.test/**'],
      [t.invoiceOpenPage, 'https://invoice.example.test/**'],
    ]) {
      await page.route(address, (route) =>
        route.fulfill({ contentType: 'text/html', body: '<title>Provider</title>' }),
      );
      const target = page.getByRole('button', { name: new RegExp(`^${name}`) }).first();
      await press(target, () => page.waitForURL(address));
      await page.goto('/settings/plan');
      await heading('Core (test price)');
    }

    // A failed payment, then the end of the grace period
    stripe.state.declines = true;
    stripe.renew(customer);
    await tell('invoice.payment_failed');
    await heading(t.planLate);
    await screen('plan-late');
    await page.goto('/today');
    await press(page.getByRole('link', { name: new RegExp(t.planLate) }), () => heading(t.planLate));
    await asOwner(
      `with a as (update subscriptions set late_since=now()-interval '8 days' where workspace_id=$1)
       update workspace_billing set trial_started_at=now()-interval '30 days',trial_ends_at=now()-interval '16 days'
       where workspace_id=$1`,
      [workspace],
    );
    await page.reload();
    await heading(t.planEndedTitle);
    await screen('plan-ended');
    await page.goto('/today');
    await sees(t.planEndedTitle);
    await screen('today-plan-ended');
    stripe.state.declines = false;
    stripe.recover(customer);
    await page.goto('/settings/plan');
    await tell('invoice.paid');
    await heading('Core (test price)');

    // Cancelling, changing one's mind, and cancelling for good
    await press(button(t.planStop), () => expect(page.getByRole('dialog')).toBeVisible());
    await press(button(t.cancel, page.getByRole('dialog')), () =>
      expect(page.getByRole('dialog')).toHaveCount(0),
    );
    await button(t.planStop).click();
    await press(button(t.planStop, page.getByRole('dialog')), () =>
      heading(new RegExp(`^${fill(t.planEndsOn, { date: '.+' })}$`)),
    );
    await screen('plan-ending');
    await press(button(t.planResume), () => heading('Core (test price)'));

    await page.route('**/api/billing', (route) => route.abort());
    await page.reload();
    await sees(t.planLoadError);
    await page.unroute('**/api/billing');
    await press(button(t.retry), () => heading('Core (test price)'));

    // What the operator sees
    await staff.reload();
    const row = staff.getByRole('listitem').filter({ hasText: business });
    await expect(row).toContainText(fill(t.opsSeats, { count: '3' }));
    await staff.getByLabel(t.opsSupplier).fill('Test hosting');
    await staff.getByLabel(t.opsAmount, { exact: true }).fill('12.34');
    await staff.getByLabel(t.repCurrency).selectOption('GBP');
    await press(button(t.opsSaveCost, staff), () => sees('Test hosting', staff));
    const plan = staff
      .getByRole('listitem')
      .filter({ hasText: 'Core (test price)', has: staff.locator('.plan-edit') })
      .first();
    await press(plan.locator('summary'), () => expect(button(t.opsSavePlan, plan)).toBeVisible());
    await press(button(t.opsSavePlan, plan), () => sees(t.saved, staff));
    await screen('operator-plans', staff);
    await staff.route('https://dashboard.stripe.com/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>Stripe</title>' }),
    );
    await press(row.getByRole('button'), () => staff.waitForURL(/dashboard\.stripe\.com\/test\/customers/));
    expect((await page.request.get('/api/operator/plans')).status()).toBe(404);
    await page.goto('/operator/plans');
    await sees(t.operatorDenied);

    writeFileSync(info.outputPath('clicks.txt'), log.join('\n'));
    // The refusals above are answers the page asked for, and the browser logs each one.
    expect(problems.filter((text) => !/40[49]|Failed to fetch|ERR_FAILED|503/.test(text))).toEqual([]);
  });
