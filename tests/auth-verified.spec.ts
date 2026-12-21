import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const mailbox = process.env.CRM_TEST_AUTH_MAIL_DIR!;
const email = 'verified-owner@example.test';

async function findMail(purpose: string) {
  for (const file of await readdir(mailbox)) {
    const mail = JSON.parse(await readFile(join(mailbox, file), 'utf8'));
    if (mail.to === email && mail.purpose === purpose) return new URL(mail.url);
  }
}

test('S1.01 and S1.04 · verifying an email unlocks signup and recovery ends existing sessions', async ({
  page,
  browser,
}) => {
  const origin = 'http://127.0.0.1:3102';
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
  const created = await page.request.post('/api/workspace', {
    headers: { origin },
    data: { action: 'create', name: 'Verified business', template: 'blank', currency: 'GBP', locale: 'en' },
  });
  expect(created.ok()).toBeTruthy();
  const second = await browser.newContext({ baseURL: origin });
  try {
    const otherSession = await second.request.post('/api/auth/sign-in/email', {
      headers: { origin },
      data: { email, password },
    });
    expect(otherSession.ok()).toBeTruthy();
    expect((await second.request.get('/api/workspace')).ok()).toBeTruthy();
    await page.reload();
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
    expect((await signIn(newPassword)).ok()).toBeTruthy();
    expect((await recovery.request.get('/api/workspace')).ok()).toBeTruthy();
  } finally {
    await second.close();
  }
});
