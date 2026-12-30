import { spawnSync } from 'node:child_process';
import { type Route, expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import { ar, en } from '../app/language';
import { byLink } from '../playwright.config';
import { checkScreen } from './screens';

test.skip(!process.env.CRM_TEST_OWNER_URL, 'the first link comes from the operator script on PostgreSQL');
test.use({ baseURL: byLink.origin });

const { origin } = byLink;
const password = 'handed-over-test-password';
const address = (name: string) => `${name}-${crypto.randomUUID()}@example.test`;
const tokenOf = (url: string) => new URL(url).hash.match(/[0-9a-f]{64}$/)![0];
const send = (request: APIRequestContext, path: string, data: object, workspace = '') =>
  request.post(path, { headers: { origin, 'x-workspace': workspace }, data });

function operators(...args: string[]) {
  const { CRM_TEST_OWNER_URL: url } = process.env;
  const env = { ...process.env, CRM_MIGRATION_DATABASE_URL: url, APP_ORIGIN: origin };
  return spawnSync(process.execPath, ['scripts/operator.mjs', ...args], { encoding: 'utf8', env });
}
const ownerLink = (email: string) => operators('invite', email).stdout.trim().split('\n').at(-1)!;

const codeFor = (key: string) => createOTP(base32.decode(key)).totp();
async function enrol(request: APIRequestContext) {
  const answer = await (await send(request, '/api/auth/two-factor/enable', { password })).json();
  const key = new URL(answer.totpURI).searchParams.get('secret')!;
  const code = await createOTP(base32.decode(key)).totp();
  expect((await send(request, '/api/auth/two-factor/verify-totp', { code })).ok()).toBeTruthy();
}
async function signUp(request: APIRequestContext, email: string, url: string) {
  const data = { email, name: email.split('-')[0], password, link: tokenOf(url) };
  return send(request, '/api/auth/sign-up/email', data);
}
/** An owner with an authenticator and one business, made through the same requests as the screens. */
async function owner(browser: Browser, name: string) {
  const context = await browser.newContext({ baseURL: origin, permissions: ['clipboard-write'] });
  const { request } = context;
  const email = address(name);
  const url = ownerLink(email);
  expect((await signUp(request, email, url)).ok()).toBeTruthy();
  expect((await send(request, '/api/link', { action: 'claim', token: tokenOf(url) })).ok()).toBeTruthy();
  await enrol(request);
  const business = { name: `${name} business`, template: 'blank', currency: 'GBP', locale: 'en' };
  const created = await send(request, '/api/workspace', { action: 'create', ...business });
  expect(created.ok()).toBeTruthy();
  const { id } = await created.json();
  const act = async (action: object) => (await send(request, '/api/workspace', action, id)).json();
  return { context, request, email, id, act };
}
const inBoth = async (page: Page, look: (t: typeof en, locale: 'en' | 'ar') => Promise<void>) => {
  for (const [locale, colorScheme] of [
    ['ar', 'dark'],
    ['en', 'light'],
  ] as const) {
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme });
    await look({ en, ar }[locale], locale);
  }
};

