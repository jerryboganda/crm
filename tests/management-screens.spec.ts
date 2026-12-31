import { asOwner, takesTurns, withoutMail } from './people';
import { expect, test, type Browser, type Locator, type Page, type TestInfo } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { runOperations } from '../src/platform/management/operations';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.skip(!process.env.CRM_TEST_DATABASE_URL, 'only the database owner can appoint an operator');
takesTurns(test);

const password = 'management-screens-only-password';
const origin = (info: TestInfo) => new URL(info.project.use.baseURL!).origin;
/** A test decides more in a minute than a person would in ten, so the count of password tries starts again. */
const rested = () =>
  asOwner("delete from request_limits where key like 'authenticator:%' or key like 'recovery:%'");

async function someone(browser: Browser, info: TestInfo, locale: 'en' | 'ar', theme: 'light' | 'dark') {
  const context = await browser.newContext({
    baseURL: origin(info),
    reducedMotion: 'reduce',
    colorScheme: theme,
  });
  await context.addCookies([{ name: 'crm-locale', value: locale, url: origin(info) }]);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  return {
    page,
    context,
    problems,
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

const panel = (page: Page, heading: string) => page.locator(`section[aria-labelledby="${heading}"]`);
/** Opens a fold by the words on it and gives back what it holds. */
async function opened(within: Locator, label: string) {
  const fold = within
    .locator('details')
    .filter({ has: within.page().locator('summary', { hasText: label }) })
    .last();
  await fold.locator('summary').first().click();
  return fold;
}
async function prove(form: Locator) {
  await form.locator('input[name="password"]').fill(password);
  await rested();
  await form.locator('button.save').click();
}

/** Reaches a control with Tab alone, and checks that the eye can find it there. */
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 200; presses++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((node) => node === document.activeElement)) {
      const ring = await target.evaluate((node) => {
        const { outlineStyle, boxShadow } = getComputedStyle(node);
        return outlineStyle !== 'none' || boxShadow !== 'none';
      });
      expect(ring, 'the focus can be seen').toBe(true);
      return;
    }
  }
  throw new Error('The keyboard does not reach it');
}

