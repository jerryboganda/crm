import { spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

const mailbox = process.env.CRM_TEST_AUTH_MAIL_DIR!;
const email = 'verified-owner@example.test';

async function findMail(purpose: string, recipient = email) {
  for (const file of await readdir(mailbox)) {
    const mail = JSON.parse(await readFile(join(mailbox, file), 'utf8'));
    if (mail.to === recipient && mail.purpose === purpose) return new URL(mail.url);
  }
}

test('S1.01 and S1.04 · verifying an email unlocks signup and recovery ends existing sessions', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000);
  const origin = process.env.CRM_TEST_ORIGIN!;
  const password = 'first-long-test-password';
  const newPassword = 'second-long-test-password';
  const outsideFixture = await page.request.post('/api/auth/sign-up/email', {
    headers: { origin },
    data: { email: 'unapproved@example.invalid', name: 'Outside the fixture', password },
  });
  expect(outsideFixture.status()).toBe(400);
  await page.goto('/today');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Verified owner');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Check your email for a verification link.')).toBeVisible({ timeout: 5000 });
  expect((await page.request.get('/api/workspace')).status()).toBe(401);
  const unverified = await page.request.post('/api/auth/sign-in/email', {
    headers: { origin },
    data: { email, password },
  });
  expect(unverified.status()).toBe(403);
  const verify = await findMail('verify-email');
  expect(verify?.origin).toBe(origin);
  expect((await page.request.get(verify!.href)).ok()).toBeTruthy();

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Create workspace' })).toBeVisible();
  const create = () =>
    page.request.post('/api/workspace', {
      headers: { origin },
      data: { action: 'create', name: 'Verified business', template: 'blank', currency: 'GBP', locale: 'en' },
    });
  const second = await browser.newContext({ baseURL: origin });
  try {
    expect(
      (
        await second.request.post('/api/auth/sign-in/email', {
          headers: { origin },
          data: { email, password },
        })
      ).ok(),
    ).toBeTruthy();
    const created = await create();
    expect(created.ok()).toBeTruthy();
    const { id: workspace } = await created.json();
    expect((await second.request.get('/api/workspace')).ok()).toBeTruthy();
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Set up an authenticator' }).click();
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Set up an authenticator' }).click();
    const key = await page.getByLabel('Enter this setup key in your authenticator app.').textContent();
    const codes = await page.locator('form ul li').allTextContents();
    await page.getByLabel('Authenticator or recovery code').fill(await createOTP(base32.decode(key!)).totp());
    await page.getByRole('button', { name: 'Verify code' }).click();
    await expect(page.getByRole('heading', { name: 'Sign-in security' })).toBeVisible();
    expect((await second.request.get('/api/workspace')).status()).toBe(403);
    const managerEmail = 'verified-manager@example.test';
    const scoped = { origin, 'x-workspace': workspace };
    const invite = await page.request.post('/api/workspace', {
      headers: scoped,
      data: { action: 'invite', role: 'manager', email: managerEmail },
    });
    expect(invite.ok()).toBeTruthy();
    const inviteToken = new URL((await invite.json()).url).hash.split('.')[1];
    const manager = await browser.newContext({ baseURL: origin });
    try {
      const signup = await manager.request.post('/api/auth/sign-up/email', {
        headers: { origin },
        data: { email: managerEmail, name: 'Test manager', password },
      });
      expect(signup.ok()).toBeTruthy();
      const link = await findMail('verify-email', managerEmail);
      expect(link?.origin).toBe(origin);
      expect((await manager.request.get(link!.href)).ok()).toBeTruthy();
      expect(
        (
          await manager.request.post('/api/auth/sign-in/email', {
            headers: { origin },
            data: { email: managerEmail, password },
          })
        ).ok(),
      ).toBeTruthy();
      const join = () =>
        manager.request.post('/api/workspace', {
          headers: scoped,
          data: { action: 'join', token: inviteToken },
        });
      expect((await join()).ok()).toBeTruthy();
    } finally {
      await manager.close();
    }
    const agentEmail = 'invited-agent@example.test';
    await page.goto('/settings/team');
    await page.getByLabel('Email').fill(agentEmail);
    await page.getByRole('button', { name: 'Create invitation' }).click();
    await expect.poll(() => findMail('invitation', agentEmail)).toBeTruthy();
    expect((await findMail('invitation', agentEmail))!.origin).toBe(origin);
    await expect(page.getByText(/^Email sent /)).toBeVisible({ timeout: 20_000 });
    const agent = await browser.newContext({ baseURL: origin });
    try {
      const staff = await agent.newPage();
      await staff.request.post('/api/auth/sign-up/email', {
        headers: { origin },
        data: { email: agentEmail, name: 'Invited agent', password },
      });
      await staff.request.get((await findMail('verify-email', agentEmail))!.href);
      await staff.goto('/today');
      await staff.getByLabel('Email').fill(agentEmail);
      await staff.getByLabel('Password').fill(password);
      await staff.getByRole('button', { name: 'Sign in', exact: true }).click();
      await staff.getByRole('button', { name: 'Join Verified business' }).click();
      await expect(staff.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
      const { active } = await (await staff.request.get('/api/workspace')).json();
      expect(active).toMatchObject({ id: workspace, role: 'agent' });
      await page.reload();
      await page.getByRole('button', { name: 'Remove access: Invited agent' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Remove access' }).click();
      await expect(page.getByText('Invited agent')).toHaveCount(0);
      const refused = await staff.request.get('/api/workspace', { headers: { 'x-workspace': workspace } });
      expect(refused.status()).toBe(401);
      await staff.reload();
      await staff.getByLabel('Email').fill(agentEmail);
      await staff.getByLabel('Password').fill(password);
      await staff.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expect(staff.getByRole('button', { name: 'Create workspace' })).toBeVisible();
      const outside = await staff.request.get('/api/workspace', { headers: { 'x-workspace': workspace } });
      expect(outside.status()).toBe(403);
    } finally {
      await agent.close();
    }
    const otherSession = await second.request.post('/api/auth/sign-in/email', {
      headers: { origin },
      data: { email, password },
    });
    expect(otherSession.ok()).toBeTruthy();
    expect((await otherSession.json()).twoFactorRedirect).toBe(true);
    const verifyBackup = (code: string) =>
      second.request.post('/api/auth/two-factor/verify-backup-code', {
        headers: { origin },
        data: { code },
      });
    expect((await verifyBackup(codes[0])).ok()).toBeTruthy();
    expect((await second.request.get('/api/workspace')).ok()).toBeTruthy();
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Sign out other sessions' }).click({ timeout: 5000 });
    await expect(page.getByText('Other sessions signed out.')).toBeVisible();
    expect((await second.request.get('/api/workspace')).status()).toBe(401);
    expect((await page.request.get('/api/workspace')).ok()).toBeTruthy();
    const recovery = await second.newPage();
    await recovery.goto('/today');
    await recovery.getByRole('button', { name: 'Forgot password?' }).click();
    await recovery.getByLabel('Email').fill(email);
    await recovery.getByRole('button', { name: 'Send reset link' }).click();
    await expect(recovery.getByText('If this account exists, a reset link has been sent.')).toBeVisible();
    const link = await findMail('reset-password');
    expect(link?.origin).toBe(origin);
    await recovery.goto(link!.href);
    await recovery.getByLabel('New password').fill(newPassword);
    await recovery.getByRole('button', { name: 'Save new password' }).click();
    await expect(recovery.getByText('Password updated. Sign in with your new password.')).toBeVisible();
    expect((await page.request.get('/api/workspace')).status()).toBe(401);
    const replay = await recovery.request.get(link!.href, { maxRedirects: 0 });
    expect(new URL(replay.headers().location, origin).searchParams.get('error')).toBe('INVALID_TOKEN');
    const signIn = (attempt: string) =>
      recovery.request.post('/api/auth/sign-in/email', {
        headers: { origin },
        data: { email, password: attempt },
      });
    expect((await signIn(password)).status()).toBe(401);
    await recovery.getByLabel('Email').fill(email);
    await recovery.getByLabel('Password').fill(newPassword);
    await recovery.getByRole('button', { name: 'Sign in', exact: true }).click();
    await recovery.getByLabel('Authenticator or recovery code').fill(codes[1]);
    expect((await recovery.request.get('/api/workspace')).status()).toBe(401);
    await recovery.getByRole('button', { name: 'Verify code' }).click();
    await expect(recovery.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
    expect((await recovery.request.get('/api/workspace')).ok()).toBeTruthy();
  } finally {
    await second.close();
  }
});

test('PH-H2 · ten wrong authenticator codes lock the account, also across sign-ins and for the right code', async ({
  request,
  playwright,
}) => {
  const origin = process.env.CRM_TEST_ORIGIN!;
  const [email, password] = [`locked-${crypto.randomUUID()}@example.test`, 'locked-long-test-password'];
  const send = (from: typeof request, path: string, data: object) =>
    from.post(`/api/auth/${path}`, { headers: { origin }, data });
  await send(request, 'sign-up/email', { email, name: 'Locked', password });
  await request.get((await findMail('verify-email', email))!.href);
  await send(request, 'sign-in/email', { email, password });
  const { totpURI } = await (await send(request, 'two-factor/enable', { password })).json();
  const otp = createOTP(base32.decode(new URL(totpURI).searchParams.get('secret')!));
  expect((await send(request, 'two-factor/verify-totp', { code: await otp.totp() })).ok()).toBeTruthy();

  // Each sign-in allows five codes, so the count has to go on over the next one.
  const answers: number[] = [];
  for (const tries of [5, 5, 0]) {
    const other = await playwright.request.newContext({ baseURL: origin });
    expect((await send(other, 'sign-in/email', { email, password })).ok()).toBeTruthy();
    const right = await otp.totp();
    const wrong = right === '000000' ? '111111' : '000000';
    for (let one = 0; one < tries; one++)
      answers.push((await send(other, 'two-factor/verify-totp', { code: wrong })).status());
    if (!tries) answers.push((await send(other, 'two-factor/verify-totp', { code: right })).status());
    await other.dispose();
  }
  expect(answers).toEqual([...Array(10).fill(401), 429]);
});

test('S1.04 · replacing or resetting an authenticator ends sessions and asks for a new one', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(150_000);
  const origin = process.env.CRM_TEST_ORIGIN!;
  const password = 'replacement-long-test-password';
  const send = (request: typeof page.request, path: string, data: object, workspace = '') =>
    request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
  const totp = async (key: string) => createOTP(base32.decode(key)).totp();
  const join = async (request: typeof page.request, name: string) => {
    const address = `${name}-${crypto.randomUUID()}@example.test`;
    expect(
      (await send(request, '/api/auth/sign-up/email', { email: address, name, password })).ok(),
    ).toBeTruthy();
    await request.get((await findMail('verify-email', address))!.href);
    expect((await send(request, '/api/auth/sign-in/email', { email: address, password })).ok()).toBeTruthy();
    return address;
  };
  const enrol = async (request: typeof page.request) => {
    const answer = await (await send(request, '/api/auth/two-factor/enable', { password })).json();
    const key = new URL(answer.totpURI).searchParams.get('secret')!;
    expect(
      (await send(request, '/api/auth/two-factor/verify-totp', { code: await totp(key) })).ok(),
    ).toBeTruthy();
    return { key, codes: answer.backupCodes as string[] };
  };
  const secondDevice = await browser.newContext({ baseURL: origin });
  const colleague = await browser.newContext({ baseURL: origin });
  try {
    const owner = await join(page.request, 'replacing-owner');
    const first = await enrol(page.request);
    const created = await send(page.request, '/api/workspace', {
      action: 'create',
      name: 'Replacing business',
      template: 'blank',
      currency: 'GBP',
      locale: 'en',
      timeZone: 'UTC',
    });
    const { id: workspace } = await created.json();
    await send(secondDevice.request, '/api/auth/sign-in/email', { email: owner, password });
    expect(
      (
        await send(secondDevice.request, '/api/auth/two-factor/verify-backup-code', { code: first.codes[0] })
      ).ok(),
    ).toBeTruthy();
    expect((await secondDevice.request.get('/api/workspace')).ok()).toBeTruthy();

    await page.goto('/settings');
    for (const [locale, theme] of [
      ['ar', 'dark'],
      ['en', 'light'],
    ] as const) {
      await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
      await page.reload();
      await page.getByText({ en, ar }[locale].authenticatorReplace).first().click();
      await checkScreen(page, 'security', (file) => info.outputPath(`${file}-${locale}.png`));
    }
    const replace = page.locator('form').filter({ hasText: 'Use this when you change phones' });
    await replace.getByLabel('Password').fill(password);
    await replace.getByLabel('Authenticator or recovery code').fill('000000');
    await replace.getByRole('button', { name: 'Replace authenticator' }).click();
    await expect(page.getByText('The password or code is not right. Nothing changed.')).toBeVisible();
    expect((await secondDevice.request.get('/api/workspace')).ok()).toBeTruthy();
    await replace.getByLabel('Password').fill(password);
    await replace.getByLabel('Authenticator or recovery code').fill(first.codes[1]);
    await replace.getByRole('button', { name: 'Replace authenticator' }).click();
    await expect(page.getByRole('heading', { name: 'Set up an authenticator' })).toBeVisible();
    expect((await secondDevice.request.get('/api/workspace')).status()).toBe(401);
    expect((await page.request.get('/api/workspace')).ok()).toBeTruthy();
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Set up an authenticator' }).click();
    const key = await page.getByLabel('Enter this setup key in your authenticator app.').textContent();
    expect(key).not.toBe(first.key);
    await page.getByLabel('Authenticator or recovery code').fill(await totp(key!));
    await page.getByRole('button', { name: 'Verify code' }).click();
    await expect(page.getByRole('heading', { name: 'Sign-in security' })).toBeVisible();
    await expect.poll(() => findMail('authenticator-removed', owner)).toBeTruthy();

    const manager = await join(colleague.request, 'replacing-manager');
    await enrol(colleague.request);
    const invited = await (
      await send(
        page.request,
        '/api/workspace',
        { action: 'invite', role: 'manager', email: manager },
        workspace,
      )
    ).json();
    const token = new URL(invited.url).hash.split('.')[1];
    expect(
      (await send(colleague.request, '/api/workspace', { action: 'join', token }, workspace)).ok(),
    ).toBeTruthy();
    expect((await colleague.request.get('/api/workspace')).ok()).toBeTruthy();
    await page.goto('/settings/team');
    await page
      .getByRole('listitem')
      .filter({ hasText: 'replacing-manager' })
      .locator('summary')
      .filter({ hasText: 'Change' })
      .click();
    await page.getByRole('button', { name: 'Reset authenticator: replacing-manager' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Reset authenticator' }).click();
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    expect((await colleague.request.get('/api/workspace')).status()).toBe(401);
    await send(colleague.request, '/api/auth/sign-in/email', { email: manager, password });
    expect((await colleague.request.get('/api/workspace')).ok()).toBeTruthy();

    if (process.env.CRM_TEST_OWNER_URL) {
      const operators = (...args: string[]) =>
        spawnSync(process.execPath, ['scripts/operator.mjs', ...args], {
          encoding: 'utf8',
          env: { ...process.env, CRM_MIGRATION_DATABASE_URL: process.env.CRM_TEST_OWNER_URL },
        });
      expect(operators().status).toBe(2);
      expect(operators('add', 'nobody@example.test').status).toBe(1);
      expect(operators('add', owner).stdout).toContain(owner);
      const after = operators('remove', owner.toUpperCase());
      expect([after.status, after.stdout.includes(owner)]).toEqual([0, false]);
      expect(operators('add', manager)).toMatchObject({ status: 0 });
      expect(operators('list').stdout).toContain(manager);
      // Without an authenticator an operator is refused, and the console offers only the setup.
      const refused = await colleague.request.get('/api/operator');
      expect([refused.status(), (await refused.json()).error]).toEqual([403, 'authenticatorRequired']);
      const locked = await colleague.newPage();
      await locked.goto('/operator');
      await expect(locked.getByText(en.authenticatorAdviceOperator)).toBeVisible();
      await expect(locked.getByRole('button', { name: en.mfaRequired })).toBeVisible();
      await expect(locked.getByRole('heading', { name: 'Lost authenticators' })).toHaveCount(0);
      await checkScreen(locked, 'console-locked', (file) => info.outputPath(`${file}.png`));
      await locked.close();
      await enrol(colleague.request);
      expect((await colleague.request.get('/api/operator')).ok()).toBeTruthy();
      const console = await colleague.newPage();
      await console.goto('/operator');
      const lost = console
        .locator('section')
        .filter({ has: console.getByRole('heading', { name: 'Lost authenticators' }) });
      await lost.getByLabel('Email').fill(owner);
      await lost.getByLabel('How you confirmed who is asking').fill('Called the number on file');
      await lost.getByRole('button', { name: 'Start the 24-hour reset' }).click();
      await expect(lost.getByRole('button', { name: `Stop reset: ${owner}` })).toBeVisible();
      const link = await findMail('authenticator-reset', owner);
      await secondDevice.request.get(link!.href);
      await console.reload();
      await expect(lost.getByRole('button', { name: `Stop reset: ${owner}` })).toBeVisible();
      const reader = await secondDevice.newPage();
      await reader.goto(link!.href);
      await reader.getByRole('button', { name: 'I still have it' }).click();
      await expect(reader.getByText('The reset was stopped. Your authenticator still works.')).toBeVisible();
      await console.reload();
      await expect(lost.getByRole('button', { name: `Stop reset: ${owner}` })).toHaveCount(0);
      expect((await page.request.get('/api/workspace')).ok()).toBeTruthy();
      await lost.getByLabel('Email').fill(owner);
      await lost.getByLabel('How you confirmed who is asking').fill('Asked again by mistake');
      await lost.getByRole('button', { name: 'Start the 24-hour reset' }).click();
      await lost.getByRole('button', { name: `Stop reset: ${owner}` }).click();
      await expect(lost.getByRole('button', { name: `Stop reset: ${owner}` })).toHaveCount(0);

      // Registration is open on the test server, so the closed state is drawn from a changed answer.
      await console.route('**/api/operator', async (route) => {
        const answer = await route.fetch();
        const json = await answer.json();
        await route.fulfill({ response: answer, json: json.health ? { ...json, signupOpen: false } : json });
      });
      await console.reload();
      const owners = console
        .locator('section')
        .filter({ has: console.getByRole('heading', { name: 'New business owners' }) });
      const newcomer = `newcomer-${crypto.randomUUID()}@example.test`;
      await owners.getByLabel('Email').fill(newcomer);
      await owners.getByRole('button', { name: 'Approve owner' }).click();
      const withdraw = owners.getByRole('button', { name: `Withdraw: ${newcomer}` });
      await expect(withdraw).toBeVisible();
      expect(await findMail('owner-approved', newcomer)).toBeTruthy();
      await withdraw.click();
      await expect(withdraw).toHaveCount(0);
    }
  } finally {
    await Promise.all([secondDevice.close(), colleague.close()]);
  }
});
