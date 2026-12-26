import { readdirSync } from 'node:fs';
import { sep } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { fill } from '../app/fill';
import { asOwner } from './people';
import { checkScreen, sideways } from './screens';
import { whole } from './whole';

const languages = [
  ['en', en, 'light'],
  ['ar', ar, 'dark'],
] as const;
const phone = { width: 360, height: 740 };

/** A bicycle shop whose owner, on a phone, has one sample customer. */
async function shop(browser: Browser, locale: 'en' | 'ar', colorScheme: 'light' | 'dark' = 'light') {
  const origin = process.env.CRM_TEST_ORIGIN!;
  const context = await browser.newContext({
    baseURL: origin,
    reducedMotion: 'reduce',
    colorScheme,
    viewport: phone,
    hasTouch: true,
  });
  await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  let id = '';
  const post = async (path: string, data: object) => {
    const answer = await page.request.post(path, { headers: { origin, 'x-workspace': id }, data });
    expect(answer.ok(), `${path} ${await answer.text()}`).toBeTruthy();
    return answer.json();
  };
  const act = (data: object) => post('/api/workspace', data);
  const email = `phone-${crypto.randomUUID()}@example.test`;
  await post('/api/auth/sign-up/email', { email, name: 'Olive Owner', password: 'phone-screens-password' });
  id = (
    await act({
      ...{ action: 'create', name: 'Bicycle shop', template: 'retail', locale },
      ...{ currency: 'GBP', timeZone: 'UTC' },
    })
  ).id;
  const { conversations, products } = await whole(page.request, id);
  const chat = conversations[0].id as string;
  const read = async () => {
    const answer = await page.request.get(`/api/conversations/${chat}`, { headers: { 'x-workspace': id } });
    return answer.json();
  };
  const say = async (text: string, more: object = {}) =>
    act({
      ...{ action: 'reply', conversation: chat, text, private: false },
      ...{ lastMessage: (await read()).latest, request: crypto.randomUUID(), ...more },
    });
  /** Prepares an offer and sends its link. */
  const offer = async (name: string) => {
    const deal = await act({ action: 'opportunity', conversation: chat, name });
    const quote = await act({ action: 'quote', opportunity: deal.id, product: products[0].id });
    await say(quote.url);
    return { deal: deal.id as string, ref: quote.ref as string, url: quote.url as string };
  };
  const contact = (await read()).contact as { id: string; name: string };
  return { page, id, chat, contact, act, post, read, say, offer, close: () => context.close() };
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** Every address of the app, as the folders have it. */
const pages = readdirSync('app', { recursive: true, encoding: 'utf8' })
  .filter((path) => path.endsWith(`page.tsx`))
  .map((path) => path.split(sep).slice(0, -1))
  .map((parts) => `/${parts.filter((part) => !part.startsWith('(')).join('/')}`);

test('PH-M11 · no screen has to be pushed sideways at 360 px, in both languages', async ({ browser }) => {
  test.setTimeout(600_000);
  const at = await shop(browser, 'en');
  // The screens with numbers are only wide once there are numbers.
  await at.act({
    action: 'attendance-policy',
    policy: { shifts: true, idleMinutes: 5, silenceMinutes: 3, longestHours: 14 },
  });
  await at.act({ action: 'start-shift' });
  const { ref } = await at.offer('Touring bicycle with mudguards and a long name');
  await at.post('/api/sales', {
    ...{ action: 'record-payment', ref, method: 'bank', reference: 'TRANSFER-2026-000-000-123456789' },
    paidAt: new Date().toISOString(),
  });
  await at.offer('City bike');
  await at.act({ action: 'followup', conversation: at.chat, due: 'tomorrow', note: 'Ask about the colour' });
  const me = (await whole(at.page.request, at.id)).viewer as string;
  if (process.env.CRM_TEST_DATABASE_URL) await asOwner('insert into operators (user_id) values ($1)', [me]);

  const one: Record<string, string> = {
    '/customers/[id]': at.contact.id,
    '/customers/[id]/compare/[other]': at.contact.id,
    '/inbox/[id]': at.chat,
    '/shift/team/[person]': me,
    '/pay/[ref]': ref,
  };
  const problems: string[] = [];
  let tables = 0;
  expect(pages.length).toBeGreaterThan(70);
  for (const path of pages) {
    const address = path
      .replace('[other]', crypto.randomUUID())
      .replace(/\[\w+\]/, one[path] ?? crypto.randomUUID());
    for (const [locale, t] of languages) {
      const name = `${path} in ${locale}`;
      // One tab does not last for every address of the app.
      const page = await at.page.context().newPage();
      await page
        .context()
        .addCookies([{ name: 'crm-locale', value: locale, url: process.env.CRM_TEST_ORIGIN! }]);
      await page.goto(address);
      await expect(page.locator(`html[lang=${locale}]`), name).toHaveCount(1);
      await expect(page.locator('h1, h2').first(), name).toBeVisible();
      // What a screen loads by itself has arrived once nothing says that it is still coming.
      await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
      await expect(page.getByText(t.loading, { exact: true }), name).toHaveCount(0);
      for (const found of await sideways(page)) problems.push(`${name}: ${found}`);
      // Parts that are folded away have to fit as well once somebody opens them.
      await page.evaluate(() => {
        for (const part of document.querySelectorAll('main details'))
          (part as HTMLDetailsElement).open = true;
      });
      await page.waitForTimeout(150);
      for (const found of await sideways(page)) problems.push(`${name}, unfolded: ${found}`);
      tables += await page.locator('.scroll-x table').count();
      await page.close();
    }
  }
  expect(problems).toEqual([]);
  expect(tables, 'numbers were on screen').toBeGreaterThan(10);
  await at.close();
});

for (const [locale, t, theme] of languages)
  test(`PH-M2 and PH-M14 · a chat on a phone says who, where, whose and what was agreed, in ${locale}`, async ({
    browser,
  }, info) => {
    test.setTimeout(180_000);
    const at = await shop(browser, locale, theme);
    const { page } = at;
    await page.goto('/inbox');
    const row = page.locator('.thread-row').first();
    for (const text of [at.contact.name, fill(t.waitingFor, { time: '' }).trim()])
      await expect(row).toContainText(text);
    await expect(row.locator('.reason')).toHaveText([t.whyNew]);
    await expect(page.locator('.inbox-now')).toContainText(fill(t.needReply, { count: '' }).trim());
    const bar = page.locator('.rail nav a:visible');
    await expect(bar).toHaveText([new RegExp(t.inbox), new RegExp(t.tasks), new RegExp(t.customers)]);
    await button(page, t.more).click();
    for (const name of [t.sales, t.cases, t.overview, t.settings])
      await expect(page.locator('#account').getByRole('link', { name, exact: true })).toBeVisible();
    await expect(
      page.locator('#account').getByRole('link', { name: new RegExp(`^${t.today}`) }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await checkScreen(page, `phone-inbox-${locale}`, (file) => info.outputPath(`${file}.png`));

    await page.setViewportSize(phone);
    await row.click();
    const head = page.locator('.thread-head');
    for (const text of [at.contact.name, t.handledByYou, fill(t.waitingFor, { time: '' }).trim()])
      await expect(head).toContainText(text);
    await expect(head.locator('.thread-facts > .muted').first()).not.toBeEmpty();
    for (const name of [t.summary, t.followUp, t.customerAndOffers])
      await expect(button(page, name)).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('link', { name: t.viewProfile })).toBeInViewport({ ratio: 1 });
    await checkScreen(page, `phone-thread-${locale}`, (file) => info.outputPath(`${file}.png`));

    await page.setViewportSize(phone);
    const { deal, url, ref } = await at.offer('City bike');
    await at.act({ action: 'followup', opportunity: deal, due: 'tomorrow', note: 'Ask about the colour' });
    await at.say('Wants it blue', { private: true });
    await at.post('/api/sales', { action: 'claim-payment', ref });
    await page.reload();
    await button(page, t.summary).click();
    const summary = page.getByRole('dialog', { name: t.summary });
    for (const text of [
      'City bike',
      t.repSource,
      url,
      'Ask about the colour',
      'Wants it blue',
      'Olive Owner',
    ])
      await expect(summary).toContainText(text);
    await expect(summary).toContainText(fill(t.summarySent, { time: '' }).trim());
    await page.screenshot({ path: info.outputPath(`summary-${locale}.png`) });
    expect(await sideways(page)).toEqual([]);
    await summary.getByRole('button', { name: t.close, exact: true }).click();
    await expect(summary).toBeHidden();

    await page.locator('.back').click();
    await expect(page.locator('.reason')).toHaveText([t.whyClaim]);
    await page.goto(`/inbox/${at.chat}`);
    await page.getByRole('link', { name: t.viewProfile }).click();
    await expect(page).toHaveURL(new RegExp(`/customers/${at.contact.id}`));
    await at.close();
  });

test('PH-M2 · a chat that nobody has says so and can be taken, and then shows who has it', async ({
  browser,
}) => {
  const at = await shop(browser, 'en');
  const { page } = at;
  await at.act({ action: 'routing', autoAssign: false, awayReply: { on: false, en: '', ar: '' } });
  await at.act({ action: 'assign', conversation: at.chat, member: null, note: 'Passing it on' });
  await page.goto(`/inbox/${at.chat}`);
  const facts = page.locator('.thread-facts');
  await expect(facts).toContainText(en.sharedQueue);
  await button(page, en.take).click();
  await expect(facts).toContainText(en.handledByYou);
  await expect(button(page, en.take)).toHaveCount(0);
  await at.close();
});

for (const [locale, t] of languages)
  test(`PH-M3 · the box and Send stay above the keyboard on a phone, in ${locale}`, async ({
    browser,
  }, info) => {
    const at = await shop(browser, locale);
    const { page } = at;
    await page.goto(`/inbox/${at.chat}`);
    await expect(page.locator('meta[name=viewport]')).toHaveAttribute(
      'content',
      /interactive-widget=resizes-content/,
    );
    const box = page.locator('.composer textarea');
    const send = page.locator('.composer-send .primary');
    await box.click();
    // The keyboard takes the lower part of the screen, and what is left is as high as this.
    await page.setViewportSize({ width: 360, height: 400 });
    await expect(page.locator('html[data-keyboard]')).toHaveCount(1);
    await expect(page.locator('.rail')).toBeHidden();
    await expect(box).toBeFocused();
    for (const words of ['Hello', 'A long answer that goes on and on.\n'.repeat(12)]) {
      await box.fill(words);
      await expect(send).toBeInViewport({ ratio: 1 });
      await expect(box).toBeInViewport({ ratio: 0.3 });
    }
    // The line being written is what somebody has to see, so Send may not cover the end of the box.
    const [typed, foot] = [await box.boundingBox(), await page.locator('.composer-foot').boundingBox()];
    expect(typed!.y + typed!.height).toBeLessThanOrEqual(foot!.y + 1);
    await page.screenshot({ path: info.outputPath(`keyboard-${locale}.png`) });
    await send.click();
    await expect(box).toHaveValue('');
    await expect(box).toBeFocused();
    // A note is written the same way, and the way back to a reply stays in sight.
    await page.setViewportSize(phone);
    await expect(page.locator('html[data-keyboard]')).toHaveCount(0);
    await expect(page.locator('.rail')).toBeVisible();
    await page.getByRole('checkbox', { name: t.note }).click();
    await expect(box).toBeFocused();
    await page.setViewportSize({ width: 360, height: 400 });
    await expect(button(page, t.saveNote)).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('checkbox', { name: t.note })).toBeInViewport({ ratio: 1 });
    await at.close();
  });

for (const [width, height] of [
  [1100, 700],
  [1366, 650],
])
  test(`PH-M3 · a long answer ends above Send on a computer of ${width} by ${height}`, async ({
    browser,
  }, info) => {
    const at = await shop(browser, 'en');
    const { page } = at;
    await page.setViewportSize({ width, height });
    await page.goto(`/inbox/${at.chat}`);
    const box = page.locator('.composer textarea');
    await box.fill('A long answer that goes on and on.\n'.repeat(12));
    await page.screenshot({ path: info.outputPath(`low-${height}.png`) });
    const [typed, foot] = [await box.boundingBox(), await page.locator('.composer-foot').boundingBox()];
    expect(typed!.y + typed!.height).toBeLessThanOrEqual(foot!.y + 1);
    expect(typed!.height).toBeGreaterThan(60);
    await at.close();
  });

for (const [locale, t] of languages)
  test(`PH-M14 · the summary shows the newest offer, and no link once that has ended, in ${locale}`, async ({
    browser,
  }) => {
    const at = await shop(browser, locale);
    const { page } = at;
    const first = await at.offer('City bike');
    const { products } = await whole(page.request, at.id);
    const second = await at.act({ action: 'quote', opportunity: first.deal, product: products[0].id });
    await at.say(second.url);
    await page.goto(`/inbox/${at.chat}`);
    await button(page, t.summary).click();
    const summary = page.getByRole('dialog', { name: t.summary });
    await expect(summary).toContainText(second.url);
    await expect(summary).not.toContainText(first.url);
    // The same offer a year from now.
    await page.route(`**/api/conversations/${at.chat}*`, async (route) => {
      const answer = await route.fetch();
      const body = await answer.json();
      for (const order of body.orders) order.expires_at = new Date(Date.now() - 60_000).toISOString();
      await route.fulfill({ response: answer, json: body });
    });
    await page.reload();
    await button(page, t.summary).click();
    await expect(summary).toContainText(
      fill(t.offerEnded, { time: '' })
        .trim()
        .split(/\s{2,}/)[0],
    );
    await expect(summary).not.toContainText(second.url);
    await at.close();
  });

test('PH-M14 · somebody who works alone sees that no shift is running', async ({ browser }) => {
  const at = await shop(browser, 'en');
  await at.act({
    action: 'attendance-policy',
    policy: { shifts: true, idleMinutes: 5, silenceMinutes: 3, longestHours: 14 },
  });
  await at.page.goto('/inbox');
  await expect(at.page.locator('.inbox-now')).toContainText(en.shiftOffNow);
  await at.close();
});

test('PH-M3 · an iPhone, which lays the keyboard over the page, gets the same', async ({ browser }) => {
  const at = await shop(browser, 'en');
  const { page } = at;
  // Safari leaves the page as high as it was, and only says how much of it can be seen and from where.
  await page.addInitScript(() => {
    const seen = Object.assign(new EventTarget(), { width: 360, height: 740, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { value: seen });
  });
  await page.goto(`/inbox/${at.chat}`);
  await page.getByLabel(en.compose, { exact: true }).click();
  await page.evaluate(() => {
    Object.assign(window.visualViewport!, { height: 400, offsetTop: 90 });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('html[data-keyboard]')).toHaveCount(1);
  const send = (await page.locator('.composer-send .primary').boundingBox())!;
  const back = (await page.locator('.thread-head .back').boundingBox())!;
  expect(send.y + send.height).toBeLessThanOrEqual(490);
  expect(back.y).toBeGreaterThanOrEqual(90);
  await at.close();
});

for (const [locale, , theme] of languages)
  test(`PH-M8 · list, thread and customer stand side by side from 1100 px, in ${locale}`, async ({
    browser,
  }, info) => {
    const at = await shop(browser, locale, theme);
    const { page } = at;
    for (const width of [1100, 1280, 1366, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/inbox/${at.chat}`);
      const [list, thread, customer] = await Promise.all(
        ['.inbox-list', '.thread', 'aside.context'].map(async (part) => {
          await expect(page.locator(part), `${part} at ${width}`).toBeVisible();
          return (await page.locator(part).boundingBox())!;
        }),
      );
      expect(thread.width, `the thread at ${width}`).toBeGreaterThanOrEqual(380);
      expect(list.width, `the list at ${width}`).toBeGreaterThanOrEqual(220);
      expect(customer.width, `the customer at ${width}`).toBeGreaterThanOrEqual(240);
      expect(Math.abs(list.y - thread.y) + Math.abs(customer.y - thread.y)).toBeLessThan(8);
      expect(await sideways(page), `at ${width}`).toEqual([]);
      await page.screenshot({ path: info.outputPath(`side-by-side-${locale}-${width}.png`) });
    }
    await at.close();
  });

for (const [locale, t] of languages)
  test(`PH-M13 · reply, label and follow-up take a few taps on a phone, in ${locale}`, async ({
    browser,
  }, info) => {
    const at = await shop(browser, locale);
    const { page } = at;
    await at.post('/api/labels', { action: 'create', name: 'Wants a test ride', colour: '#0b6b4d' });
    await page.goto('/inbox');
    await expect(page.locator('.thread-row').first()).toBeVisible();
    await page.evaluate(() => {
      const counted = window as unknown as { taps: number };
      counted.taps = 0;
      document.addEventListener('pointerdown', () => counted.taps++, true);
    });
    const began = Date.now();
    await page.locator('.thread-row').first().tap();
    await page.getByLabel(t.compose, { exact: true }).tap();
    // The speed of somebody who types on glass, about 35 words a minute.
    const answer = 'Yes, we have it in blue. Shall I keep one for you?';
    await page.keyboard.type(answer, { delay: 250 });
    await page.locator('.composer-send .primary').tap();
    await expect(page.locator('.timeline')).toContainText(answer);
    await button(page, t.followUp).tap();
    const sheet = page.getByRole('dialog', { name: t.followUp });
    await expect(sheet.locator('[name=note]')).toHaveValue(t.followupNote);
    await sheet.getByRole('button', { name: t.task, exact: true }).tap();
    await expect(sheet).toBeHidden();
    await button(page, t.customerAndOffers).tap();
    const customer = page.getByRole('dialog', { name: t.customerAndOffers });
    const label = customer.getByRole('button', { name: 'Wants a test ride', exact: true });
    await label.tap();
    await expect(label).toHaveAttribute('aria-pressed', 'true');
    const seconds = (Date.now() - began) / 1000;
    const taps = await page.evaluate(() => (window as unknown as { taps: number }).taps);
    info.annotations.push({ type: 'measured', description: `${taps} taps, ${seconds} seconds` });
    console.log(`PH-M13 ${locale}: ${taps} taps, ${seconds.toFixed(1)} seconds`);
    expect(taps).toBeLessThanOrEqual(8);
    expect(seconds).toBeLessThan(45);
    await expect
      .poll(async () => (await at.read()).contact.labels)
      .toMatchObject([{ name: 'Wants a test ride' }]);
    expect((await at.read()).tasks).toMatchObject([{ note: t.followupNote, status: 'scheduled' }]);
    await at.close();
  });

for (const [locale, t, theme] of languages)
  test(`PH-M14 · Tasks has what is late, for today and later, and finishes it in place, in ${locale}`, async ({
    browser,
  }, info) => {
    const at = await shop(browser, locale, theme);
    const { page } = at;
    await page.route('**/api/inbox?*', (route) => route.abort());
    await page.goto('/tasks');
    await expect(page.getByText(t.queueError)).toBeVisible();
    await page.unroute('**/api/inbox?*');
    await button(page, t.retry).click();
    await expect(page.getByText(t.tasksNone)).toBeVisible();
    const soon = new Date(Date.now() + 5000);
    for (const [note, due] of [
      ['Call about the blue one', soon.toISOString()],
      ['Send the size guide', 'tomorrow'],
    ])
      await at.act({ action: 'followup', conversation: at.chat, due, note });
    await page.waitForTimeout(Math.max(0, soon.getTime() - Date.now()) + 500);
    await page.reload();
    const late = page.getByRole('region', { name: t.tasksOverdue });
    const later = page.getByRole('region', { name: t.tasksLater });
    await expect(late).toContainText('Call about the blue one');
    await expect(later).toContainText('Send the size guide');
    await expect(later).not.toContainText('Call about the blue one');
    await expect(page.locator('.tab-tasks .tab-count')).toBeVisible();
    await checkScreen(page, `tasks-${locale}`, (file) => info.outputPath(`${file}.png`));
    await page.setViewportSize(phone);
    await late.locator('summary').filter({ hasText: t.done }).click();
    await late.getByRole('button', { name: t.taskReached, exact: true }).click();
    await expect(late).toHaveCount(0);
    await later.getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(`/inbox/${at.chat}`));
    await at.close();
  });

for (const [locale, t] of languages)
  test(`PH-C7 and PH-C8 · an order number finds its customer, and a saved view brings its list back, in ${locale}`, async ({
    browser,
  }) => {
    const at = await shop(browser, locale);
    const { page } = at;
    const { ref, url } = await at.offer('City bike');
    await page.goto('/inbox');
    const list = page.locator('.thread-row');
    for (const typed of [ref.slice(0, 8).toUpperCase(), url]) {
      await page.getByLabel(t.search).fill('nobody by this name');
      await expect(list).toHaveCount(0);
      await page.getByLabel(t.search).fill(typed);
      await expect(list).toContainText([at.contact.name]);
    }
    await page.getByLabel(t.search).fill('');
    await page.goto('/customers');
    await page.getByLabel(t.searchCustomers).fill('nobody by this name');
    await expect(page.getByText(at.contact.name)).toHaveCount(0);
    await page.getByLabel(t.searchCustomers).fill(ref.slice(0, 8));
    await expect(page.getByText(at.contact.name).first()).toBeVisible();

    await page.goto('/inbox');
    const queue = page.getByRole('combobox', { name: t.queue });
    await queue.selectOption('mine');
    await expect(page).toHaveURL(/queue=mine/);
    await page.locator('summary').filter({ hasText: t.filters }).click();
    await page.getByLabel(t.replyStatus).selectOption({ label: t.answeredOnly });
    await expect(list).toHaveCount(1);
    await page.getByLabel(t.viewName).fill('Answered by me');
    await button(page, t.saveView).click();
    await expect(page.getByText(t.viewSaved)).toBeVisible();
    await page.getByLabel(t.replyStatus).selectOption('');
    await queue.selectOption('all');
    await expect(page).not.toHaveURL(/queue=/);
    const views = page.getByRole('combobox', { name: t.savedView });
    await views.selectOption({ label: 'Answered by me' });
    await expect(page).toHaveURL(/queue=mine/);
    await expect(page.getByLabel(t.replyStatus)).toHaveValue('replied');
    await expect(views.locator('option:checked')).toHaveText('Answered by me');
    await at.close();
  });