for (const [locale, theme, t, word] of [
  ['en', 'light', en, 'Marigold'],
  ['ar', 'dark', ar, 'Juniper'],
] as const)
  test(`assistants, an approval, a client's acceptance and delivery in ${locale}, ${theme} theme`, async ({
    browser,
    request,
  }, info) => {
    test.setTimeout(900_000);
    const staff = await someone(browser, info, locale, theme);
    const client = await someone(browser, info, locale, theme);
    const { page } = staff;
    const tag = crypto.randomUUID().slice(0, 6);
    const company = `${word} ${tag} Academy`;
    const contactName = `Sample Owner ${tag}`;
    const operator = await staff.join('Service Staff');

    // Nobody else finds these pages.
    await page.goto('/operator/assistants');
    await expect(page.getByText(t.operatorDenied).first()).toBeVisible();
    await asOwner('insert into operators (user_id) values ($1)', [operator.id]);
    await asOwner('update platform_identities set revoked_at=now() where revoked_at is null');

    // The rules a client accepts.
    await page.goto('/operator/policy');
    const rules = page.locator('#rules');
    for (const name of ['trial', 'credit', 'grace', 'refund', 'renewal', 'reminder']) {
      await rules.locator(`textarea[name="${name}.en"]`).fill(`The ${name} rule of this test run.`);
      await rules.locator(`textarea[name="${name}.ar"]`).fill(`قاعدة ${name} لهذا الاختبار وحده.`);
    }
    await rules.getByRole('button', { name: t.plSaveRules }).click();
    const unconfirmed = rules.locator('details');
    await expect(unconfirmed).toHaveCount(1);
    await unconfirmed.locator('summary').click();
    await prove(unconfirmed);
    await expect(unconfirmed).toHaveCount(0);
    const limits = page.locator('#limits');
    await limits.locator('input[name="supportContact"]').fill('help@example.test');
    await limits.locator('input[name="supportHours"]').fill('Sunday to Thursday, 09:00 to 17:00');
    await prove(limits);
    await staff.screen('policy');

    // An executor with its own key, and a drafter that signs in from its own app.
    await page.goto('/operator/assistants');
    const programs = panel(page, 'programs');
    const addProgram = async (role: 'executor' | 'drafter', name: string) => {
      const add = programs.locator(':scope > details');
      if ((await add.getAttribute('open')) === null) await add.locator(':scope > summary').click();
      await add.locator('input[name="name"]').fill(name);
      await add.getByLabel(t[`plRole_${role}`]).check();
      if (role === 'executor') await add.getByLabel(t.plConnectionServer).check();
      else {
        await add.getByLabel(t.plConnectionOauth).check();
        await add.locator('textarea[name="redirects"]').fill('http://127.0.0.1:9/callback');
      }
      await prove(add);
      await expect(programs.locator('li').filter({ hasText: name })).toBeVisible();
      const shown = programs.locator('.one-time .id-value');
      return { id: (await shown.nth(0).innerText()).trim(), secret: (await shown.nth(1).innerText()).trim() };
    };
    const executor = await addProgram('executor', `Runner ${tag}`);
    // A new program changes nothing until a person allows it, and the screen says so.
    const unable = programs.locator('li').filter({ hasText: `Runner ${tag}` });
    await expect(unable.getByText(t.plCannotSubmit)).toBeVisible();
    const rights = await opened(unable, t.plRights);
    await rights.getByRole('checkbox', { name: t.plScope_operations_execute }).check();
    await rights.getByRole('checkbox', { name: t.plAction_onboard }).check();
    await prove(rights);
    await expect(unable.getByText(t.plCannotSubmit)).toHaveCount(0);
    const drafter = await addProgram('drafter', `Writer ${tag}`);
    const changes = panel(page, 'changes');
    if (await changes.locator('summary', { hasText: t.plAllowWrites }).count())
      await prove(await opened(changes, t.plAllowWrites));
    await expect(changes.getByText(t.plWritesOn)).toBeVisible();
    await staff.screen('assistants');

    // A person prepares the change and approves the terms the service worked out.
    await page.goto('/operator/approvals');
    const contacts = page.locator('#contacts');
    await (await opened(contacts, t.plAddContact)).locator('input[name="name"]').fill(contactName);
    await contacts.locator('input[name="email"]').fill(`owner-${tag}@example.test`);
    await contacts.locator('input[name="verification"]').fill('Signed form checked');
    await contacts.locator('form button.save').click();
    await expect(contacts.locator('li').filter({ hasText: contactName })).toBeVisible();
    const prepare = page.locator('#prepare');
    await prepare.locator('input[name="companyName"]').fill(company);
    await prepare.locator('input[name="region"]').fill('Test region');
    await prepare.locator('select[name="ownerRef"]').selectOption({
      label: `${contactName} · owner-${tag}@example.test`,
    });
    await prepare.getByRole('checkbox', { name: t.plAction_trial }).check();
    await prepare.locator('input[name="seats"]').fill('3');
    await prepare.locator('form button.save').click();
    const waiting = page.locator('#waiting li').filter({ hasText: company });
    await expect(waiting).toBeVisible();
    await staff.screen('approvals-waiting');
    // The approval itself, from the keyboard alone.
    const approve = waiting.locator('summary', { hasText: t.plApprove });
    await tabTo(page, approve);
    await page.keyboard.press('Enter');
    await tabTo(page, waiting.locator('input[name="password"]').first());
    await page.keyboard.type(password);
    await rested();
    await page.keyboard.press('Enter');
    const approved = panel(page, 'approved-title').locator('li').filter({ hasText: company });
    await expect(approved).toBeVisible();

    const views = await page.request.get('/api/operator/management?view=approvals');
    const proposal = (await views.json()).proposals.find(
      (one: { preview: { businessName: string } }) => one.preview.businessName === company,
    );

    // The client reads the terms and accepts them without an account.
    const orders = page.locator('#orders');
    await orders.getByRole('button', { name: new RegExp(`^${t.plGroup_trial}`) }).click();
    const order = orders.locator('li').filter({ hasText: company });
    await order.getByRole('button', { name: t.plTermsLink }).click();
    const link = await order.locator('input[readonly]').inputValue();
    await client.page.goto(link);
    await expect(client.page.getByRole('heading', { name: t.plAcceptOrder })).toBeVisible();
    await client.screen('accept-order');
    await tabTo(client.page, client.page.locator('input[name="name"]'));
    await client.page.keyboard.type('Sample Owner');
    await tabTo(client.page, client.page.getByRole('checkbox', { name: t.plAcceptTick }));
    await client.page.keyboard.press('Space');
    await tabTo(client.page, client.page.getByRole('button', { name: t.plAcceptButton }));
    await rested();
    await client.page.keyboard.press('Enter');
    await expect(client.page.getByRole('status')).toBeVisible();

    // The executor submits the approved change once, with its own key.
    const token = await request.post('/api/platform/oauth/token', {
      form: { grant_type: 'client_credentials', client_id: executor.id, client_secret: executor.secret },
    });
    expect(token.ok(), await token.text()).toBeTruthy();
    const submitted = await request.post('/api/platform/v1/operations', {
      headers: {
        authorization: `Bearer ${(await token.json()).access_token}`,
        'idempotency-key': `screens-${tag}`,
      },
      data: {
        proposalId: proposal.id,
        version: proposal.version,
        approvalRef: proposal.approval.approvalRef,
      },
    });
    expect(submitted.status(), await submitted.text()).toBeLessThan(300);
    await withoutMail(() => runOperations());

    // Without mail the person hands the invitation over and says so.
    await page.reload();
    const operation = page.locator('#operations li').filter({ hasText: company });
    await expect(operation.getByRole('button', { name: t.plHandover })).toBeVisible();
    await staff.screen('approvals-operation');
    await operation.getByRole('button', { name: t.plHandover }).click();
    await expect(operation.getByRole('button', { name: t.plHandover })).toHaveCount(0);
    await withoutMail(() => runOperations());
    await page.reload();
    await expect(operation.getByText(t.plOp_succeeded).first()).toBeVisible();

    // Delivery shows what is left, and records what a person checked.
    await page.goto('/operator/delivery');
    await page.locator('main select').first().selectOption({ label: company });
    const steps = panel(page, 'steps-title');
    await expect(steps.getByRole('heading', { name: company })).toBeVisible();
    const training = steps.locator('li').filter({ hasText: t.plItem_training });
    await training.locator('summary').click();
    await training.locator('select[name="state"]').selectOption('done');
    await training.locator('button.save').click();
    await expect(training.getByText(t.plState_done, { exact: true }).first()).toBeVisible();
    const acceptance = panel(page, 'acceptance-title');
    await acceptance.getByRole('button', { name: t.plDeliveryLink }).click();
    const handover = await acceptance.locator('input[readonly]').inputValue();
    await client.page.goto('about:blank');
    await client.page.goto(handover);
    await expect(client.page.getByRole('heading', { name: t.plAcceptDelivery })).toBeVisible();
    await client.screen('accept-delivery');
    await client.page.locator('input[name="name"]').fill('Sample Owner');
    await client.page.getByRole('checkbox', { name: t.plAcceptTick }).check();
    await rested();
    await client.page.getByRole('button', { name: t.plAcceptButton }).click();
    await expect(client.page.getByRole('status')).toBeVisible();

    // A template copied from this business, offered to one that has an owner.
    const owner = await someone(browser, info, locale, theme);
    await owner.join('Second Owner');
    const second = await owner.page.request.post('/api/workspace', {
      headers: { origin: origin(info) },
      data: { action: 'create', name: `Second ${tag}`, locale, currency: 'USD', template: 'education' },
    });
    expect(second.ok(), await second.text()).toBeTruthy();
    await page.reload();
    await page.locator('main select').first().selectOption({ label: company });
    const templates = panel(page, 'templates-title');
    await (await opened(templates, t.plSaveTemplate)).locator('input[name="name"]').fill(`Setup ${tag}`);
    await templates.locator('form button.save').click();
    await expect(templates.locator('li').filter({ hasText: `Setup ${tag}` })).toBeVisible();
    await staff.screen('delivery');

    // On paper only the receipt stands.
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.receipt')).toBeVisible();
    await expect(page.locator('.console-head')).toBeHidden();
    await expect(steps).toBeHidden();
    await page.emulateMedia({ media: 'screen' });

    await page
      .locator('main select')
      .first()
      .selectOption({ label: `Second ${tag}` });
    await panel(page, 'templates-title')
      .locator('li')
      .filter({ hasText: `Setup ${tag}` })
      .getByRole('button', { name: t.plOffer })
      .click();
    await expect(panel(page, 'templates-title').getByText(t.plWaitingReview)).toBeVisible();

    await owner.page.goto('/settings/starter');
    const offer = owner.page.locator('section').filter({ hasText: `Setup ${tag}` });
    await expect(offer).toBeVisible();
    await owner.screen('starter');
    await offer.getByRole('button', { name: t.plStarterTake }).click();
    await expect(offer.getByText(fill(t.plStarterDone, { date: '' }).trim()).first()).toBeVisible();

    // The assistant's own app sends the person here to allow it.
    const consent = new URLSearchParams({
      response_type: 'code',
      client_id: drafter.id,
      redirect_uri: 'http://127.0.0.1:9/callback',
      state: tag,
      code_challenge: 'a'.repeat(43),
      code_challenge_method: 'S256',
    });
    let sentBack = '';
    await page.route('http://127.0.0.1:9/**', (route) => {
      sentBack = route.request().url();
      return route.fulfill({ body: 'back' });
    });
    await page.goto(`/connect/assistant?${consent}`);
    await expect(page.locator('input[name="password"]')).toBeVisible();
    await staff.screen('consent');
    await page.locator('input[name="password"]').fill(password);
    await rested();
    await page.getByRole('button', { name: t.plAllow, exact: true }).click();
    await expect.poll(() => sentBack).toContain('code=');
    await page.waitForURL('http://127.0.0.1:9/**');

    // Stopping everything takes one reason and one press.
    await page.goto('/operator/assistants');
    const stop = await opened(panel(page, 'changes'), t.plStopAll);
    await stop.locator('input[name="reason"]').fill('Screen test stop');
    await stop.locator('button.save').click();
    await expect(panel(page, 'changes').locator('summary', { hasText: t.plLiftStop })).toBeVisible();
    await staff.screen('assistants-stopped');
    await prove(await opened(panel(page, 'changes'), t.plLiftStop));
    await expect(panel(page, 'changes').locator('summary', { hasText: t.plStopAll })).toBeVisible();

    const runner = panel(page, 'programs')
      .locator('li')
      .filter({ hasText: `Runner ${tag}` });
    await runner.getByRole('button', { name: t.plRemove, exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: t.plRemove, exact: true }).click();
    await expect(runner.getByText(t.plRevoked)).toBeVisible();

    const noise = /Failed to load resource|409|404/;
    for (const who of [staff, client, owner])
      expect(who.problems.filter((line) => !noise.test(line))).toEqual([]);
  });
