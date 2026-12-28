import { expect, test } from '@playwright/test';
import { ar, en } from '../app/language';
import { whole } from './whole';

const origin = () => process.env.CRM_TEST_ORIGIN ?? 'http://127.0.0.1:3101';

for (const [locale, t] of [
  ['en', en],
  ['ar', ar],
] as const)
  test(`single keys work the inbox, never while somebody types, and can be switched off, in ${locale}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const signedUp = await page.request.post('/api/auth/sign-up/email', {
      headers: { origin: origin() },
      data: {
        email: `keys-${crypto.randomUUID()}@example.test`,
        password: 'keys-only-password',
        name: 'Mona Owner',
      },
    });
    expect(signedUp.ok()).toBeTruthy();
    const created = await page.request.post('/api/workspace', {
      headers: { origin: origin() },
      data: {
        action: 'create',
        name: 'Bicycle shop',
        template: 'retail',
        locale,
        currency: 'GBP',
        timeZone: 'UTC',
      },
    });
    expect(created.ok(), await created.text()).toBeTruthy();
    const { id: workspace } = await created.json();
    const { conversations } = await whole(page.request, workspace);
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin() }]);
    await page.setViewportSize({ width: 1440, height: 900 });

    // From the list to the first customer, and into the reply.
    await page.goto('/inbox');
    await expect(page.locator('.thread-row').first()).toBeVisible();
    await expect(async () => {
      await page.keyboard.press('j');
      await expect(page).toHaveURL(new RegExp(`/inbox/${conversations[0].id}`), { timeout: 1000 });
    }).toPass();
    const box = page.locator('.composer textarea');
    await expect(box).toBeVisible();
    // The place of the key counts, so the letter of an Arabic keyboard does the same.
    await page.evaluate(() =>
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ق', code: 'KeyR', bubbles: true, cancelable: true }),
      ),
    );
    await expect(box).toBeFocused();

    // While somebody types, the same keys are letters.
    await box.pressSequentially('rnjkft?');
    await expect(box).toHaveValue('rnjkft?');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await box.fill('');

    // An empty reply takes the slash as the way to the saved replies, and Escape leads back.
    const saved = page.locator('.composer [data-part="saved"] > details');
    await box.press('/');
    await expect(saved).toHaveAttribute('open', '');
    await expect(box).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(saved).not.toHaveAttribute('open', '');
    await expect(box).toBeFocused();

    // The help names every key, and the same place turns them off.
    await page.getByRole('button', { name: t.keysTitle }).click();
    const help = page.getByRole('dialog', { name: t.keysTitle });
    await expect(help.getByText(t.keysHelp)).toBeVisible();
    await help.getByLabel(t.keysOn).uncheck();
    await expect(help.getByText(t.keysOff)).toBeVisible();
    await help.getByRole('button', { name: t.close, exact: true }).click();
    await expect(help).toHaveCount(0);
    await page.keyboard.press('r');
    await expect(box).not.toBeFocused();
  });
