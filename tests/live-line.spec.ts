import { expect, test, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { live } from '../playwright.config';
import type { Console } from '../src/operators';
import { button, fill, liveApp } from './live-app';
import { checkScreen } from './screens';

test.use({ baseURL: live.origin, actionTimeout: 20_000 });
const app = liveApp(test);

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jq8YAAAAASUVORK5CYII=',
  'base64',
);
const hour = 3600_000;
const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;

/** Everything that goes wrong on the page, apart from requests this test breaks on purpose. */
const problemsOn = (page: Page) => {
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  return () =>
    problems.filter((text) => !/ERR_INTERNET_DISCONNECTED|ERR_FAILED|status of 4(09|15)/.test(text));
};

for (const [locale, theme, t] of looks) {
  test(`PH-C3 · files arrive one by one, refusals say why, and the time to reply counts down in ${locale}`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const problems = problemsOn(page);
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const left = (hours: number, minutes: number) =>
      fill(t.windowLeft, {
        time: new Intl.ListFormat(locale, { type: 'unit', style: 'narrow' }).format(
          [[hours, 'hour'] as const, [minutes, 'minute'] as const].map(([value, unit]) =>
            new Intl.NumberFormat(locale, {
              style: 'unit',
              unit,
              unitDisplay: locale === 'ar' ? 'long' : 'short',
            }).format(value),
          ),
        ),
      });
    const { customer } = await app.shop(page, locale);
    const nadia = customer('Nadia Hassan');
    // Two hours, ten minutes and a few seconds are left, so the first minute runs out during the test.
    const wrote = Date.now() - 24 * hour + 2 * hour + 10 * 60_000 + 25_000;
    await nadia.says('Do you have this bicycle in blue?', { created_at: new Date(wrote) });
    await page.goto('/inbox');
    await page.locator('.thread-row').filter({ hasText: 'Nadia Hassan' }).click();
    const thread = page.locator('.thread');
    const facts = thread.locator('.thread-facts');
    const composer = thread.locator('.composer');
    await expect(facts).toContainText(left(2, 10));
    await expect(composer).toContainText(left(2, 10));
    await composer.getByRole('checkbox', { name: t.note }).check();
    // A note has no deadline, so only the head of the thread keeps counting.
    await expect(composer).not.toContainText(/\d/);
    await expect(facts).toContainText(left(2, 9), { timeout: 40_000 });
    await composer.getByRole('checkbox', { name: t.note }).uncheck();
    await expect(composer).toContainText(left(2, 9));

    // One of the chosen files cannot go to WhatsApp. The others are kept.
    await composer.locator('.attach input').setInputFiles([
      { name: 'blue.png', mimeType: 'image/png', buffer: png },
      { name: 'spin.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a synthetic') },
      { name: 'prices.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 synthetic') },
    ]);
    await expect(page.locator('.toast')).toContainText(t.fileNotCarried);
    await expect(composer.locator('.attached')).toHaveCount(2);
    await expect(composer).toContainText(fill(t.notAttached, { names: '\u2068spin.gif\u2069' }));
    await screen('refused-file');
    await composer.getByRole('textbox', { name: t.compose }).fill('Here it is');
    await button(composer, fill(t.sendOn, { channel: 'Main number' })).click();
    const sent = thread.locator('.message.outgoing');
    await expect(sent).toHaveCount(2);
    for (const one of [sent.nth(0), sent.nth(1)]) await expect(one).toContainText(t.sentState);
    expect(nadia.got()).toEqual(['Here it is[blue.png]', '[prices.pdf]']);

    await nadia.report('Here it is', 'delivered');
    await nadia.report('prices.pdf', 'failed', '(#131042) Business eligibility payment issue');
    await expect(sent.nth(0)).toContainText(t.deliveredState);
    await expect(sent.nth(1)).toContainText(t.refusedPayment);
    await expect(sent.nth(1)).toContainText(fill(t.codeTag, { code: '131042' }));
    await expect(page.getByText('Business eligibility')).toHaveCount(0);
    await expect(composer).not.toContainText('spin.gif');
    // The reason made the message taller. Someone who was at the end still sees all of it.
    await expect(button(sent.nth(1), t.sendAgain)).toBeInViewport({ ratio: 1 });
    await screen('reply-time');

    // The last seconds run out while the chat is open, and it closes by itself.
    const omar = customer('Omar Said');
    await omar.says('Are you open today?', { created_at: new Date(Date.now() - 24 * hour + 14_000) });
    await page.locator('.thread-row').filter({ hasText: 'Omar Said' }).click();
    await expect(facts).toContainText(t.windowLast);
    await composer.getByRole('textbox', { name: t.compose }).fill('Yes, until eight');
    await expect(facts).toContainText(t.windowEnded, { timeout: 20_000 });
    await expect(composer).toContainText(t.windowClosed);
    await expect(button(composer, fill(t.sendOn, { channel: 'Main number' }))).toBeDisabled();
    await screen('reply-ended');
    expect(problems()).toEqual([]);
  });

  test(`PH-H3 · a phone that loses its line and finds it again shows every message once in ${locale}`, async ({
    page,
    context,
  }, info) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const problems = problemsOn(page);
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const { customer } = await app.shop(page, locale);
    const nadia = customer('Nadia Hassan');
    await nadia.says('Hello');
    await page.goto('/inbox');
    await page.locator('.thread-row').filter({ hasText: 'Nadia Hassan' }).click();
    const thread = page.locator('.thread');
    const compose = thread.getByRole('textbox', { name: t.compose });
    const send = button(thread, fill(t.sendOn, { channel: 'Main number' }));
    const message = (text: string) => thread.locator('.message').filter({ hasText: text });
    const line = page.locator('.line-state');

    // Watched messages are reported, so the operator can see how long they take.
    await page.waitForTimeout(1500);
    const report = page.waitForResponse('**/api/live/seen', { timeout: 15_000 });
    await nadia.says('Is the course on Sunday?');
    await expect(message('Is the course on Sunday?')).toHaveCount(1, { timeout: 5000 });
    expect((await report).status()).toBe(200);
    await expect(line).toHaveCount(0);

    await compose.fill('Yes, at ten');
    await send.click();
    await expect(message('Yes, at ten')).toContainText(t.sentState);

    // Offline: the line says so, the reply is kept, and the world goes on.
    await context.setOffline(true);
    await expect(line).toHaveText(t.lineOffline);
    await compose.fill('Bring your own book');
    await send.click();
    await expect(page.locator('.toast')).toContainText(t.offline);
    await expect(compose).toHaveValue('Bring your own book');
    const missed = Array.from({ length: 5 }, (_, turn) => `Question ${turn + 1}`);
    for (const text of missed) await nadia.says(text);
    await nadia.report('Yes, at ten', 'read');
    await expect(message('Question 1')).toHaveCount(0);
    await screen('offline');

    await context.setOffline(false);
    await expect(line).toHaveCount(0);
    for (const text of ['Hello', 'Is the course on Sunday?', 'Yes, at ten', ...missed])
      await expect(message(text)).toHaveCount(1);
    await expect(message('Yes, at ten')).toContainText(t.readState);
    // The customer wrote meanwhile, so the kept reply has to be looked at once more.
    await expect(compose).toHaveValue('Bring your own book');
    await button(thread, t.reviewLatest).click();
    await send.click();
    await expect(message('Bring your own book')).toContainText(t.sentState);
    expect(nadia.got()).toEqual(['Yes, at ten', 'Bring your own book']);

    // The service takes a reply and the line breaks before the answer. It is neither lost nor sent twice.
    await page.route('**/api/workspace', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await route.fetch();
      await context.setOffline(true);
      await route.abort();
    });
    await compose.fill('The door code is 24');
    await send.click();
    await expect(line).toHaveText(t.lineOffline);
    // The live line can bring the sent message before it breaks. Until then the words stay in the box.
    if (!(await message('The door code is 24').count()))
      await expect(compose).toHaveValue('The door code is 24');
    await page.unroute('**/api/workspace');
    await context.setOffline(false);
    await expect(line).toHaveCount(0);
    await expect(message('The door code is 24')).toHaveCount(1);
    await expect(message('The door code is 24')).toContainText(t.sentState);
    await expect(compose).toHaveValue('');
    expect(nadia.got()).toEqual(['Yes, at ten', 'Bring your own book', 'The door code is 24']);

    // The browser is online but the live stream is refused. The screen says so and asks by itself instead.
    let down = true;
    await page.route('**/api/live?*', (route) => (down ? route.abort() : route.fallback()));
    await page.reload();
    await expect(line).toHaveText(t.lineReconnecting);
    // A message that shows late because the line is down is the kind of delay the operator has to see.
    const late = page.waitForRequest('**/api/live/seen', { timeout: 40_000 });
    await page.waitForTimeout(2000);
    await nadia.says('Still there?');
    await expect(message('Still there?')).toHaveCount(1, { timeout: 25_000 });
    const { messages: counted } = (await late).postDataJSON();
    // Shorter than the wait above would mean that the screen only began to count when the message showed.
    expect(Math.min(...counted.map(({ watched }: { watched: number }) => watched))).toBeGreaterThan(1.5);
    await screen('reconnecting');
    down = false;
    await expect(line).toHaveCount(0, { timeout: 40_000 });
    await expect(message('Still there?')).toHaveCount(1);
    expect(problems()).toEqual([]);
  });

  test(`PH-H3 · the operator reads both delays, and an empty day says so in ${locale}`, async ({
    page,
  }, info) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
    const problems = problemsOn(page);
    await app.shop(page, locale);
    const empty = {
      seen: 0,
      quick: 0,
      seen_half: null,
      seen_most: null,
      arrived: 0,
      outside_half: null,
      outside_most: null,
      recovered: 0,
    };
    let delays: Console['delays'] = [
      { hours: 24, ...empty },
      { hours: 168, ...empty },
    ];
    // Only the owner of the database can appoint an operator, so the figures are given here.
    await page.route('**/api/operator/learning', (route) => route.fulfill({ json: { done: [] } }));
    await page.route('**/api/operator', (route) =>
      route.fulfill({
        json: {
          health: {
            checked_at: new Date().toISOString(),
            worker_at: new Date().toISOString(),
            overdue_jobs: 0,
            oldest_overdue: null,
            backup_at: new Date().toISOString(),
          },
          copies: { outside_at: null, here_at: null, seen_at: null, restored_at: null },
          service: [],
          delays,
          clients: [],
          failed: [],
          owners: [],
          alerts: [],
          pauses: [],
          closures: [],
          resets: [],
          signupOpen: true,
          recovery: false,
          links: false,
          grants: [],
          people: [],
          mail: true,
        } satisfies Console,
      }),
    );
    await page.goto('/operator');
    const section = page.getByRole('region', { name: t.delaysTitle });
    await expect(section.getByText(t.delaysNone)).toHaveCount(2);
    delays = [
      {
        hours: 24,
        seen: 1200,
        quick: 1164,
        seen_half: 0.62,
        seen_most: 1.84,
        arrived: 1450,
        outside_half: 1.1,
        outside_most: 75,
        recovered: 3,
      },
      { hours: 168, ...empty, seen: 50, quick: 40, seen_half: 1.2, seen_most: 6.4, arrived: 0 },
    ];
    await page.reload();
    const percent = (share: number) =>
      new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(share);
    await expect(section).toContainText(fill(t.delaysMet, { share: percent(0.97) }));
    await expect(section).toContainText(fill(t.delaysMissed, { share: percent(0.8) }));
    await expect(section).toContainText(/1\.8/);
    await expect(section).toContainText(/75/);
    await checkScreen(page, 'delays', (file) => info.outputPath(`${file}-${locale}.png`));
    expect(problems()).toEqual([]);
  });
}

