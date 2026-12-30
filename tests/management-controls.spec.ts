import { asOwner, takesTurns, withoutMail } from './people';
import { expect, test, type Browser, type Locator, type Page, type TestInfo } from '@playwright/test';
import { fill } from '../app/fill';
import { en as t } from '../app/language';
import { runOperations } from '../src/platform/management/operations';
import { checkScreen } from './screens';

/** Every control of the console that the walk through in management-screens.spec.ts does not press. */
test.use({ actionTimeout: 20_000 });
test.skip(!process.env.CRM_TEST_DATABASE_URL, 'only the database owner can appoint an operator');
takesTurns(test);

const password = 'management-controls-only-password';
const rested = () =>
  asOwner("delete from request_limits where key like 'authenticator:%' or key like 'recovery:%'");
const origin = (info: TestInfo) => new URL(info.project.use.baseURL!).origin;
const today = () => new Date().toISOString().slice(0, 10);

async function someone(browser: Browser, info: TestInfo, name: string) {
  const context = await browser.newContext({ baseURL: origin(info), reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  const email = `${name.replaceAll(' ', '-').toLowerCase()}-${crypto.randomUUID()}@example.test`;
  const answer = await page.request.post('/api/auth/sign-up/email', {
    headers: { origin: origin(info) },
    data: { email, name, password },
  });
  expect(answer.ok(), await answer.text()).toBeTruthy();
  return { page, context, problems, id: (await answer.json()).user.id as string };
}

const panel = (page: Page, heading: string) => page.locator(`section[aria-labelledby="${heading}"]`);
async function opened(within: Locator, label: string) {
  const fold = within
    .locator('details')
    .filter({ has: within.page().locator('summary', { hasText: label }) })
    .last();
  await fold.locator('summary').first().click();
  return fold;
}
async function send(form: Locator) {
  await rested();
  await form.locator('button.save').click();
}
async function prove(form: Locator) {
  await form.locator('input[name="password"]').fill(password);
  await send(form);
}
const press = async (button: Locator) => {
  await rested();
  await button.click();
};
/** Answers the question a removal asks. */
async function confirmed(page: Page, button: Locator, answer: string) {
  await press(button);
  await page.getByRole('dialog').getByRole('button', { name: answer, exact: true }).click();
}

test('payments, refunds, holds, stops, costs and offers work from their own buttons', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(900_000);
  const maker = await someone(browser, info, 'First Operator');
  const checker = await someone(browser, info, 'Second Operator');
  const owner = await someone(browser, info, 'Business Owner');
  const { page } = maker;
  const screen = (name: string) => checkScreen(page, name, (file) => info.outputPath(`${file}.png`));
  const tag = crypto.randomUUID().slice(0, 6);
  for (const who of [maker, checker]) await asOwner('insert into operators (user_id) values ($1)', [who.id]);
  await asOwner('update platform_identities set revoked_at=now() where revoked_at is null');

  const call = async (address: string, data: object) => {
    await rested();
    const answer = await page.request.post(address, { headers: { origin: origin(info) }, data });
    expect(answer.ok(), `${JSON.stringify(data).slice(0, 80)} ${await answer.text()}`).toBeTruthy();
    return answer.json();
  };
  const act = (data: object) => call('/api/operator/management', data);
  const view = async (name: string) =>
    (await page.request.get(`/api/operator/management?view=${name}`)).json();
  const proof = { password, code: null };

  const rule = { en: 'A synthetic rule for testing.', ar: 'قاعدة تجريبية لغرض الاختبار.' };
  await act({
    action: 'rules-save',
    rules: { trial: rule, credit: rule, grace: rule, refund: rule, renewal: rule, reminder: rule },
  });
  await act({ action: 'rules-confirm', version: (await view('policy')).settings.rulesVersion, proof });
  await act({ action: 'write-release', enabled: true, proof });
  const executor = await act({
    action: 'identity-create',
    identity: {
      name: `Runner ${tag}`,
      role: 'executor',
      connection: 'server',
      redirectUris: [],
      companies: null,
      shared: false,
    },
    proof,
  });
  await act({
    action: 'identity-rights',
    rights: {
      id: executor.id,
      name: `Runner ${tag}`,
      scopes: ['businesses.read', 'proposals.read', 'operations.execute', 'operations.read'],
      actions: ['onboard'],
      companies: null,
      redirectUris: [],
      shared: false,
    },
    proof,
  });
  const plan = await call('/api/operator/plans', {
    action: 'save-hand-plan',
    plan: null,
    name: `By agreement ${tag}`,
    currency: 'GBP',
    seat: 1500,
    every: 'month',
    channels: 10,
    messages: 1000,
    aiCalls: null,
    storageMb: null,
  });
  const contact = async (name: string) =>
    (
      await act({
        action: 'contact-save',
        email: `${name}-${tag}@example.test`,
        name: `${name} ${tag}`,
        business: null,
        verification: 'Synthetic record made by the test',
      })
    ).ref as string;
  const company = (name: string) => `${name} ${tag} Studio`;
  const propose = async (name: string) =>
    act({
      action: 'propose',
      draft: {
        action: 'onboard',
        company: {
          name: company(name),
          locale: 'en',
          currency: 'GBP',
          timeZone: 'UTC',
          region: 'Test region',
        },
        ownerRef: await contact(name),
        plan: plan.id,
        period: 'month',
        months: 1,
        seats: 16,
        channels: 5,
        whatsappNumbers: 3,
        amountMinor: 24_000,
        currency: 'GBP',
        paymentMethod: 'bank',
        startsOn: today(),
      },
    });
  for (const name of ['Declined', 'Main', 'Cancelled', 'Unpaid']) await propose(name);

  await page.goto('/operator/approvals');
  const waiting = (name: string) => page.locator('#waiting li').filter({ hasText: company(name) });
  const approved = (name: string) =>
    panel(page, 'approved-title')
      .locator('li')
      .filter({ hasText: company(name) });

  // Declining takes the change off the list.
  const decline = await opened(waiting('Declined'), t.plDecline);
  await decline.locator('input[name="note"]').fill('Not wanted');
  await prove(decline);
  await expect(waiting('Declined')).toHaveCount(0);

  // An approval can be withdrawn, and the change then needs proposing again.
  await prove(await opened(waiting('Main'), t.plApprove));
  await expect(approved('Main')).toBeVisible();
  await press(approved('Main').getByRole('button', { name: t.plWithdraw }));
  await expect(approved('Main')).toHaveCount(0);
  await propose('Main');
  await page.reload();
  await prove(await opened(waiting('Main'), t.plApprove));
  await expect(approved('Main')).toBeVisible();

  // An order can be cancelled.
  const orders = page.locator('#orders');
  const group = (name: string) => orders.getByRole('button', { name: new RegExp(`^${name}`) });
  const order = (name: string) => orders.locator('li').filter({ hasText: company(name) });
  const orderOf = async (name: string) => {
    const { orders: all, businesses, upcoming } = await view('approvals');
    // A change proposed twice is drafted for a new business each time, so every one with the name counts.
    const ids = [...upcoming, ...businesses]
      .filter((one: any) => one.name === company(name))
      .map((one) => one.id);
    return all.find((one: any) => ids.includes(one.businessId) && one.state !== 'cancelled').ref as string;
  };
  await prove(await opened(waiting('Cancelled'), t.plApprove));
  await expect(approved('Cancelled')).toBeVisible();
  await group(t.plGroup_awaitingAcceptance).click();
  await confirmed(page, order('Cancelled').getByRole('button', { name: t.plCancelOrder }), t.plCancelOrder);
  await expect(order('Cancelled')).toHaveCount(0);
  await group(t.plGroup_closed).click();
  await expect(order('Cancelled').first()).toBeVisible();

  // The client's yes, given outside the link.
  await group(t.plGroup_awaitingAcceptance).click();
  const mainOrder = await orderOf('Main');
  const said = await opened(order('Main'), t.plRecordYes);
  await said.locator('input[name="name"]').fill('Sample Owner');
  await said.locator('input[name="reference"]').fill('Signed order form on file');
  await send(said);
  // Once accepted the order waits for money, so it moves to that list.
  await expect(order('Main')).toHaveCount(0);
  await group(t.plGroup_awaitingPayment).click();
  await expect(order('Main').getByText(t.plTermsAccepted)).toBeVisible();

  // The executor submits, and work that cannot go on can be closed.
  const token = async () => {
    const answer = await request.post('/api/platform/oauth/token', {
      form: {
        grant_type: 'client_credentials',
        client_id: executor.clientId,
        client_secret: executor.secret,
      },
    });
    return (await answer.json()).access_token as string;
  };
  const submit = async (name: string) => {
    const { proposals } = await view('approvals');
    const one = proposals.find(
      (each: any) => each.preview.businessName === company(name) && each.status === 'approved',
    );
    const answer = await request.post('/api/platform/v1/operations', {
      headers: { authorization: `Bearer ${await token()}`, 'idempotency-key': `${name}-${tag}` },
      data: { proposalId: one.id, version: one.version, approvalRef: one.approval.approvalRef },
    });
    expect(answer.status(), await answer.text()).toBeLessThan(300);
    await withoutMail(() => runOperations());
  };
  const operation = (name: string) => page.locator('#operations li').filter({ hasText: company(name) });
  await prove(await opened(waiting('Unpaid'), t.plApprove));
  await expect(approved('Unpaid')).toBeVisible();
  await submit('Unpaid');
  await page.reload();
  await expect(operation('Unpaid').getByText(t.awaitingAcceptance)).toBeVisible();
  await confirmed(page, operation('Unpaid').getByRole('button', { name: t.plCloseOp }), t.plCloseOp);
  await expect(operation('Unpaid').getByText(t.closedByOperator)).toBeVisible();
  await expect(operation('Unpaid').getByRole('button', { name: t.plCloseOp })).toHaveCount(0);

  // Work that failed can be tried again.
  await submit('Main');
  await asOwner(
    `update platform_operations set status='failed',reason='inviteNotSent'
     where approval_id=(select approval_id from platform_orders where ref=$1)`,
    [mainOrder],
  );
  await page.reload();
  await press(operation('Main').getByRole('button', { name: t.plResume }));
  await expect(operation('Main').getByText(t.plOp_queued, { exact: true })).toBeVisible();

  // One person records money, another refuses it or confirms it.
  const record = async (amount: string, reference: string) => {
    await page.goto('/operator/approvals');
    await group(t.plGroup_awaitingPayment).click();
    const form = await opened(order('Main'), t.plRecordPayment);
    await form.locator('input[name="amount"]').fill(amount);
    await form.locator('input[name="reference"]').fill(reference);
    await form.locator('input[name="evidence"]').fill('Synthetic statement line');
    await send(form);
  };
  const payment = (who: Page, reference: string) =>
    who.locator('#payments li').filter({ hasText: reference });
  await withoutMail(() => runOperations());
  await record('100.00', `WRONG-${tag}`);
  await expect(payment(page, `WRONG-${tag}`).getByText(t.plCheckOwn)).toBeVisible();
  await checker.page.goto('/operator/approvals');
  const refuse = await opened(payment(checker.page, `WRONG-${tag}`), t.plReject);
  await refuse.locator('input[name="reason"]').fill('No money received');
  await prove(refuse);
  await expect(
    payment(checker.page, `WRONG-${tag}`).getByText(fill(t.plRejected, { reason: 'No money received' })),
  ).toBeVisible();

  await record('240.00', `GOOD-${tag}`);
  await expect(payment(page, `GOOD-${tag}`)).toBeVisible();
  await checker.page.reload();
  await prove(await opened(payment(checker.page, `GOOD-${tag}`), t.plConfirmReceived));
  await expect(
    payment(checker.page, `GOOD-${tag}`).getByText(new RegExp(`^${fill(t.plCheckedOn, { date: '' })}`)),
  ).toBeVisible();

  // The business is set up once the money is checked.
  await asOwner("update platform_operations set run_at=now() where status='queued'");
  await withoutMail(() => runOperations());
  await page.goto('/operator/approvals');
  await press(operation('Main').getByRole('button', { name: t.plHandover }));
  await expect(operation('Main').getByRole('button', { name: t.plHandover })).toHaveCount(0);
  await withoutMail(() => runOperations());
  await page.reload();
  await expect(operation('Main').getByText(t.plOp_succeeded, { exact: true })).toBeVisible();

  const refund = await opened(payment(page, `GOOD-${tag}`), t.plRefund);
  await refund.locator('input[name="amount"]').fill('40.00');
  await prove(refund);
  await expect(payment(page, `GOOD-${tag}`).getByText(new RegExp(`^${t.plRefunded}`))).toBeVisible();
  // Money given back is not owed again: the order stays among the ones that are set up.
  await group(t.plGroup_fulfilled).click();
  await expect(order('Main').getByText(t.plRefunded)).toBeVisible();
  await expect(order('Main').getByRole('button', { name: t.plRecordPayment })).toHaveCount(0);
  await expect(group(t.plGroup_awaitingPayment)).not.toContainText('1');

  // A card event that matched nothing is looked at by a person.
  const event = `evt_controls_${tag}`;
  await asOwner(
    `insert into billing_events (id,type,happened_at,outcome,reason,amount,currency)
     values ($1,'checkout.session.completed',now(),'quarantined','unknownOrder',1000,'gbp')`,
    [event],
  );
  await page.reload();
  const aside = panel(page, 'aside-title').locator('li').filter({ hasText: event });
  await expect(aside.getByText(t.unknownOrder)).toBeVisible();
  await screen('approvals-money');
  const seen = await opened(aside, t.plReviewed);
  await seen.locator('input[name="note"]').fill('Checked with the provider');
  await send(seen);
  await expect(page.getByText(event)).toHaveCount(0);

  // A contact can be removed.
  await contact('Spare');
  await page.reload();
  const spare = page.locator('#contacts li').filter({ hasText: `Spare ${tag}` });
  await confirmed(page, spare.getByRole('button', { name: t.plRemoveContact }), t.plRemoveContact);
  await expect(spare).toHaveCount(0);

  // Changes to a business that exists are prepared on the same form.
  const prepare = page.locator('#prepare');
  const prepared = async (action: 'setLimits' | 'suspend', more: () => Promise<void>) => {
    await prepare.locator('select').first().selectOption(action);
    await prepare
      .locator('select')
      .nth(1)
      .selectOption({ label: company('Main') });
    await more();
    await send(prepare.locator('form'));
    await expect(waiting('Main').filter({ hasText: t[`plAction_${action}`] })).toBeVisible();
  };
  // More people than were paid for is refused, and the refusal is said in words.
  await prepare.locator('select').first().selectOption('setLimits');
  await prepare
    .locator('select')
    .nth(1)
    .selectOption({ label: company('Main') });
  await prepare.locator('input[name="seats"]').fill('17');
  await send(prepare.locator('form'));
  await expect(page.getByText(t.abovePaidSeats)).toBeVisible();
  await prepared('setLimits', async () => {
    await prepare.locator('input[name="seats"]').fill('16');
    await prepare.locator('input[name="channels"]').fill('5');
  });
  await prepared('suspend', () => prepare.locator('input[name="reason"]').fill('Test suspension'));

  // A refusal is said in words.
  await prepare.locator('select').first().selectOption('restore');
  await prepare
    .locator('select')
    .nth(1)
    .selectOption({ label: company('Main') });
  await send(prepare.locator('form'));
  await expect(page.getByText(t.notSuspended)).toBeVisible();

  // A change of plan says what the new one includes before anyone approves it.
  // The business that exists, not the one drafted by the change whose approval was withdrawn.
  const { businesses } = await view('approvals');
  const main = businesses.find((one: any) => one.name === company('Main'));
  await act({
    action: 'propose',
    draft: {
      action: 'changePlan',
      businessId: main.id,
      plan: plan.id,
      period: 'month',
      months: 1,
      seats: 20,
      amountMinor: 30_000,
      currency: 'GBP',
      paymentMethod: 'bank',
    },
  });
  await page.reload();
  const change = waiting('Main').filter({ hasText: t.plAction_changePlan });
  await expect(change.getByText(/Messages: 1000 a period, \d+ used now/)).toBeVisible();
  await screen('approvals-plan-change');

  // What running the service costs.
  await page.goto('/operator/policy');
  const costs = panel(page, 'costs-title');
  await costs.locator('select[name="currency"]').selectOption('CHF');
  await costs.locator('input[name="amount"]').fill('25');
  await send(costs.locator('form'));
  const line = costs.locator('li').filter({ hasText: 'CHF' });
  await expect(line).toBeVisible();
  // Each business that has a price is reported, in English and in Arabic.
  const clients = panel(page, 'client-costs-title');
  await expect(clients.locator('tbody tr').filter({ hasText: company('Main') })).toBeVisible();
  await expect(clients.getByText(t.plRevenueMonth).first()).toBeAttached();
  await screen('policy-costs');
  await press(line.getByRole('button', { name: t.plRemove }));
  await expect(line).toHaveCount(0);

  // A ceiling for one more currency, saved with the other settings.
  const limits = page.locator('#limits');
  await limits.locator('select').selectOption('CHF');
  await limits.locator('input[name="ceiling.CHF"]').fill('1000');
  await prove(limits);
  await expect(page.getByText(t.saved, { exact: true })).toBeVisible();
  await page.reload();
  await expect(limits.locator('input[name="ceiling.CHF"]')).toHaveValue('1000.00');

  // An assistant that asks to sign in can be refused, and is told so.
  const asking = await act({
    action: 'identity-create',
    identity: {
      name: `Asking ${tag}`,
      role: 'drafter',
      connection: 'oauth',
      redirectUris: ['http://127.0.0.1:9/callback'],
      companies: null,
      shared: false,
    },
    proof,
  });
  let sentBack = '';
  await page.route('http://127.0.0.1:9/**', (route) => {
    sentBack = route.request().url();
    return route.fulfill({ body: 'back' });
  });
  await page.goto(
    `/connect/assistant?${new URLSearchParams({
      response_type: 'code',
      client_id: asking.clientId,
      redirect_uri: 'http://127.0.0.1:9/callback',
      state: tag,
      code_challenge: 'a'.repeat(43),
      code_challenge_method: 'S256',
    })}`,
  );
  await press(page.getByRole('button', { name: t.plRefuse, exact: true }));
  await expect.poll(() => sentBack).toContain('error=access_denied');

  // One assistant is stopped, let work again, given a new key and removed.
  await act({
    action: 'identity-create',
    identity: {
      name: `Helper ${tag}`,
      role: 'reviewer',
      connection: 'server',
      redirectUris: [],
      companies: null,
      shared: false,
    },
    proof,
  });
  await page.goto('/operator/assistants');
  const helper = panel(page, 'programs')
    .locator('li.line')
    .filter({ hasText: `Helper ${tag}` });
  const stop = await opened(helper, t.plStop);
  await stop.locator('input[name="reason"]').fill('Looking into it');
  await send(stop);
  await expect(helper.getByText(fill(t.plStoppedOne, { reason: 'Looking into it' }))).toBeVisible();
  await prove(await opened(helper, t.plStart));
  await expect(helper.getByText(t.plActive, { exact: true })).toBeVisible();
  await prove(await opened(helper, t.plNewSecret));
  await expect(panel(page, 'programs').locator('.one-time')).toBeVisible();
  await screen('assistants-new-key');

  // Read only and back.
  const changes = panel(page, 'changes');
  await confirmed(page, changes.getByRole('button', { name: t.plHoldWrites }), t.plHoldWrites);
  await expect(changes.getByText(t.plWritesOff)).toBeVisible();
  await prove(await opened(changes, t.plAllowWrites));
  await expect(changes.getByText(t.plWritesOn)).toBeVisible();

  // The record can be narrowed and walked back.
  const record_ = panel(page, 'record');
  await expect(record_.locator('tbody tr').first()).toBeVisible();
  const oldest = await record_.locator('tbody tr').first().innerText();
  await record_.getByRole('button', { name: t.plOlder }).click();
  await expect(record_.locator('tbody tr').first()).not.toHaveText(oldest);
  await record_.locator('select[name="business"]').selectOption({ label: company('Main') });
  await record_.locator('input[name="from"]').fill(today());
  await record_.getByRole('button', { name: t.plShow }).click();
  await expect(record_.locator('tbody tr').first()).toContainText(company('Main'));
  await confirmed(page, helper.getByRole('button', { name: t.plRemove, exact: true }), t.plRemove);
  await expect(helper.getByText(t.plRevoked, { exact: true })).toBeVisible();

  // Delivery: the details, a step set aside and asked for again, the client's yes and a template.
  await page.goto('/operator/delivery');
  await page
    .locator('main select')
    .first()
    .selectOption({ label: company('Main') });
  const details = panel(page, 'details-title');
  await details.locator('input[name="displayName"]').fill(`Shown ${tag}`);
  await details.locator('input[name="nextReview"]').fill('2027-03-01');
  await details.locator('input[name="whatsapp"]').fill('1');
  await send(details.locator('form'));
  await page.reload();
  await expect(details.locator('input[name="displayName"]')).toHaveValue(`Shown ${tag}`);
  await expect(details.locator('input[name="nextReview"]')).toHaveValue('2027-03-01');
  await expect(details.locator('input[name="whatsapp"]')).toHaveValue('1');

  const steps = panel(page, 'steps-title');
  const custom = steps.locator('li').filter({ hasText: t.plItem_aiConnected });
  await press(custom.getByRole('button', { name: t.plNotNeeded }));
  await press(custom.getByRole('button', { name: t.plNeeded, exact: true }));
  await expect(custom.getByRole('button', { name: t.plNotNeeded })).toBeVisible();

  const acceptance = panel(page, 'acceptance-title');
  const yes = await opened(acceptance, t.plRecordYes);
  await yes.locator('input[name="name"]').fill('Sample Owner');
  await yes.locator('input[name="reference"]').fill('Signed handover form on file');
  await send(yes);
  await expect(acceptance.getByText('Signed handover form on file')).toBeVisible();
  await screen('delivery-recorded');

  // The receipt goes to the browser's own print window.
  await page.evaluate(() => {
    window.print = () => void document.body.setAttribute('data-printed', 'yes');
  });
  await page.locator('.receipt button').click();
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes');

  const templates = panel(page, 'templates-title');
  const save = async (name: string) => {
    const form = await opened(templates, t.plSaveTemplate);
    await form.locator('input[name="name"]').fill(name);
    await send(form);
    await expect(templates.locator('li').filter({ hasText: name }).first()).toBeVisible();
  };
  await save(`Removed ${tag}`);
  const gone = templates.locator('li').filter({ hasText: `Removed ${tag}` });
  await press(gone.getByRole('button', { name: t.plRemoveTemplate }));
  await expect(gone).toHaveCount(0);

  // An owner may refuse what is offered.
  const second = await owner.page.request.post('/api/workspace', {
    headers: { origin: origin(info) },
    data: { action: 'create', name: `Offered ${tag}`, locale: 'en', currency: 'GBP', template: 'education' },
  });
  expect(second.ok(), await second.text()).toBeTruthy();
  await page.reload();
  await page
    .locator('main select')
    .first()
    .selectOption({ label: company('Main') });
  await save(`Offer ${tag}`);
  await page
    .locator('main select')
    .first()
    .selectOption({ label: `Offered ${tag}` });
  await press(
    templates
      .locator('li')
      .filter({ hasText: `Offer ${tag}` })
      .getByRole('button', { name: t.plOffer }),
  );
  await expect(templates.getByText(t.plWaitingReview)).toBeVisible();
  await owner.page.goto('/settings/starter');
  const offer = owner.page.locator('section').filter({ hasText: `Offer ${tag}` });
  await press(offer.getByRole('button', { name: t.plStarterDismiss }));
  await expect(offer).toHaveCount(0);

  const noise = /Failed to load resource|409|404/;
  for (const who of [maker, checker, owner])
    expect(who.problems.filter((text) => !noise.test(text))).toEqual([]);
});
