import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { en } from '../app/language';
import { whole } from './whole';

test.use({ actionTimeout: 20_000 });

const origin = () => process.env.CRM_TEST_ORIGIN ?? 'http://127.0.0.1:3101';
const post = async (page: Page, path: string, data: object, workspace = '') => {
  const answer = await page.request.post(path, {
    headers: { origin: origin(), 'x-workspace': workspace },
    data,
  });
  expect(answer.ok(), await answer.text()).toBeTruthy();
  return answer.json();
};
async function person(page: Page, name: string) {
  const email = `shaky-${crypto.randomUUID()}@example.test`;
  await post(page, '/api/auth/sign-up/email', { email, password: 'shaky-line-only-password', name });
  return email;
}
async function business(page: Page, name = 'Bicycle shop') {
  const { id } = await post(page, '/api/workspace', {
    action: 'create',
    name,
    template: 'retail',
    locale: 'en',
    currency: 'GBP',
    timeZone: 'UTC',
  });
  return id as string;
}
async function shop(page: Page) {
  await person(page, 'Mona Owner');
  const workspace = await business(page);
  const [{ id: chat }] = (await whole(page.request, workspace)).conversations;
  const read = async () =>
    (await page.request.get(`/api/conversations/${chat}`, { headers: { 'x-workspace': workspace } })).json();
  return { workspace, chat: chat as string, read };
}
/** A colleague in a browser of their own, who has the chat. */
async function colleague(page: Page, workspace: string, chat: string) {
  const context = await page.context().browser()!.newContext({ baseURL: origin(), reducedMotion: 'reduce' });
  const other = await context.newPage();
  const email = await person(other, 'Rana One');
  const { url } = await post(page, '/api/workspace', { action: 'invite', email, role: 'agent' }, workspace);
  await post(other, '/api/workspace', { action: 'join', token: new URL(url).hash.split('.')[1] }, workspace);
  const { viewer } = await whole(other.request, workspace);
  await post(
    page,
    '/api/workspace',
    { action: 'assign', conversation: chat, member: viewer, note: 'Passing it on' },
    workspace,
  );
  const mention = async (text: string) => {
    const { latest } = await (
      await page.request.get(`/api/conversations/${chat}`, { headers: { 'x-workspace': workspace } })
    ).json();
    await post(
      page,
      '/api/workspace',
      {
        action: 'reply',
        conversation: chat,
        text,
        private: true,
        mentions: [viewer],
        lastMessage: latest,
        request: crypto.randomUUID(),
      },
      workspace,
    );
  };
  const notices = async () => (await whole(other.request, workspace)).notices.length as number;
  return { page: other, context, mention, notices };
}

const composer = (page: Page) => page.locator('.composer');
const reply = (page: Page) => composer(page).getByRole('textbox', { name: en.compose });
const note = (page: Page) => composer(page).getByRole('textbox', { name: en.note });
const mode = (page: Page) => composer(page).getByRole('checkbox', { name: en.note });
const button = (within: Page | Locator, name: string) => within.getByRole('button', { name, exact: true });
const toast = (page: Page) => page.locator('.toast.is-shown');
const unavailable = (route: Route) => route.fulfill({ status: 503, json: { error: 'unavailable' } });
const loads = (route: Route) => route.request().method() === 'GET';
const actionOf = (route: Route) => (loads(route) ? '' : route.request().postDataJSON().action);
const visibility = (page: Page, state: 'hidden' | 'visible') =>
  page.evaluate((now) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => now });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);

test('PH-H3 · a chat and a list that failed to load come by themselves', async ({ page }) => {
  const { chat } = await shop(page);
  let failing = true;
  const failFirst = (route: Route) => (failing && loads(route) ? unavailable(route) : route.fallback());
  await page.route((url) => url.pathname === `/api/conversations/${chat}`, failFirst);
  await page.route((url) => url.pathname === '/api/inbox', failFirst);
  const ready = page.waitForResponse('**/api/live?*');
  await page.goto(`/inbox/${chat}`);
  await expect(page.getByText(en.recordError)).toBeVisible();
  // A new line loads the whole screen once. After that nothing else would ask for a minute.
  await ready;
  await page.waitForResponse('**/api/workspace');
  await page.waitForTimeout(1000);
  failing = false;
  await expect(reply(page)).toBeVisible({ timeout: 12_000 });
  await expect(page.locator('.thread-row')).not.toHaveCount(0, { timeout: 12_000 });
});