test('S1.01 · an owner opens a business from a link, with no email, and brings in staff the same way', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(180_000);
  const shot = (name: string) => (file: string) => info.outputPath(`${name}-${file}.png`);
  const email = address('first-owner');
  const link = ownerLink(email);

  // Nobody gets in without a link, or with a link made for someone else.
  for (const body of [{}, { link: tokenOf(link) }, { link: 'f'.repeat(64) }]) {
    const refused = await send(page.request, '/api/auth/sign-up/email', {
      ...body,
      email: address('stranger'),
      name: 'Stranger',
      password,
    });
    expect([refused.status(), (await refused.json()).code]).toEqual([403, 'INVITATION_REQUIRED']);
  }
  await page.goto('/today');
  await expect(page.getByRole('button', { name: en.signUp })).toHaveCount(0);
  await expect(page.getByText(en.forgotByHand)).toBeVisible();

  await inBoth(page, async (t, locale) => {
    await page.goto('about:blank');
    await page.goto(link);
    await expect(page.getByRole('heading', { name: t.signUp })).toBeVisible();
    await expect(page.getByText(t.ownerLinkText)).toBeVisible();
    await expect(page.getByLabel(t.email)).toHaveValue(email);
    await expect(page.getByLabel(t.email)).not.toBeEditable();
    await checkScreen(page, 'sign-up', shot(locale));
  });
  expect(page.url()).not.toContain(tokenOf(link));
  await page.getByLabel(en.name, { exact: true }).fill('First owner');
  await page.getByLabel(en.password).fill(password);
  await page.getByRole('button', { name: en.signUp }).click();
  // Nothing stands between a new account and its business.
  await expect(page.getByRole('button', { name: en.create })).toBeVisible();
  await inBoth(page, async (t, locale) => {
    await page.reload();
    await expect(page.getByRole('button', { name: t.create })).toBeVisible();
    await expect(page.getByText(t.mfaRequired)).toHaveCount(0);
    await checkScreen(page, 'business', shot(locale));
  });
  await page.getByLabel(en.business).fill('Linked business');
  // Neither a dropped line nor a page from something in between may read as a fault of the form.
  for (const lose of [
    (route: Route) => route.abort('connectionreset'),
    (route: Route) => route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' }),
  ]) {
    await page.route('**/api/workspace', lose, { times: 1 });
    await page.getByRole('button', { name: en.create }).click();
    await expect(page.getByText(en.noAnswer)).toBeVisible();
  }
  await page.getByRole('button', { name: en.create }).click();
  // The business makes its owner, and an owner sees nothing before setting up an authenticator.
  await expect(page).toHaveURL(/\/setup$/);
  await inBoth(page, async (t, locale) => {
    await page.reload();
    await expect(page.getByText(t.mfaWhy)).toBeVisible();
    await expect(page.getByRole('button', { name: t.signOut })).toBeVisible();
    await expect(page.getByRole('button', { name: t.cancel })).toHaveCount(0);
    await checkScreen(page, 'authenticator', shot(locale));
  });
  await page.getByLabel(en.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: en.mfaRequired }).click();
  const key = await page.getByLabel(en.mfaKey).textContent();
  await page.getByLabel(en.mfaCode).fill(await codeFor(key!));
  await page.getByRole('button', { name: en.mfaVerify }).click();
  await expect(page).toHaveURL(/\/setup$/);

  // A password alone no longer opens anything, and an owner can swap the authenticator but not switch it off.
  const otherDevice = await browser.newContext({ baseURL: origin });
  const signIn = await send(otherDevice.request, '/api/auth/sign-in/email', { email, password });
  expect((await signIn.json()).twoFactorRedirect).toBe(true);
  await otherDevice.close();
  await page.goto('/settings');
  await expect(page.getByText(en.authenticatorOn)).toBeVisible();
  await expect(page.getByText(en.authenticatorReplace).first()).toBeVisible();
  await expect(page.getByText(en.authenticatorTurnOff)).toHaveCount(0);

  await page.goto('/settings/team');
  const staffEmail = address('linked-agent');
  await page.getByLabel(en.email).fill(staffEmail);
  await page.getByRole('button', { name: en.invite }).click();
  const shared = page.getByLabel(`${en.linkToShare}: ${staffEmail}`);
  const staffLink = await shared.inputValue();
  await expect(page.getByText(en.inviteByHand)).toBeVisible();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await page.getByRole('button', { name: `${en.devCopy}: ${staffEmail}` }).click();
  await expect(page.getByRole('button', { name: `${en.devCopy}: ${staffEmail}` })).toHaveText(en.devCopied);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(staffLink);

  const agent = await browser.newContext({ baseURL: origin });
  try {
    const staff = await agent.newPage();
    await staff.goto(staffLink);
    await expect(
      staff.getByText(en.invitedAs.replace('{business}', 'Linked business').replace('{role}', en.agent)),
    ).toBeVisible();
    await staff.getByLabel(en.name, { exact: true }).fill('Linked agent');
    await staff.getByLabel(en.password).fill(password);
    await staff.getByRole('button', { name: en.signUp }).click();
    await expect(staff.getByRole('heading', { name: en.today, exact: true })).toBeVisible();
    // A setting that could never send anything is not offered.
    await staff.goto('/settings');
    await expect(staff.getByRole('heading', { name: en.preferences })).toBeVisible();
    await expect(staff.getByText(en.digestOn)).toHaveCount(0);

    // Offered in the settings, asked for from then on, and theirs to switch off.
    await expect(staff.getByText(en.authenticatorOff)).toBeVisible();
    const setUp = staff.getByRole('button', { name: en.mfaRequired });
    await setUp.click();
    await staff.getByRole('button', { name: en.cancel }).click();
    await setUp.click();
    await staff.getByLabel(en.password, { exact: true }).fill(password);
    await setUp.click();
    const staffKey = await staff.getByLabel(en.mfaKey).textContent();
    await staff.getByLabel(en.mfaCode).fill(await codeFor(staffKey!));
    await staff.getByRole('button', { name: en.mfaVerify }).click();
    await expect(staff.getByText(en.authenticatorOn)).toBeVisible();
    await inBoth(staff, async (t, locale) => {
      await staff.reload();
      await staff.locator('summary').getByText(t.authenticatorTurnOff).click();
      await checkScreen(staff, 'turn-off', shot(locale));
    });
    const off = staff.locator('form').filter({ hasText: en.authenticatorTurnOffHelp });
    await off.getByLabel(en.password).fill(password);
    await off.getByLabel(en.mfaCode).fill('000000');
    await off.getByRole('button', { name: en.authenticatorTurnOff }).click();
    await expect(staff.getByText(en.authenticatorRefused)).toBeVisible();
    await off.getByLabel(en.password).fill(password);
    await off.getByLabel(en.mfaCode).fill(await codeFor(staffKey!));
    await off.getByRole('button', { name: en.authenticatorTurnOff }).click();
    await expect(staff.getByText(en.authenticatorOff)).toBeVisible();

    const late = await browser.newContext({ baseURL: origin });
    const latecomer = await late.newPage();
    await latecomer.goto(staffLink);
    await expect(latecomer.getByText(en.linkClosed)).toBeVisible();
    await late.close();

    await page.reload();
    await page
      .getByRole('listitem')
      .filter({ hasText: 'Linked agent' })
      .locator('summary')
      .filter({ hasText: en.change })
      .click();
    await page.getByRole('button', { name: `${en.passwordLink}: Linked agent` }).click();
    await page.getByRole('dialog').getByRole('button', { name: en.passwordLink }).click();
    const reset = await page.getByLabel(`${en.linkToShare}: Linked agent`).inputValue();
    await inBoth(page, async (t, locale) => {
      await page.reload();
      await page.getByLabel(t.email).fill(address('drawn'));
      await page.getByRole('button', { name: t.invite }).click();
      await expect(page.getByRole('button', { name: new RegExp(`^${t.devCopy}: drawn`) })).toBeVisible();
      await checkScreen(page, 'team', shot(locale));
    });
    await staff.goto(reset);
    await staff.getByLabel(en.newPassword).fill('second-handed-password');
    await staff.getByRole('button', { name: en.saveNewPassword }).click();
    await expect(staff.getByText(en.passwordUpdated)).toBeVisible();
    expect((await staff.request.get('/api/workspace')).status()).toBe(401);
    await staff.getByLabel(en.email).fill(staffEmail);
    await staff.getByLabel(en.password).fill('second-handed-password');
    await staff.getByRole('button', { name: en.signIn, exact: true }).click();
    await expect(staff.getByRole('heading', { name: en.today, exact: true })).toBeVisible();
    const replay = { token: new URL(reset).searchParams.get('token'), newPassword: password };
    expect((await send(staff.request, '/api/auth/reset-password', replay)).status()).toBe(400);
    expect((await send(staff.request, '/api/auth/request-password-reset', { email })).status()).toBe(400);
  } finally {
    await agent.close();
  }
});

