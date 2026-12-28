import { expect, test } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

for (const [locale, theme, t] of [
  ['en', 'dark', en],
  ['ar', 'light', ar],
] as const)
  test(`PH-B05c and PH-S5 · a lost deal shows each of its items and the overview names both waits in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const origin = new URL(info.project.use.baseURL!).origin;
    let workspace = '';
    const post = async (path: string, data: object) => {
      const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const get = async (path: string) => {
      const answer = await page.request.get(path, { headers: { 'x-workspace': workspace } });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const act = (action: object) => post('/api/workspace', action);
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));

    await post('/api/auth/sign-up/email', {
      email: `report-rules-${crypto.randomUUID()}@example.test`,
      name: 'Olive Owner',
      password: 'report-rules-only-password',
    });
    workspace = (
      await act({
        action: 'create',
        name: 'Bicycle shop',
        locale,
        currency: 'GBP',
        timeZone: 'UTC',
        template: 'retail',
      })
    ).id;
    await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    for (const sku of ['CITY', 'TOUR'])
      await act({ action: 'product', sku, name: `${sku} bike`, amount: 3000 });
    const { products } = await get('/api/workspace');
    const item = (sku: string) => products.find((one: { sku: string }) => one.sku === sku).id as string;
    const conversation = (await get('/api/inbox')).rows[0].conversation;
    const lose = async (name: string, ...skus: string[]) => {
      const { id } = await act({ action: 'opportunity', conversation, name });
      const { url } = await act({
        action: 'quote',
        opportunity: id,
        items: skus.map((sku) => ({ product: item(sku), quantity: 1 })),
      });
      await act({
        action: 'reply',
        conversation,
        text: `Here is the offer ${url}`,
        lastMessage: (await get(`/api/conversations/${conversation}`)).messages.at(-1).id,
        request: crypto.randomUUID(),
      });
      await act({ action: 'stage', opportunity: id, stage: 'Lost', reason: 'price' });
    };

    await lose('One bike', 'CITY');
    await page.goto('/overview/losses');
    const table = page.getByRole('table');
    await expect(table.getByRole('row')).toHaveCount(2);
    // With one item in each deal there is nothing to explain.
    await expect(page.getByText(t.repSeveralItems)).toHaveCount(0);
    await lose('Two bikes', 'TOUR', 'CITY');
    await page.reload();
    await expect(table.getByRole('row').filter({ hasText: 'CITY bike' })).toContainText('2');
    await expect(table.getByRole('row').filter({ hasText: 'TOUR bike' })).toContainText('1');
    await expect(page.getByText(t.repSeveralItems)).toBeVisible();
    await expect(page.locator('.figures').first()).toContainText('2');
    await screen('losses-several-items');
    await page.getByRole('button', { name: t.repByPerson, exact: true }).click();
    await expect(page.getByText(t.repSeveralItems)).toHaveCount(0);
    await page.getByRole('button', { name: t.repByItem, exact: true }).click();
    await table.getByRole('row').filter({ hasText: 'TOUR bike' }).getByRole('link').first().click();
    await expect(page.getByText(fill(t.recTotal, { count: '1' }))).toBeVisible();
    await expect(page.locator('dl.facts')).toContainText('TOUR bike');
    await expect(page.getByText(/TOUR bike · CITY bike/)).toBeVisible();
    await screen('lost-list-several-items');

    await page.goto('/overview');
    await expect(page.getByText(t.repWaitHelp)).toBeVisible();
    await expect(page.getByText(t.repWholeWait, { exact: true })).toBeVisible();
    await expect(page.getByText(t.repWholeWaitHelp)).toBeVisible();
    await screen('overview-waits');
    await page.goto('/overview/team');
    await expect(
      page.getByRole('columnheader', { name: fill(t.repSortBy, { column: t.repConversion }) }),
    ).toBeVisible();
    expect(problems).toEqual([]);
  });