test('PH-H3 · what was saved is not called a failure when only the look at the result fails', async ({
  page,
}) => {
  const { workspace, chat, read } = await shop(page);
  await post(page, '/api/workspace', { action: 'opportunity', conversation: chat, name: 'Bag' }, workspace);
  await page.goto(`/inbox/${chat}`);
  let written = false;
  let failed = 0;
  await page.route('**/api/workspace', async (route) => {
    if (loads(route)) {
      if (!written || failed) return route.fallback();
      failed++;
      return unavailable(route);
    }
    written = true;
    await route.fallback();
  });
  await reply(page).fill('We open at nine.');
  await button(composer(page), en.send).click();
  await expect(toast(page)).toContainText(en.saved);
  await expect(reply(page)).toHaveValue('');
  expect(failed).toBe(1);
  // The rest of the screen follows without anybody asking.
  await expect(page.locator('.message.outgoing')).toContainText('We open at nine.');
  expect(
    (await read()).messages.filter(({ text }: { text: string }) => text === 'We open at nine.'),
  ).toHaveLength(1);
});

test('PH-C11 · words typed while a message is on its way stay, and what was sent goes', async ({ page }) => {
  const { chat, read } = await shop(page);
  await page.goto(`/inbox/${chat}`);
  let answer: 'slow' | 'lost' = 'slow';
  let go = () => {};
  await page.route('**/api/workspace', async (route) => {
    if (actionOf(route) !== 'reply') return route.fallback();
    const response = await route.fetch();
    await new Promise<void>((done) => (go = done));
    if (answer === 'slow') await route.fulfill({ response });
    else await route.abort();
  });
  const texts = async () =>
    (await read()).messages.slice(-1).map(({ text, direction }: any) => `${direction}: ${text}`);

  for (const [box, save, kind] of [
    [reply(page), en.send, 'outgoing'],
    [note(page), en.saveNote, 'note'],
  ] as const) {
    if (kind === 'note') await mode(page).check();
    answer = 'slow';
    await box.fill('We open at nine.');
    await button(composer(page), save).click();
    await expect.poll(texts).toEqual([`${kind}: We open at nine.`]);
    await box.press('End');
    await box.pressSequentially(' And close at six.');
    go();
    await expect(toast(page)).toContainText(en.saved);
    await expect(box).toHaveValue('And close at six.');
    await expect(composer(page).getByText(en.changed)).toHaveCount(0);

    // The answer gets lost, and the words after it are typed before the thread shows the first ones.
    answer = 'lost';
    await box.fill('The red one is here.');
    await button(composer(page), save).click();
    await expect.poll(texts).toEqual([`${kind}: The red one is here.`]);
    await box.press('End');
    await box.pressSequentially(' So is the blue one.');
    go();
    await expect(page.locator(`.message.${kind}`).last()).toContainText('The red one is here.');
    await expect(box).toHaveValue('So is the blue one.');
    await box.fill('');
  }
});

test('PH-C3 · a file on its way holds back this reply and nothing else', async ({ page }) => {
  const { chat } = await shop(page);
  await page.goto(`/inbox/${chat}`);
  let go = () => {};
  await page.route('**/api/attachments', async (route) => {
    await new Promise<void>((done) => (go = done));
    await route.fallback();
  });
  await reply(page).fill('Here is the list.');
  await composer(page)
    .locator('.composer-foot input[type=file]')
    .setInputFiles({ name: 'prices.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic') });
  await expect(composer(page)).toContainText('prices.txt');
  await expect(button(composer(page), en.send)).toBeDisabled();
  // A long upload on a slow line used to lock every button of the app.
  await expect(button(page, en.closeConversation).first()).toBeEnabled();
  go();
  await expect(composer(page).locator('.attached')).toHaveCount(1);
  await expect(button(composer(page), en.send)).toBeEnabled();
});

