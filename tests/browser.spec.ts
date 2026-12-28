import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';

test('1.10 · staff can rehearse a sale, preserve a draft and use the Arabic layout', async ({
  page,
}, info) => {
  // One long walk through many pages, each of which a slow computer builds when it is first opened.
  test.setTimeout(120_000);
  await page.goto('/today');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Demo Staff');
  await page.getByLabel('Email').fill('browser-staff@example.test');
  await page.getByLabel('Password').fill('local-browser-test-password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Business name').fill('Synthetic Demo Store');
  await page.getByRole('radio', { name: 'Retail example' }).check();
  await page.getByLabel('Business time zone').selectOption('America/New_York');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { name: 'Get Synthetic Demo Store ready' })).toBeVisible();
  await page.getByRole('link', { name: 'Finish later' }).click();
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Needs a reply 1' }).click();
  await page.getByRole('link', { name: /Sam Example/ }).click();
  await expect(page).toHaveURL(/\/inbox\/[a-f0-9-]{36}\?queue=unanswered$/);
  const privateFiles = page
    .locator('details')
    .filter({ has: page.getByText('Private files', { exact: true }) });
  await privateFiles.locator('summary').click();
  await privateFiles.getByLabel('Choose a file').setInputFiles({
    name: 'Synthetic receipt.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jq8YAAAAASUVORK5CYII=',
      'base64',
    ),
  });
  await privateFiles.getByRole('button', { name: 'Add private file' }).click();
  await expect(privateFiles.getByText('Synthetic receipt.png')).toBeVisible();
  const downloading = page.waitForEvent('download');
  await privateFiles.getByRole('button', { name: 'Download' }).click();
  expect((await downloading).suggestedFilename()).toBe('Synthetic receipt.png');
  await privateFiles.locator('summary').click();
  await page.locator('summary').getByText('Add opportunity', { exact: true }).click();
  await page.getByLabel('Opportunity name').fill('Synthetic tote order');
  await page.getByRole('button', { name: 'Add opportunity' }).click();
  await page.locator('summary').getByText('Prepare an offer', { exact: true }).click();
  await page.getByRole('button', { name: 'Check offer' }).click();
  await page.getByRole('button', { name: 'Use checkout in reply' }).click();
  const reply = page.getByLabel('Write a reply');
  await reply.fill(`Hello Sam,\n${await reply.inputValue()}`);
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  await page.getByRole('link', { name: /^Inbox/ }).click();
  await expect(reply).toHaveValue(/^Hello Sam,/);
  await page.getByText('Staff reminder', { exact: true }).click();
  await page.getByLabel('When to follow up').selectOption('specific');
  await page.getByLabel('Local date and time').fill('2040-01-01T10:00');
  await page.getByLabel('What should happen next?').fill('Check the synthetic order');
  await page.getByRole('button', { name: 'Schedule follow-up' }).click();
  await expect(page.getByText('Check the synthetic order', { exact: true })).toBeVisible();
  // The reminder can show a moment before its form folds away, and a press in between would only fold it.
  await expect(page.getByLabel('When to follow up')).toHaveCount(0);
  await page.getByText('Staff reminder', { exact: true }).click();
  await page.getByLabel('When to follow up').selectOption('tomorrow');
  await page.getByLabel('What should happen next?').fill('Call back about delivery');
  await page.getByRole('button', { name: 'Schedule follow-up' }).click();
  await expect(page.getByText('Call back about delivery', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await page.getByRole('link', { name: 'Scheduled follow-ups 2' }).click();
  await expect(page.getByRole('link', { name: /Check the synthetic order/ })).toBeVisible();
  await page.getByRole('link', { name: /Call back about delivery/ }).click();
  await expect(reply).toHaveValue(/^Hello Sam,/);
  const reminder = page.locator('.task').filter({ hasText: 'Call back about delivery' });
  await reminder.locator('summary').getByText('Reschedule', { exact: true }).click();
  await reminder.getByLabel('New follow-up time').fill('2040-03-11T02:30');
  await reminder.getByLabel('Why does it change?').fill('Asked for another day');
  await reminder.locator('form').getByRole('button', { name: 'Save the change' }).click();
  const toast = page.locator('.toast').getByRole('status');
  await expect(toast).toHaveText('That local time is skipped or repeats. Choose a different time.');
  await reminder.getByLabel('New follow-up time').fill('2040-03-11T03:30');
  await reminder.locator('form').getByRole('button', { name: 'Save the change' }).click();
  await expect(toast).toHaveText('Saved');
  await reminder.locator('summary').getByText('Complete', { exact: true }).click();
  await reminder.getByRole('button', { name: 'Spoke with them', exact: true }).click();
  await expect(reminder.getByText(/Completed/)).toBeVisible();
  await page.getByRole('button', { name: 'Send to demo inbox' }).click();
  await expect(page.locator('.timeline').getByText(/^Hello Sam,/)).toBeVisible();
  await page.getByRole('button', { name: /Open checkout/ }).click();
  await page.getByRole('button', { name: 'Simulate verified payment' }).click();
  await expect(toast).toHaveText('Payment confirmed');
  await expect(page.getByRole('dialog', { name: 'Payment confirmed' })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).first().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText(/· Cancelled/)).toHaveCount(1);
  await page.locator('.toast').getByRole('button').click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByText('Synthetic tote order').first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('demo-desktop.png') });
  const widths = [360, 390, 768, 1280, 1440];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.locator('body').evaluate((body) => body.scrollWidth),
      `LTR overflow at ${width}px`,
    ).toBeLessThanOrEqual(width);
  }
  await page.getByRole('button', { name: 'Account and display' }).click();
  await page.getByRole('button', { name: 'العربية' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.locator('body').evaluate((body) => body.scrollWidth),
      `RTL overflow at ${width}px`,
    ).toBeLessThanOrEqual(width);
  }
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: info.outputPath('demo-mobile-ar.png') });
});

test('B.106 · the demo accounts open both sample businesses, each with the rights of its role', async ({
  playwright,
  baseURL,
}) => {
  test.skip(
    !!process.env.CRM_TEST_DATABASE_URL,
    'the script refuses anything but the embedded demo database',
  );
  const run = promisify(execFile);
  await run(process.execPath, ['scripts/demo.mjs', baseURL!]);
  await expect(run(process.execPath, ['scripts/demo.mjs', 'https://crm.example.test'])).rejects.toThrow(
    'on this computer only',
  );
  for (const [role, sees] of [
    ['owner', true],
    ['agent', false],
  ] as const) {
    const client = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL! } });
    const entered = await client.post('/api/auth/sign-in/email', {
      data: { email: `${role}@demo.test`, password: 'demo-accounts-only' },
    });
    expect(entered.status(), await entered.text()).toBe(200);
    const home = await (await client.get('/api/workspace')).json();
    expect(home.workspaces.map(({ name }: { name: string }) => name).sort()).toEqual([
      'Demo College',
      'Demo Shop',
    ]);
    expect(
      (await client.get('/api/activity', { headers: { 'x-workspace': home.workspaces[0].id } })).ok(),
    ).toBe(sees);
    await client.dispose();
  }
});