test('S1.05 · a link for one business never opens another, whoever holds the address', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const [first, second] = [await owner(browser, 'first'), await owner(browser, 'second')];
  const stranger = await browser.newContext({ baseURL: origin });
  try {
    // The first owner registers someone else's address with their own invitation.
    const taken = address('taken');
    const { url } = await first.act({ action: 'invite', role: 'agent', email: taken });
    expect((await signUp(stranger.request, taken, url)).ok()).toBeTruthy();
    expect(
      (
        await send(stranger.request, '/api/workspace', { action: 'join', token: tokenOf(url) }, first.id)
      ).ok(),
    ).toBeTruthy();
    const other = await second.act({ action: 'invite', role: 'agent', email: taken });
    const seen = await (await stranger.request.get('/api/workspace')).json();
    expect([seen.invited, seen.rights.mayOwn]).toEqual([[], false]);
    const { invitations } = await (
      await second.request.get('/api/workspace', { headers: { 'x-workspace': second.id } })
    ).json();
    const byId = { action: 'join', invitation: invitations[0].id };
    expect((await send(stranger.request, '/api/workspace', byId, second.id)).status()).toBe(403);
    expect(operators('invite', taken).status).toBe(0);
    expect((await (await stranger.request.get('/api/workspace')).json()).rights.mayOwn).toBe(false);
    expect(operators('add', taken)).toMatchObject({ status: 1 });

    // Once the person works in two businesses, neither owner can take over the account.
    const joined = { action: 'join', token: tokenOf(other.url) };
    expect((await send(stranger.request, '/api/workspace', joined, second.id)).ok()).toBeTruthy();
    const { staff } = await (
      await first.request.get('/api/workspace', { headers: { 'x-workspace': first.id } })
    ).json();
    const member = staff.find(({ role }: { role: string }) => role === 'agent').user_id;
    const change = { action: 'password-link', member };
    expect(await first.act(change)).toMatchObject({ error: 'passwordElsewhere' });
    expect((await send(stranger.request, '/api/workspace', change, first.id)).status()).toBe(403);

    // An owner's link opens one business, for the address it was made for.
    const link = ownerLink(taken);
    const claim = { action: 'claim', token: tokenOf(link) };
    expect((await send(second.request, '/api/link', claim)).status()).toBe(403);
    expect((await send(stranger.request, '/api/link', claim)).ok()).toBeTruthy();
    await enrol(stranger.request);
    const open = (name: string) =>
      send(stranger.request, '/api/workspace', {
        action: 'create',
        name,
        template: 'blank',
        currency: 'GBP',
        locale: 'en',
      });
    expect((await open('Third business')).ok()).toBeTruthy();
    expect((await send(stranger.request, '/api/link', { ...claim, action: 'read' })).status()).toBe(404);
  } finally {
    await Promise.all([first.context.close(), second.context.close(), stranger.close()]);
  }
});