test('PH-M1 · changing business neither falls back nor asks the new one for the old chat', async ({
  page,
}) => {
  const { workspace, chat } = await shop(page);
  const school = await business(page, 'Language school');
  const picker = page.locator('#rail-workspace');
  await page.goto(`/inbox/${chat}?workspace=${workspace}`);
  await expect(reply(page)).toBeVisible();
  const crossed: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes(chat) && request.headers()['x-workspace'] === school)
      crossed.push(request.url());
  });
  let failing = true;
  await page.route('**/api/workspace', (route) =>
    failing && loads(route) && route.request().headers()['x-workspace'] === school
      ? unavailable(route)
      : route.fallback(),
  );
  await picker.selectOption(school);
  await expect(page.getByRole('main').getByText(en.loadError)).toBeVisible();
  failing = false;
  await button(page.getByRole('main'), en.retry).click();
  await expect(picker).toHaveValue(school);
  await expect(page).toHaveURL(/\/today$/);
  expect(crossed).toEqual([]);

  // One slow moment of the service is no reason to open another business.
  failing = true;
  await page.goto('/today');
  await expect(page.getByText(en.loadError)).toBeVisible();
  failing = false;
  await button(page, en.retry).click();
  await expect(picker).toHaveValue(school);
});

test('PH-M7 · a chat that stays open reads each new notice, and a hidden page counts what it missed', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const { workspace, chat } = await shop(page);
  const rana = await colleague(page, workspace, chat);
  const other = rana.page;
  let lose = true;
  let lost = 0;
  await other.route('**/api/workspace', (route) => {
    if (actionOf(route) !== 'read-notices' || !lose) return route.fallback();
    lost++;
    return route.abort();
  });
  await other.goto(`/inbox/${chat}`);
  await expect(reply(other)).toBeVisible();
  await expect.poll(() => lost).toBeGreaterThan(0);
  expect(await rana.notices()).toBeGreaterThan(0);
  // Whatever the first load of the screen still asks is over.
  await other.waitForTimeout(3000);
  lose = false;
  await rana.mention('The red one is back.');
  await expect.poll(rana.notices, { timeout: 15_000 }).toBe(0);

  await visibility(other, 'hidden');
  await rana.context.setOffline(true);
  await rana.mention('Could you call them today?');
  await rana.context.setOffline(false);
  await expect(other).toHaveTitle(/^\(1\) /, { timeout: 15_000 });
  await visibility(other, 'visible');
  await expect(other).not.toHaveTitle(/^\(/);
  await rana.context.close();
});

