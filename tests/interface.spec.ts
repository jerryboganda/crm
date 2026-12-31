import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { whole } from './whole';

test.use({ actionTimeout: 20_000 });

const origin = () => process.env.CRM_TEST_ORIGIN ?? 'http://127.0.0.1:3101';
const password = 'interface-only-password';

async function signUp(client: APIRequestContext, name: string) {
  const email = `${name.toLowerCase().replaceAll(' ', '-')}-${crypto.randomUUID()}@example.test`;
  const response = await client.post('/api/auth/sign-up/email', {
    headers: { origin: origin() },
    data: { email, password, name },
  });
  expect(response.ok()).toBeTruthy();
  return email;
}

async function send(client: APIRequestContext, data: object, workspace = '') {
  const response = await client.post('/api/workspace', {
    headers: { origin: origin(), 'x-workspace': workspace },
    data,
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}

async function shop(client: APIRequestContext) {
  const { id } = await send(client, {
    action: 'create',
    name: 'Interface shop',
    template: 'retail',
    locale: 'en',
    currency: 'GBP',
    timeZone: 'UTC',
  });
  const { conversations, products } = await whole(client, id);
  const record = await (
    await client.get(`/api/conversations/${conversations[0].id}`, { headers: { 'x-workspace': id } })
  ).json();
  return {
    workspace: id as string,
    conversation: conversations[0].id as string,
    contact: record.contact.id as string,
    product: products[0].id as string,
  };
}

const deal = (page: Page, name: string) => page.getByRole('article', { name });

test('0.07 · two enquiries from one customer keep separate deadlines, stages and history', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signUp(page.request, 'Two Deals');
  const { conversation, workspace } = await shop(page.request);
  await page.goto(`/inbox/${conversation}`);
  for (const [index, name] of ['Tote order', 'Gift set'].entries()) {
    await page.locator('summary').getByText('Add opportunity', { exact: true }).click();
    await page.getByLabel('Opportunity name').fill(name);
    await page.getByRole('button', { name: 'Add opportunity' }).click();
    await deal(page, name).locator('summary').getByText('Staff reminder', { exact: true }).click();
    await deal(page, name).getByLabel('When to follow up').selectOption('specific');
    await deal(page, name)
      .getByLabel('Local date and time')
      .fill(`2040-0${index + 1}-01T10:00`);
    await deal(page, name).getByLabel('What should happen next?').fill(`Call about ${name}`);
    await deal(page, name).getByRole('button', { name: 'Schedule follow-up' }).click();
    await expect(deal(page, name).getByText(`Call about ${name}`)).toBeVisible();
  }
  const saved = async () => {
    const { opportunities, tasks } = await whole(page.request, workspace);
    const of = (name: string) => {
      const row = opportunities.find((item: { name: string }) => item.name === name);
      const task = tasks.find((item: { opportunity_id: string }) => item.opportunity_id === row.id);
      return { stage: row.stage, due: new Date(task.due_at).toISOString(), status: task.status };
    };
    return { tote: of('Tote order'), gift: of('Gift set') };
  };
  const gift = { stage: 'New', due: '2040-02-01T10:00:00.000Z', status: 'scheduled' };
  expect(await saved()).toEqual({
    tote: { stage: 'New', due: '2040-01-01T10:00:00.000Z', status: 'scheduled' },
    gift,
  });

  const tote = deal(page, 'Tote order');
  await tote.locator('summary').getByText('Reschedule', { exact: true }).click();
  await tote.getByLabel('New follow-up time').fill('2040-05-05T09:30');
  await tote.getByLabel('Why does it change?').fill('Asked for another day');
  await tote.getByRole('button', { name: 'Save the change' }).click();
  await expect(tote.getByText(/May 5, 2040/).first()).toBeVisible();
  await tote.getByRole('button', { name: 'Mark interested' }).click();
  await expect(tote.getByText('Interested', { exact: true })).toBeVisible();
  expect(await saved()).toEqual({
    tote: { stage: 'Interested', due: '2040-05-05T09:30:00.000Z', status: 'scheduled' },
    gift,
  });

  await tote.locator('summary').getByText('Close as lost', { exact: true }).click();
  expect((await saved()).tote.stage).toBe('Interested');
  await tote.getByRole('button', { name: 'Price', exact: true }).click();
  await expect(tote.getByText('Lost', { exact: true })).toBeVisible();
  expect(await saved()).toEqual({
    tote: { stage: 'Lost', due: '2040-05-05T09:30:00.000Z', status: 'cancelled' },
    gift,
  });
});

test('1.10 · a task opens its chat, and coming back keeps the draft, the position and the customer', async ({
  page,
}) => {
  await signUp(page.request, 'Returning Staff');
  const { conversation, workspace } = await shop(page.request);
  const { id } = await send(
    page.request,
    { action: 'opportunity', conversation, name: 'Tote order' },
    workspace,
  );
  await send(
    page.request,
    { action: 'followup', opportunity: id, due: 'tomorrow', note: 'Send the size guide' },
    workspace,
  );
  let last = (await whole(page.request, workspace)).messages.at(-1).id;
  for (let index = 1; index <= 25; index++)
    last = (
      await send(
        page.request,
        {
          action: 'reply',
          conversation,
          text: `Earlier message ${index}`,
          lastMessage: last,
          request: crypto.randomUUID(),
        },
        workspace,
      )
    ).id;

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/today');
  await page.getByRole('link', { name: 'Scheduled follow-ups 1' }).click();
  await page.getByRole('link', { name: /Send the size guide/ }).click();
  await expect(page).toHaveURL(new RegExp(`/inbox/${conversation}\\?.*deal=${id}`));
  await expect(deal(page, 'Tote order')).toBeVisible();
  await page.getByLabel('Write a reply').fill('Half a thought');

  const timeline = page.getByRole('list', { name: 'Messages' });
  await timeline.evaluate((element) => (element.scrollTop = 200));
  await expect.poll(() => timeline.evaluate((element) => element.scrollTop)).toBe(200);
  await page.getByRole('link', { name: 'Customers', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Customers', exact: true })).toBeVisible();
  await page.getByRole('link', { name: /Sam Example/ }).click();
  await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  await page.getByRole('link', { name: /^Inbox/ }).click();
  await expect(page).toHaveURL(new RegExp(`/inbox/${conversation}`));
  await expect(page.getByLabel('Write a reply')).toHaveValue('Half a thought');
  expect(await timeline.evaluate((element) => element.scrollTop)).toBe(200);

  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  await page.reload();
  await page.goto(`/inbox/${conversation}`);
  await expect(page.getByLabel('Write a reply')).toHaveValue('Half a thought');
});

test('0.06 and 1.06 · direct links open for permitted staff on desktop and phone and nobody else', async ({
  browser,
  page,
}) => {
  test.setTimeout(60_000);
  await signUp(page.request, 'Link Owner');
  const { conversation, contact, workspace, product } = await shop(page.request);
  const { id } = await send(
    page.request,
    { action: 'opportunity', conversation, name: 'Private order' },
    workspace,
  );
  const { ref } = await send(page.request, { action: 'quote', opportunity: id, product }, workspace);

  const defined = await page.request.post('/api/custom-fields', {
    headers: { origin: origin(), 'x-workspace': workspace },
    data: {
      ...{ action: 'create', en: 'Favourite colour', ar: 'اللون المفضل', type: 'text' },
      ...{ required: false, options: [] },
    },
  });
  const [{ id: colour }] = (await defined.json()).rows;
  const label = await page.request.post('/api/labels', {
    headers: { origin: origin(), 'x-workspace': workspace },
    data: { action: 'create', name: 'Returning', colour: '#1f6f8b' },
  });
  expect(label.ok()).toBeTruthy();

  await page.goto(`/customers/${contact}`);
  await page.getByRole('button', { name: 'Edit details' }).click();
  await page.getByLabel('Favourite colour').fill('Green');
  await page.getByLabel('Country').selectOption('EG');
  await page.getByLabel('Preferred language').selectOption('ar');
  await page.getByLabel('Interests').fill('Totes, Gifts');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByRole('button', { name: 'Save details' })).toHaveCount(0);
  const tapped = page.waitForResponse(
    (answer) => answer.request().method() === 'POST' && answer.url().endsWith(`/api/contacts/${contact}`),
  );
  await page.getByRole('button', { name: 'Returning', pressed: false }).click();
  expect((await tapped).ok()).toBeTruthy();
  await page.goto(`/inbox/${conversation}`);
  const details = page.getByRole('region', { name: 'Customer details' });
  for (const fact of ['Green', 'Egypt', 'Arabic', 'Totes', 'Gifts', '+12025550101'])
    await expect(details.getByText(fact, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Returning', pressed: true })).toBeVisible();

  // Someone else saves first, so this person sees the new values before theirs go in.
  await details.getByRole('button', { name: 'Edit details' }).click();
  await details.getByLabel('Favourite colour').fill('Blue');
  const { contact: current } = await (
    await page.request.get(`/api/contacts/${contact}`, { headers: { 'x-workspace': workspace } })
  ).json();
  const rival = await page.request.post(`/api/contacts/${contact}`, {
    headers: { origin: origin(), 'x-workspace': workspace },
    data: {
      action: 'profile',
      revision: current.updated_at,
      name: current.name,
      fields: { [colour]: 'Red' },
      country: 'EG',
      language: 'ar',
      interests: [],
    },
  });
  expect(rival.ok()).toBeTruthy();
  await details.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByText('Someone else updated these details.', { exact: false })).toBeVisible();
  await expect(details.getByText('Red', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(details.getByLabel('Favourite colour')).toHaveValue('Blue');
  await details.getByRole('button', { name: 'Save details' }).click();
  await expect(details.getByText('Blue', { exact: true })).toBeVisible();

  await page.goto(`/?checkout=${ref}`);
  await expect(page.getByRole('dialog', { name: 'Sandbox checkout' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    await phone.addCookies(await page.context().cookies());
    const small = await phone.newPage();
    await small.goto(`/inbox/${conversation}`);
    await small.getByRole('button', { name: 'Customer and offers' }).click();
    const sheet = small.getByRole('dialog', { name: 'Customer and offers' });
    await expect(sheet.getByText('Blue', { exact: true })).toBeVisible();
    await sheet.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(sheet).toBeHidden();
  } finally {
    await phone.close();
  }

  const visitor = await browser.newContext();
  try {
    const email = await signUp(visitor.request, 'Restricted Agent');
    const { url } = await send(page.request, { action: 'invite', email, role: 'agent' }, workspace);
    await send(visitor.request, { action: 'join', token: new URL(url).hash.split('.')[1] }, workspace);
    const other = await visitor.newPage();
    await other.goto(`/inbox/${conversation}`);
    await expect(other.getByText('This record is unavailable')).toBeVisible();
    await expect(other.getByText('Sam Example')).toHaveCount(0);
    await other.goto(`/customers/${contact}`);
    await expect(other.getByRole('heading', { name: 'This record is unavailable' })).toBeVisible();
    await other.goto(`/today?checkout=${ref}`);
    await expect(other.getByText('This record is unavailable')).toBeVisible();
    await expect(other.getByRole('dialog')).toHaveCount(0);
    await other.goto('/settings/team');
    await expect(other.getByText('You don’t have permission', { exact: false })).toBeVisible();
    await other.goto('/customers');
    await other.getByLabel('Search by name').fill('Sam');
    await expect(other.getByText('No customer you can open matches', { exact: false })).toBeVisible();
    const headers = { origin: origin(), 'x-workspace': workspace };
    expect((await visitor.request.get('/api/exports', { headers })).status()).toBe(403);
    expect(
      (await visitor.request.get(`/api/attachments?conversation=${conversation}`, { headers })).status(),
    ).toBe(404);
  } finally {
    await visitor.close();
  }
});

test('0.06 · failures say what to do, and 200% zoom stays usable', async ({ page }) => {
  test.setTimeout(60_000);
  await signUp(page.request, 'Sturdy Staff');
  const { conversation, contact } = await shop(page.request);
  for (const [address, request] of [
    ['/inbox', '**/api/inbox?*'],
    ['/customers', '**/api/contacts?*'],
    [`/inbox/${conversation}`, '**/api/conversations/*'],
    [`/customers/${contact}`, `**/api/contacts/${contact}`],
  ]) {
    // It fails until the button is pressed, so nothing the screen asks by itself can put it right first.
    await page.route(request, async (route) =>
      (await page.evaluate(() => 'pressed' in document.documentElement.dataset).catch(() => false))
        ? route.fallback()
        : route.fulfill({ status: 500, json: { error: 'unavailable' } }),
    );
    await page.goto(address);
    const retry = page.locator('#main').getByRole('button', { name: 'Try again' });
    await expect(retry.first(), address).toBeVisible();
    await page.evaluate(() =>
      document.addEventListener(
        'click',
        ({ target }) => {
          if ((target as Element).closest('#main button')) document.documentElement.dataset.pressed = '';
        },
        true,
      ),
    );
    await retry.first().click();
    await expect(page.locator('#main').getByText('Sam Example').first(), address).toBeVisible();
    await expect(retry, address).toHaveCount(0);
    await page.unroute(request);
  }

  // 1280 by 800 at 200% zoom leaves 640 by 400 CSS pixels.
  await page.setViewportSize({ width: 640, height: 400 });
  for (const address of [
    '/today',
    `/inbox/${conversation}`,
    `/customers/${contact}`,
    '/overview',
    '/settings/hours',
  ]) {
    await page.goto(address);
    await expect(page.locator('#main').getByRole('heading').first()).toBeVisible();
    expect(await page.evaluate(() => document.body.scrollWidth), address).toBeLessThanOrEqual(640);
  }
  await page.goto(`/inbox/${conversation}`);
  await page.getByLabel('Write a reply').fill('Typed at double size');
  await page.getByRole('button', { name: 'Send to demo inbox' }).click();
  const sent = page.locator('.timeline').getByText('Typed at double size');
  await sent.scrollIntoViewIfNeeded();
  await expect(sent).toBeInViewport();
});

test('0.06 · a phone in light Arabic drags the customer sheet open and shut', async ({ browser, page }) => {
  await signUp(page.request, 'Sturdy Phone');
  const { conversation } = await shop(page.request);
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: 'light',
    storageState: await page.context().storageState(),
  });
  try {
    const small = await phone.newPage();
    await small.goto('/settings');
    await small
      .locator('#main')
      .getByRole('group', { name: 'Language', exact: true })
      .getByRole('button', { name: 'العربية' })
      .click();
    await small.goto(`/inbox/${conversation}`);
    await expect(small.locator('html')).toHaveAttribute('dir', 'rtl');
    const opener = small.getByRole('button', { name: ar.customerAndOffers });
    const sheet = small.getByRole('dialog', { name: ar.customerAndOffers });
    const drag = async (from: { x: number; y: number }, by: number) => {
      await small.mouse.move(from.x, from.y);
      await small.mouse.down();
      await small.mouse.move(from.x, from.y + by / 2, { steps: 6 });
      await small.mouse.move(from.x, from.y + by, { steps: 6 });
      await small.mouse.up();
    };
    const middle = async (target: typeof opener) => {
      await target.click({ trial: true });
      const box = (await target.boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    await drag(await middle(opener), -90);
    await expect(sheet.getByRole('heading', { name: ar.offers })).toBeInViewport();
    await drag(await middle(sheet.locator('.sheet-grip')), 160);
    await expect(sheet).toBeHidden();
    await expect(opener).toBeFocused();
    await small.keyboard.press('Enter');
    await expect(sheet.getByRole('heading', { name: ar.offers })).toBeInViewport();
    await small.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(opener).toBeFocused();
    const { violations } = await new AxeBuilder({ page: small })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.map(({ id, nodes }) => `${id} ${nodes[0].failureSummary}`)).toEqual([]);
  } finally {
    await phone.close();
  }
});

test('B.055 · a lost or slow connection keeps the draft, says so, and sends one reply', async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  await signUp(page.request, 'Train Staff');
  const { conversation } = await shop(page.request);
  await page.goto(`/inbox/${conversation}`);
  const box = page.getByLabel('Write a reply');
  const send = page.getByRole('button', { name: 'Send to demo inbox' });
  const sent = page.locator('.timeline').getByText('Written in a tunnel');
  await box.fill('Written in a tunnel');
  await page.context().setOffline(true);
  await send.click();
  await expect(page.getByText(en.offline)).toBeVisible();
  await expect(box).toHaveValue('Written in a tunnel');
  await expect(sent).toHaveCount(0);

  await page.context().setOffline(false);
  await page.reload();
  await expect(box).toHaveValue('Written in a tunnel');

  const line = await page.context().newCDPSession(page);
  const speed = (latency: number, throughput: number) =>
    line.send('Network.emulateNetworkConditions', {
      offline: false,
      latency,
      downloadThroughput: throughput,
      uploadThroughput: throughput,
    });
  await line.send('Network.enable');
  await speed(1500, 50_000);
  await send.click();
  // While the reply is on its way a second press has nothing to press.
  await expect(send).toBeDisabled();
  await expect(sent).toHaveCount(1, { timeout: 20_000 });
  await expect(box).toHaveValue('');
  // The code of a page is only this large in development.
  await speed(1500, -1);
  await page.getByRole('link', { name: 'Customers', exact: true }).first().click();
  const leaving = page.locator('.leaving').getByText(en.loading);
  await expect(leaving).toBeVisible();
  await page.screenshot({ path: info.outputPath('leaving-1280-en.png') });
  await expect(page).toHaveURL(/\/customers/, { timeout: 20_000 });
  await expect(leaving).toHaveCount(0);
  await expect(page.locator('#main').getByText('Sam Example').first()).toBeVisible({ timeout: 20_000 });
  await speed(0, -1);
  await page.goto(`/inbox/${conversation}`);
  await expect(sent).toHaveCount(1, { timeout: 20_000 });
});
