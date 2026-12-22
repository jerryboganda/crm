import { expect, test, type Page } from '@playwright/test';
import { ar, en } from '../app/language';

test.use({ actionTimeout: 5000 });

async function fits(page: Page, screen: string) {
  for (const width of [360, 390, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const widest = await page.locator('body').evaluate((body) => body.scrollWidth);
    expect(widest, `${screen} overflows at ${width}px`).toBeLessThanOrEqual(width);
  }
}

for (const [locale, t] of [
  ['en', en],
  ['ar', ar],
] as const)
  test(`1.07, 1.09 and 3.02 · every queue, team and connection control works in ${locale}`, async ({
    page,
  }, info) => {
    test.setTimeout(60_000);
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
    const summary = (name: string) => page.locator('summary').getByText(name, { exact: true });

    await page.goto('/');
    await button(en.signUp).click();
    await page.getByLabel(en.name, { exact: true }).fill('Walk Owner');
    await page.getByLabel(en.email).fill(`walk-${locale}@example.test`);
    await page.getByLabel(en.password).fill('walkthrough-only-password');
    await button(en.signUp).click();
    await page.getByLabel('Business name').fill('Walkthrough store');
    await page.getByLabel('Starting point').selectOption('retail');
    await button('Create workspace').click();
    await expect(page.getByRole('heading', { name: en.today, exact: true })).toBeVisible();
    if (locale === 'ar') await button('العربية').click();
    await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');

    await summary(t.connections).click();
    await expect(page.getByText(t.noConnections)).toBeVisible();
    await button(t.newCommerceKey).click();
    const key = page.getByLabel(t.copyKeyNow);
    await expect(key).toHaveValue(/^[a-f0-9]{64}$/);
    const first = await key.inputValue();
    await expect(page.getByLabel(t.webhookAddress)).toHaveValue(/\/api\/webhooks\/merchant\/[a-f0-9-]{36}$/);
    await button(t.newCommerceKey).click();
    await expect(key).not.toHaveValue(first);
    await expect(page.getByText(new RegExp(`^${t.oldKeyUntil}`))).toBeVisible();
    await page.getByLabel(t.stopOldKey).check();
    await button(t.newCommerceKey).click();
    await expect(page.getByText(new RegExp(`^${t.oldKeyUntil}`))).toHaveCount(0);
    await expect(page.getByLabel(t.stopOldKey)).not.toBeChecked();
    await fits(page, 'connections');
    await page.screenshot({ path: info.outputPath(`connections-${locale}.png`), fullPage: true });
    await button(t.disconnect).click();
    await expect(page.getByText(t.noConnections)).toBeVisible();
    await page.route('**/api/integrations', (route) => route.abort());
    await button(t.newCommerceKey).click();
    await expect(page.getByText(t.connectionsError)).toBeVisible();
    await page.unroute('**/api/integrations');
    await button(t.retry).click();
    await expect(page.getByText(t.connectionsError)).toHaveCount(0);

    await summary(t.teams).click();
    await summary(t.addTeam).click();
    await page.getByLabel(t.teamName).fill('Front desk');
    await page.getByLabel('Walk Owner').check();
    await button(t.saveTeam).click();
    await expect(summary('Front desk')).toBeVisible();

    await page.locator('.metric').first().click();
    await expect(page.getByLabel(t.search)).toBeVisible();
    await page.getByLabel(t.search).fill('nobody by this name');
    await expect(page.getByText(t.noMatches)).toBeVisible();
    await button(t.clearFilters).click();
    await expect(page.locator('.thread-link').first()).toBeVisible();

    await page.locator('summary').filter({ hasText: t.filters }).click();
    await page.getByLabel(t.pendingOnly).check();
    await page.getByLabel(t.stage).selectOption('New');
    await page.getByLabel(t.viewName).fill('New and waiting');
    await page.getByLabel(t.shareView).check();
    await button(t.saveView).click();
    await expect(page.getByText(t.viewSaved)).toBeVisible();
    await page.getByRole('combobox', { name: t.savedView }).selectOption('');
    await expect(page.getByLabel(t.pendingOnly)).not.toBeChecked();
    await page.getByRole('combobox', { name: t.savedView }).selectOption({ label: 'New and waiting' });
    await expect(page.getByLabel(t.pendingOnly)).toBeChecked();
    await fits(page, 'inbox filters');
    await page.screenshot({ path: info.outputPath(`inbox-${locale}.png`), fullPage: true });
    await button(t.removeView).click();
    await expect(page.getByText(t.viewRemoved)).toBeVisible();

    await page.getByLabel(t.search).focus();
    await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
    expect(ring).not.toBe('none');
    const small = await page
      .locator('button:visible, summary:visible, select:visible')
      .evaluateAll((items) =>
        items
          .filter((item) => item.getBoundingClientRect().height < 44)
          .map((item) => `${item.tagName} ${item.textContent}`.slice(0, 60)),
      );
    expect(small).toEqual([]);
    expect(problems.filter((text) => !text.includes('ERR_FAILED') && !text.includes('401'))).toEqual([]);
  });