test('PH-H8 · a broadcast that somebody else changed meanwhile is not overwritten, and one saved on a bad line is saved once', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const { workspace, chat } = await shop(page);
  await post(
    page,
    `/api/consent?conversation=${chat}`,
    {
      purpose: 'marketing',
      status: 'opt-in',
      source: 'Agreed in the chat',
      verifiedAt: new Date(Date.now() - 60_000).toISOString(),
    },
    workspace,
  );
  const list = async () =>
    (await page.request.get('/api/broadcasts?view=list', { headers: { 'x-workspace': workspace } })).json();
  await page.goto('/settings/broadcasts');
  await button(page, en.broadcastNew).click();
  const form = page.getByRole('region', { name: en.broadcastNew });
  await form.getByLabel(en.broadcastName).fill('Spring bikes');
  await form.getByLabel(en.broadcastReaders).selectOption('en');
  await form.getByRole('textbox', { name: en.englishWording }).fill('Our spring bikes are here.');
  let lose = false;
  let failing = true;
  const tests: string[] = [];
  await page.route('**/api/broadcasts', async (route) => {
    if (actionOf(route) !== 'test') return route.fallback();
    tests.push(route.request().postDataJSON().request);
    if (!lose) return route.fallback();
    lose = false;
    await route.fetch();
    await route.abort();
  });
  await page.route('**/api/workspace', (route) => {
    if (!failing || !loads(route)) return route.fallback();
    failing = false;
    return unavailable(route);
  });
  await button(form, en.saveDraft).click();
  await expect(toast(page)).toContainText(en.saved);
  await expect(form).toHaveCount(0);
  expect((await list()).rows).toHaveLength(1);

  const card = page.locator('.flow').filter({ hasText: 'Spring bikes' });
  await button(card, en.editDraft).click();
  const name = card.getByLabel(en.broadcastName);
  await name.fill('Mine');
  const [row] = (await list()).rows;
  const { channel, audience, en: words, ar, templates, dueLocal: due, perMinute, id, revision } = row;
  await post(
    page,
    '/api/broadcasts',
    {
      ...{ action: 'save', id, revision, name: 'Theirs', channel, audience, en: words, ar, templates },
      ...{ due, perMinute },
    },
    workspace,
  );
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByRole('heading', { name: 'Theirs' })).toBeVisible();
  await button(page.locator('.flow'), en.saveDraft).click();
  await expect(toast(page)).toContainText(en.broadcastChanged);
  await expect(page.getByLabel(en.broadcastName)).toHaveValue('Mine');
  expect((await list()).rows[0].name).toBe('Theirs');
  await button(page.locator('.flow'), en.cancel).click();

  // A test whose answer was lost goes to the same person once.
  const trial = page.locator('.flow details').filter({ hasText: en.testTitle });
  await trial.locator('summary').click();
  await trial.getByRole('searchbox').fill('a');
  await button(trial, en.testSearch).click();
  lose = true;
  const target = trial.locator('.lines button').first();
  await target.click();
  await expect(toast(page)).toContainText(en.noAnswer);
  await target.click();
  await expect(trial.getByRole('status')).toContainText(en.testSent);
  expect(tests).toHaveLength(2);
  expect(tests[1]).toBe(tests[0]);
});

test('PH-AI15 · a broadcast whose answer was lost is saved once by the same button, new or changed', async ({
  page,
}) => {
  const { workspace } = await shop(page);
  const list = async () =>
    (await page.request.get('/api/broadcasts?view=list', { headers: { 'x-workspace': workspace } })).json();
  let lose = false;
  await page.route('**/api/broadcasts', async (route) => {
    if (actionOf(route) !== 'save' || !lose) return route.fallback();
    lose = false;
    await route.fetch();
    await route.abort();
  });
  await page.goto('/settings/broadcasts');
  await button(page, en.broadcastNew).click();
  const form = page.getByRole('region', { name: en.broadcastNew });
  await form.getByLabel(en.broadcastName).fill('Spring bikes');
  await form.getByLabel(en.broadcastReaders).selectOption('en');
  await form.getByRole('textbox', { name: en.englishWording }).fill('Our spring bikes are here.');
  lose = true;
  await button(form, en.saveDraft).click();
  await expect(toast(page)).toContainText(en.noAnswer);
  await button(form, en.saveDraft).click();
  await expect(toast(page)).toContainText(en.saved);
  await expect(form).toHaveCount(0);
  expect((await list()).rows).toHaveLength(1);

  const card = page.locator('.flow').filter({ has: button(page, en.saveDraft) });
  await button(page.locator('.flow').filter({ hasText: 'Spring bikes' }), en.editDraft).click();
  await card.getByLabel(en.broadcastName).fill('Summer bikes');
  lose = true;
  await button(card, en.saveDraft).click();
  await expect(toast(page)).toContainText(en.noAnswer);
  await button(card, en.saveDraft).click();
  await expect(toast(page)).toContainText(en.saved);
  await expect(card).toHaveCount(0);
  expect((await list()).rows.map(({ name }: { name: string }) => name)).toEqual(['Summer bikes']);
});