test('PH-C3 · a computer whose clock is three hours fast still shows the real time left and can reply', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    const real = Date.now;
    Date.now = () => real() + 3 * 3600_000;
  });
  const { customer } = await app.shop(page, 'en');
  const nadia = customer('Nadia Hassan');
  await nadia.says('Hello', { created_at: new Date(Date.now() - 22 * hour + 60_000) });
  await page.goto('/inbox');
  await page.locator('.thread-row').filter({ hasText: 'Nadia Hassan' }).click();
  const thread = page.locator('.thread');
  await expect(thread.locator('.thread-facts')).toContainText(/2 hr 0 min left to reply/);
  await thread.getByRole('textbox', { name: en.compose }).fill('Still open');
  await expect(button(thread, fill(en.sendOn, { channel: 'Main number' }))).toBeEnabled();
});

test('PH-H3 · more messages than one page holds came while the line was down, and none is missing', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const { customer } = await app.shop(page, 'en');
  const nadia = customer('Nadia Hassan');
  await nadia.says('Hello');
  await page.goto('/inbox');
  await page.locator('.thread-row').filter({ hasText: 'Nadia Hassan' }).click();
  const messages = page.locator('.thread .message');
  await expect(messages).toHaveCount(1);
  await context.setOffline(true);
  const missed = Array.from({ length: 104 }, (_, turn) => `Question ${turn + 1}.`);
  for (const text of missed) await nadia.says(text);
  await context.setOffline(false);
  await expect(messages.filter({ hasText: 'Question 104.' })).toHaveCount(1);
  await button(page, en.earlier).click();
  await expect(messages).toHaveCount(105);
  const shown = (await messages.locator('p').allTextContents()).map((text) => text.trim());
  expect(shown).toEqual(['Hello', ...missed]);
});