test('S1.09 · the operator hands over links for new owners, passwords and lost authenticators', async ({
  browser,
}, info) => {
  test.setTimeout(150_000);
  const [staff, client] = [await owner(browser, 'operator'), await owner(browser, 'client')];
  try {
    expect(operators('add', staff.email)).toMatchObject({ status: 0 });
    const page = await staff.context.newPage();
    await page.goto('/operator');
    const part = (title: string) =>
      page.locator('section').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    const newcomer = address('newcomer');
    const owners = part(en.newOwners);
    await owners.getByLabel(en.email).fill(newcomer);
    await owners.getByRole('button', { name: en.makeLink }).click();
    const field = owners.getByLabel(`${en.linkToShare}: ${newcomer}`);
    const old = await field.inputValue();
    await owners.getByRole('button', { name: `${en.newLink}: ${newcomer}` }).click();
    await expect(field).not.toHaveValue(old);
    const read = (url: string) => send(client.request, '/api/link', { action: 'read', token: tokenOf(url) });
    expect((await read(old)).status()).toBe(404);
    expect(await (await read(await field.inputValue())).json()).toMatchObject({
      email: newcomer,
      known: false,
    });

    const passwords = part(en.forgottenPasswords);
    const ask = async (email: string) => {
      await passwords.getByLabel(en.email).fill(email);
      await passwords.getByLabel(en.resetReason).fill('Called the number on file');
      await passwords.getByRole('button', { name: en.passwordLink }).click();
    };
    await ask(address('nobody'));
    await expect(page.getByText(en.noAccount)).toBeVisible();
    await ask(client.email);
    const url = await passwords.getByLabel(`${en.linkToShare}: ${client.email}`).inputValue();
    const token = new URL(url).searchParams.get('token');
    const saved = await send(client.request, '/api/auth/reset-password', { token, newPassword: password });
    expect(saved.ok()).toBeTruthy();
    // The authenticator still stands between a new password and the business.
    const back = await send(client.request, '/api/auth/sign-in/email', { email: client.email, password });
    expect((await back.json()).twoFactorRedirect).toBe(true);

    const lost = part(en.lostAuthenticators);
    await lost.getByLabel(en.email).fill(client.email);
    await lost.getByLabel(en.resetReason).fill('Called the number on file');
    await lost.getByRole('button', { name: en.startReset }).click();
    const keep = await lost.getByLabel(`${en.linkToShare}: ${client.email}`).inputValue();
    await inBoth(page, async (t, locale) => {
      await page.reload();
      await page.getByRole('button', { name: `${t.newLink}: ${newcomer}` }).click();
      await expect(page.getByLabel(`${t.linkToShare}: ${newcomer}`)).toBeVisible();
      await checkScreen(page, 'console', (file) => info.outputPath(`${locale}-${file}.png`));
    });
    const reader = await client.context.newPage();
    await reader.goto(keep);
    await reader.getByRole('button', { name: en.keepButton }).click();
    await expect(reader.getByText(en.keepDone)).toBeVisible();
    await page.reload();
    await expect(lost.getByRole('button', { name: `${en.stopReset}: ${client.email}` })).toHaveCount(0);
  } finally {
    await Promise.all([staff.context.close(), client.context.close()]);
  }
});

