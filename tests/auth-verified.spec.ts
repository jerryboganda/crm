import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';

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
  await page.goto('/');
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
  expect((await create()).status()).toBe(403);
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
    await page.getByLabel('Business name').fill('Verified business');
    await page.getByRole('button', { name: 'Create workspace' }).click();
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Set up an authenticator' }).click();
    const key = await page.getByLabel('Enter this setup key in your authenticator app.').textContent();
    const codes = await page.locator('form ul li').allTextContents();
    await page.getByLabel('Authenticator or recovery code').fill(await createOTP(base32.decode(key!)).totp());
    await page.getByRole('button', { name: 'Verify code' }).click();
    await expect(page.getByRole('button', { name: 'Create workspace' })).toBeVisible();
    const created = await create();
    expect(created.ok()).toBeTruthy();
    const { id: workspace } = await created.json();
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
      expect((await join()).status()).toBe(403);
      const enrollment = await manager.request.post('/api/auth/two-factor/enable', {
        headers: { origin },
        data: { password },
      });
      expect(enrollment.ok()).toBeTruthy();
      const setupKey = new URL((await enrollment.json()).totpURI).searchParams.get('secret');
      expect(
        (
          await manager.request.post('/api/auth/two-factor/verify-totp', {
            headers: { origin },
            data: { code: await createOTP(base32.decode(setupKey!)).totp() },
          })
        ).ok(),
      ).toBeTruthy();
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
      await staff.goto('/');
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
      expect(refused.status()).toBe(403);
      await staff.reload();
      await expect(staff.getByRole('heading', { name: 'Set up your workspace' })).toBeVisible();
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
    await recovery.goto('/');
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