test('PH-W1 · support makes password links for owners only, and the owner reads about each one', async ({
  browser,
}, info) => {
  test.setTimeout(150_000);
  const [staff, client] = [await owner(browser, 'support'), await owner(browser, 'rania')];
  const agent = await browser.newContext({ baseURL: origin });
  try {
    expect(operators('add', staff.email)).toMatchObject({ status: 0 });
    const helped = address('agent');
    const { url } = await client.act({ action: 'invite', role: 'agent', email: helped });
    expect((await signUp(agent.request, helped, url)).ok()).toBeTruthy();
    const join = { action: 'join', token: tokenOf(url) };
    expect((await send(agent.request, '/api/workspace', join, client.id)).ok()).toBeTruthy();

    const page = await staff.context.newPage();
    const passwords = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: en.forgottenPasswords, exact: true }) });
    await page.goto('/operator');
    const ask = async (email: string) => {
      await passwords.getByLabel(en.email).fill(email);
      await passwords.getByLabel(en.resetReason).fill('Called the number on file');
      await passwords.getByRole('button', { name: en.passwordLink }).click();
    };
    await ask(helped);
    await expect(page.getByText(en.passwordNotOwner)).toBeVisible();
    expect(operators('password', helped)).toMatchObject({ status: 1, stdout: '' });
    expect(operators('password', address('nobody'))).toMatchObject({ status: 1, stdout: '' });

    // The owner has Today open when the link is made.
    const reader = await client.context.newPage();
    await reader.goto('/today');
    await expect(reader.getByRole('heading', { name: en.today, exact: true })).toBeVisible();
    await expect(reader.getByText(en.linkMadeYours)).toHaveCount(0);
    await ask(client.email);
    await expect(passwords.getByLabel(`${en.linkToShare}: ${client.email}`)).toBeVisible();
    await expect(reader.getByRole('heading', { name: en.linkMadeYours })).toBeVisible();
    expect(operators('password', client.email).stdout).toContain('reset=1&token=');
    const reason = (t: typeof en) => t.activityReason.replace('{reason}', 'Called the number on file');
    await inBoth(reader, async (t, locale) => {
      await reader.goto('/today');
      const notices = reader.getByRole('heading', { name: t.linkMadeYours });
      await expect(notices).toHaveCount(2);
      await expect(reader.getByText(reason(t))).toHaveCount(1);
      await checkScreen(reader, 'notice', (file) => info.outputPath(`${locale}-${file}.png`));
      await reader.goto('/settings/activity');
      const made = reader.locator('main .line').filter({ hasText: t.did_supportPassword });
      await expect(made).toHaveCount(2);
      await expect(made.filter({ hasText: reason(t) })).toHaveCount(1);
      await expect(made.first()).toContainText(t.bySupport);
      await expect(made.first()).toContainText(t.activityAbout.replace('{name}', 'rania'));
      await checkScreen(reader, 'activity', (file) => info.outputPath(`${locale}-${file}.png`));
    });
    await reader.goto('/today');
    for (const left of [1, 0]) {
      await reader.getByRole('button', { name: en.linkMadeRead }).first().click();
      await expect(reader.getByRole('heading', { name: en.linkMadeYours })).toHaveCount(left);
    }
    await reader.reload();
    await expect(reader.getByRole('heading', { name: en.today, exact: true })).toBeVisible();
    await expect(reader.getByRole('heading', { name: en.linkMadeYours })).toHaveCount(0);
  } finally {
    await Promise.all([staff.context.close(), client.context.close(), agent.close()]);
  }
});

test('PH-H6b · owners, managers and operators have to use an authenticator, and agents choose', async ({
  browser,
}, info) => {
  test.setTimeout(150_000);
  const client = await owner(browser, 'plain');
  const manager = await browser.newContext({ baseURL: origin });
  const agent = await browser.newContext({ baseURL: origin });
  try {
    for (const [context, role] of [
      [manager, 'manager'],
      [agent, 'agent'],
    ] as const) {
      const email = address(role);
      const { url } = await client.act({ action: 'invite', role, email });
      expect((await signUp(context.request, email, url)).ok()).toBeTruthy();
      const join = { action: 'join', token: tokenOf(url) };
      expect((await send(context.request, '/api/workspace', join, client.id)).ok()).toBeTruthy();
    }
    expect((await agent.request.get('/api/workspace')).ok()).toBeTruthy();
    const refused = await manager.request.get('/api/workspace');
    expect([refused.status(), (await refused.json()).error]).toEqual([403, 'mfaRequired']);
    const change = await send(
      manager.request,
      '/api/workspace',
      { action: 'invite', role: 'agent' },
      client.id,
    );
    expect(change.status()).toBe(403);

    const page = await manager.newPage();
    await inBoth(page, async (t, locale) => {
      await page.goto('/settings');
      await expect(page.getByRole('heading', { name: t.mfaRequired })).toBeVisible();
      await expect(page.getByRole('button', { name: t.signOut })).toBeVisible();
      await checkScreen(page, 'manager-required', (file) => info.outputPath(`${locale}-${file}.png`));
    });
    await enrol(manager.request);
    expect((await manager.request.get('/api/workspace')).ok()).toBeTruthy();
    await page.goto('/settings');
    await expect(page.getByText(en.authenticatorOn)).toBeVisible();
    await expect(page.getByText(en.authenticatorTurnOff)).toHaveCount(0);

    expect(operators('add', client.email)).toMatchObject({ status: 0 });
    expect((await client.request.get('/api/operator')).ok()).toBeTruthy();
  } finally {
    await Promise.all([client.context.close(), manager.close(), agent.close()]);
  }
});
