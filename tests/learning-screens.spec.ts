import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';
import { whole } from './whole';

test.use({ actionTimeout: 15_000 });
test.describe.configure({ mode: 'parallel' });
const password = 'learning-screens-only-password';
const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;
type Look = (typeof looks)[number];

/** A new business, and somebody who joins it for the first time. */
async function newcomer(
  browser: Browser,
  info: TestInfo,
  [locale, theme]: Look,
  { moving = false, role = 'agent' } = {},
) {
  const origin = new URL(info.project.use.baseURL!).origin;
  const problems: string[] = [];
  /** Every request that could change something. */
  const writes: string[] = [];
  async function visitor(name: string) {
    const context = await browser.newContext({
      baseURL: origin,
      viewport: { width: 1280, height: 720 },
      reducedMotion: moving ? 'no-preference' : 'reduce',
      colorScheme: theme,
      ...(moving && { recordVideo: { dir: info.outputPath('video'), size: { width: 1280, height: 720 } } }),
    });
    await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const page: Page = await context.newPage();
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    const post = async (path: string, data: object, workspace = '') => {
      const headers = { origin, 'x-workspace': workspace };
      // The server may close a kept connection just as it is used again.
      const answer = await page.request.post(path, { headers, data, maxRetries: 2 });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    const email = `${name}-${crypto.randomUUID()}@example.test`;
    const { user } = await post('/api/auth/sign-up/email', { email, name, password });
    return { page, post, email, id: user.id as string };
  }
  const owner = await visitor('Learn-Owner');
  const about = { name: 'Lesson Store', locale, currency: 'EUR', timeZone: 'UTC', template: 'retail' };
  const { id } = await owner.post('/api/workspace', { action: 'create', ...about });
  const person = await visitor('Learn-Person');
  const { url } = await owner.post(
    '/api/workspace',
    { action: 'invite', email: person.email, role: role === 'admin' ? 'manager' : role },
    id,
  );
  const t = locale === 'ar' ? ar : en;
  const { page } = person;
  await page.goto(url);
  page.on('request', (request) => {
    if (request.method() !== 'GET') writes.push(`${request.method()} ${new URL(request.url()).pathname}`);
  });
  await page.getByRole('button', { name: t.accept, exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  if (role === 'admin') {
    // Nobody is invited as an admin. An owner makes a member one.
    await owner.post('/api/workspace', { action: 'member', member: person.id, role }, id);
    await page.reload();
    await expect(page.getByRole('dialog')).toBeVisible();
  }
  return {
    ...{ page, owner, id, problems, writes, post: person.post, member: person.id },
    screen: (name: string) => checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`)),
  };
}

const next = (page: Page, t: typeof en) => page.getByRole('button', { name: t.learnNext, exact: true });

for (const look of looks) {
  const [locale, theme, t] = look;

  test(`LEARN-7 · a new agent is welcomed once, in ${locale}, ${theme} theme`, async ({ browser }, info) => {
    test.setTimeout(150_000);
    const { page, problems, screen } = await newcomer(browser, info, look);
    const welcome = page.getByRole('dialog');
    const title = (name: string) => welcome.getByRole('heading', { name, level: 2 });
    await expect(title(fill(t.welcomeTitle, { business: 'Lesson Store' }))).toBeFocused();
    await screen('welcome-line');
    await next(page, t).click();
    await expect(title(t.welcomeRole_agent)).toBeFocused();
    await screen('welcome-role');
    await next(page, t).click();
    await expect(title(t.welcomeTry)).toBeFocused();
    await welcome.getByRole('textbox').fill(locale === 'ar' ? 'نعم، ما زالت متوفرة' : 'Yes, it is here');
    await screen('welcome-try');
    await welcome.getByRole('button', { name: fill(t.sendOn, { channel: 'WhatsApp' }) }).click();
    await expect(next(page, t)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(title(t.welcomeDevice)).toBeVisible();
    await screen('welcome-device');
    await next(page, t).click();
    await expect(title(t.welcomeLessons)).toBeVisible();
    await screen('welcome-lessons');
    // The server builds the lesson page, and the address that keeps this, when they are asked for the first time.
    const kept = page.waitForResponse(
      (answer) => answer.url().endsWith('/api/learning') && answer.request().method() === 'POST',
    );
    await page.getByRole('button', { name: t.welcomeBegin }).click();
    await expect(page.getByRole('heading', { name: t.learn_today, level: 1 })).toBeVisible({
      timeout: 30_000,
    });
    expect((await kept).ok()).toBe(true);
    await page.goto('/today');
    await expect(page.getByRole('heading', { name: t.today, level: 1 })).toBeVisible();
    await expect(page.getByText(fill(t.learnRow, { name: t.learn_today }))).toBeVisible();
    await expect(welcome).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test(`LEARN-8 · every first lesson can be done in ${locale}, ${theme} theme, and practice sends nothing`, async ({
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const { page, id, post, problems, writes, screen } = await newcomer(browser, info, look);
    await post('/api/learning', { action: 'mark', mark: 'welcome' }, id);
    await page.goto('/learn');
    await screen('learn');
    const press = (name: string) =>
      page.locator('.lesson-stage').getByRole('button', { name }).first().click();
    const practise: Record<string, () => Promise<void>> = {
      async today() {
        // Somebody else first: a hint, and nothing else happens.
        await press(locale === 'ar' ? 'لينا' : 'Lina');
        await expect(page.locator('.player-help')).toContainText(locale === 'ar' ? 'سارة' : 'Sara');
        await press(fill(t.replyTo, { name: '' }).trim());
      },
      async 'take-chat'() {
        await press(locale === 'ar' ? 'سارة' : 'Sara');
        await press(t.take);
      },
      async reply() {
        await press(fill(t.sendOn, { channel: 'WhatsApp' }));
        await expect(page.locator('.lesson-stage').getByRole('textbox')).toBeFocused();
        await page.keyboard.type('Yes, we have it');
        await press(fill(t.sendOn, { channel: 'WhatsApp' }));
      },
      async 'private-note'() {
        await press(t.note);
        await page.locator('.lesson-stage').getByRole('textbox').fill('Please help');
        await press(t.saveNote);
      },
      async 'offer-link'() {
        await press(t.prepareOffer);
        await press(t.quote);
        await press(t.copyDraft);
        await press(fill(t.sendOn, { channel: 'WhatsApp' }));
      },
    };
    writes.length = 0;
    for (const [lesson, work] of Object.entries(practise)) {
      await page.goto(`/learn/${lesson}`);
      await expect(page.locator('.player-say')).toBeVisible();
      for (let scene = 1; await page.locator('.player-say').isVisible(); scene++) {
        await page.screenshot({ path: info.outputPath(`${lesson}-scene${scene}-${locale}.png`) });
        await next(page, t).click();
      }
      if (lesson !== 'today') await screen(`${lesson}-try`);
      await work();
      await expect(next(page, t)).toBeFocused();
      await page.screenshot({ path: info.outputPath(`${lesson}-tried-${locale}.png`) });
      await next(page, t).click();
      const right = { 'private-note': 1, 'offer-link': 1 }[lesson];
      if (right) {
        await page.locator('.player-answers > button').nth(0).click();
        await page.locator('.player-answers > button').nth(right).click();
        await screen(`${lesson}-check`);
        await next(page, t).click();
      }
      await expect(page.getByRole('heading', { name: t.learnEnd })).toBeFocused();
    }
    await screen('lesson-end');
    // The app says now and then that somebody is here. Beside that, only finished lessons are saved.
    expect(writes.filter((one) => !/presence|attendance|here|alive/.test(one))).toEqual(
      Array(5).fill('POST /api/learning'),
    );
    await page.goto('/learn');
    // The first day is done, so the first week is open and its first lesson is next, here and on Today.
    const stages = page.getByRole('navigation', { name: t.learnStages });
    await expect(stages.getByRole('link', { name: t.learnFirstDay })).toContainText(/5.*5|٥.*٥/);
    await expect(stages.locator('[aria-current="page"]')).toContainText(t.learnFirstWeek);
    await expect(page.locator('.learn-name')).toHaveText(t.learn_busy);
    await page.goto('/today');
    await expect(page.getByText(fill(t.learnRow, { name: t.learn_busy }))).toBeVisible();
    expect(problems).toEqual([]);
  });

  test(`LEARN-9 · a scene moves, waits and starts again on request in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(240_000);
    const { page, id, post, problems } = await newcomer(browser, info, look, { moving: true });
    await post('/api/learning', { action: 'mark', mark: 'welcome' }, id);
    await page.goto('/learn/reply');
    for (let scene = 1; scene < 4; scene++) await next(page, t).click();
    const stage = page.locator('.lesson-stage');
    const sent = stage.locator('.message').nth(1);
    const pause = page.getByRole('button', { name: t.learnPause });
    await pause.click();
    // Longer than the whole scene.
    await page.waitForTimeout(5500);
    await expect(sent).toHaveCount(0);
    await page.getByRole('button', { name: t.learnResume }).click();
    await expect(sent).toBeVisible({ timeout: 5000 });
    await expect(pause).toBeDisabled();
    const replay = page.getByRole('button', { name: t.learnReplay });
    await replay.click();
    await expect(sent).toHaveCount(0);
    await expect(sent).toBeVisible({ timeout: 5000 });
    // Once a scene is over nothing on the page moves any more.
    await expect(pause).toBeDisabled();
    await expect
      .poll(() =>
        page.evaluate(() => document.getAnimations().filter((one) => one.playState === 'running').length),
      )
      .toBe(0);
    expect(problems).toEqual([]);
  });

  test(`LEARN-10 · the real page shows where each control is in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(150_000);
    const { page, owner, id, post, problems, screen } = await newcomer(browser, info, look);
    await post('/api/learning', { action: 'mark', mark: 'welcome' }, id);
    const awayReply = { on: false, en: '', ar: '' };
    await owner.post('/api/workspace', { action: 'routing', autoAssign: false, awayReply }, id);
    const conversation = (await whole(owner.page.request, id)).conversations[0].id;
    await owner.post('/api/workspace', { action: 'assign', conversation, member: null, note: 'Open' }, id);
    const card = page.getByRole('region', { name: t.learnTour });
    const ring = page.locator('.spotlight-ring');
    async function tour(lesson: string) {
      await page.goto(`/learn/${lesson}`);
      while (!(await page.getByRole('button', { name: t.learnShowReal }).isVisible())) {
        await page.locator('.player-bar > button').last().click();
      }
      await page.getByRole('button', { name: t.learnShowReal }).click();
      await expect(card).toBeVisible();
    }
    /** The ring lies around the control and the words do not cover it. */
    async function around(name: string) {
      const control = page.locator(`[data-learn="${name}"]:visible`).first();
      // The page of a chat is built when it is first opened. The light is judged once its control is there.
      await expect(control, `${name} on ${page.url()}`).toBeVisible({ timeout: 40_000 });
      await expect(ring, `the light on ${name}`).toBeVisible();
      await expect
        .poll(async () => {
          const [light, part, words] = [
            await ring.boundingBox(),
            await control.boundingBox(),
            await card.boundingBox(),
          ];
          if (!light || !part || !words) return 'missing';
          if (Math.abs(light.x + 6 - part.x) > 2) return `${light.x} is not at ${part.x}`;
          const apart = words.y >= part.y + part.height || words.y + words.height <= part.y;
          return apart || part.height > 400 ? 'around' : 'covered';
        })
        .toBe('around');
    }
    await tour('today');
    await around('next-up');
    await screen('tour-today');
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);

    await tour('take-chat');
    await around('inbox-quick');
    await card.getByRole('button', { name: t.learnNext, exact: true }).click();
    // Nothing is open yet, so it says what to do in place of pointing at nothing.
    await expect(card).toContainText(t.learnTourNotHere);
    await expect(ring).toBeHidden();
    await page.locator('.thread-row').first().click();
    await around('take');
    await page.screenshot({ path: info.outputPath(`tour-take-${locale}.png`) });
    await page.locator('[data-learn="take"]').click();
    await expect(card).toHaveCount(0);

    for (const [lesson, controls] of [
      ['reply', ['reply-box', 'send']],
      ['private-note', ['note']],
      ['offer-link', ['offers']],
    ] as const) {
      await tour(lesson);
      await page.locator('.thread-row').first().click();
      for (const control of controls) {
        await around(control);
        await page.screenshot({ path: info.outputPath(`tour-${control}-${locale}.png`) });
        await card.getByRole('button').first().click();
      }
      await expect(card).toHaveCount(0);
    }
    expect(problems).toEqual([]);
  });
}

for (const look of looks) {
  const [locale, theme, t] = look;

  test(`LEARN-19 · a lead suggests a lesson and the person finds it on Today in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(200_000);
    const { page, owner, id, post, problems, screen } = await newcomer(browser, info, look);
    await post('/api/learning', { action: 'mark', mark: 'welcome' }, id);
    await post('/api/learning', { action: 'finish', lesson: 'today' }, id);
    const boss = owner.page;
    await boss.goto('/learn');
    await boss.getByRole('link', { name: t.learnTeam }).click();
    const mate = boss.getByRole('listitem').filter({ hasText: 'Learn-Person' });
    await expect(mate.getByText(t.learnerIs_agent, { exact: true })).toBeVisible();
    await mate.getByText(t.learnSeeFinished).click();
    await expect(mate.getByText(t.learn_today)).toBeVisible();
    await mate.locator('summary').filter({ hasText: t.learnSuggest }).click();
    await mate.getByRole('combobox', { name: t.learnWhich }).selectOption({ label: t['learn_offer-link'] });
    await checkScreen(boss, 'learn-team', (file) => info.outputPath(`${file}-${locale}.png`));
    await mate.getByRole('button', { name: t.learnSuggest }).click();
    await expect(mate.getByText(fill(t.learnYouSuggested, { name: t['learn_offer-link'] }))).toBeVisible();

    await page.goto('/today');
    const row = fill(t.learnRowSuggested, { name: 'Learn-Owner', lesson: t['learn_offer-link'] });
    await expect(page.getByText(row)).toBeVisible();
    await page.goto('/learn');
    await expect(page.getByRole('heading', { name: t.learnSuggested })).toBeVisible();
    await expect(page.locator('.learn-name')).toHaveText(t['learn_offer-link']);
    await screen('learn-suggested');

    await mate
      .getByRole('button', { name: fill(t.learnTakeBackOne, { name: t['learn_offer-link'] }) })
      .click();
    await expect(mate.getByRole('button', { name: /./ }).filter({ hasText: t.learnTakeBack })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: t.learnSuggested })).toHaveCount(0);

    // An agent has no way to the lessons of others.
    await expect(page.getByRole('link', { name: t.learnTeam })).toHaveCount(0);
    problems.length = 0;
    await page.goto('/learn/team');
    await expect(page.getByText(t.denied)).toBeVisible();
    expect(problems.filter((one) => !one.includes('403'))).toEqual([]);
  });

  test(`LEARN-20 · a quick question comes back days later and can be stopped in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(150_000);
    const { page, id, post, problems, writes, screen } = await newcomer(browser, info, look);
    await post('/api/learning', { action: 'mark', mark: 'welcome' }, id);
    await post('/api/learning', { action: 'finish', lesson: 'private-note' }, id);
    const question = page.getByRole('region', { name: t.learnRecall });
    await page.goto('/today');
    await expect(page.getByRole('heading', { name: t.today, level: 1 })).toBeVisible();
    await expect(question).toHaveCount(0);

    // Four days later.
    await page.route('**/api/workspace', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const answer = await route.fetch({ timeout: 30_000 });
      const held = await answer.json();
      const then = new Date(Date.now() - 4 * 86_400_000).toISOString();
      for (const one of held.learning.done) one.finished_at = then;
      await route.fulfill({ response: answer, json: held });
    });
    await page.goto('/today');
    await expect(question).toBeVisible();
    await screen('recall');
    writes.length = 0;
    // A wrong answer gets words, and nothing of it leaves the page.
    await question.locator('.player-answers > button').nth(0).click();
    await question.locator('.player-answers > button').nth(1).click();
    await expect(question.getByRole('button', { name: t.learnRecallDone, exact: true })).toBeVisible();
    expect(writes.filter((one) => one.includes('learning'))).toEqual([]);
    await question.getByRole('button', { name: t.learnRecallDone, exact: true }).click();
    // The next question about it waits for two weeks.
    await expect(question).toHaveCount(0);

    await page.goto('/learn');
    const asks = page.getByRole('checkbox', { name: t.learnRecallOn });
    await expect(asks).toBeChecked();
    await asks.click();
    await expect(asks).not.toBeChecked();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    expect(problems).toEqual([]);
  });

  test(`LEARN-24 · a new right brings its lesson as new in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(150_000);
    const { page, owner, member, id, problems } = await newcomer(browser, info, look);
    // Whoever leaves the welcome has seen the lessons of that day.
    await page.getByRole('button', { name: t.welcomeSkip }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const fresh = page.getByRole('heading', { name: t.learnFresh });
    await page.goto('/learn');
    await expect(page.getByRole('heading', { name: t.learn, level: 1 })).toBeVisible();
    await expect(fresh).toHaveCount(0);
    const permissions = ['verify_payments'];
    await owner.post('/api/workspace', { action: 'member', member, permissions }, id);
    await page.goto('/today');
    const row = fill(t.learnRowFresh, { lesson: t.learn_refund });
    const other = fill(t.learnRowFresh, { lesson: t['learn_confirm-payments'] });
    await expect(page.getByText(row).or(page.getByText(other))).toBeVisible();
    await page.getByText(row).or(page.getByText(other)).click();
    await expect(fresh).toBeVisible();
    await expect(page.getByRole('link', { name: t['learn_confirm-payments'] }).first()).toBeVisible();
    // They were seen, so the next visit does not call them new.
    await page.goto('/today');
    await expect(page.getByRole('heading', { name: t.today, level: 1 })).toBeVisible();
    await page.goto('/learn');
    await expect(page.getByRole('heading', { name: t.learn, level: 1 })).toBeVisible();
    await expect(fresh).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  for (const role of ['finance', 'manager', 'admin'] as const)
    test(`LEARN-21 · somebody new with the role ${role} gets a welcome and a path of their own in ${locale}, ${theme} theme`, async ({
      browser,
    }, info) => {
      test.setTimeout(150_000);
      const { page, problems, screen } = await newcomer(browser, info, look, { role });
      const welcome = page.getByRole('dialog');
      await next(page, t).click();
      await expect(welcome.getByRole('heading', { name: t[`welcomeRole_${role}`] })).toBeFocused();
      await screen(`welcome-${role}`);
      await next(page, t).click();
      const trial = role === 'finance' ? t.welcomeTryMoney : t.welcomeTry;
      await expect(welcome.getByRole('heading', { name: trial })).toBeFocused();
      await screen(`welcome-${role}-try`);
      await page.getByRole('button', { name: t.learnPassTry }).click();
      await expect(welcome.getByRole('heading', { name: t.welcomeDevice })).toBeVisible();
      // Whoever has no chats gets no notices either.
      await expect(welcome.getByRole('heading', { name: t.welcomeNotices })).toHaveCount(
        role === 'finance' ? 0 : 1,
      );
      await next(page, t).click();
      const count = await welcome.locator('.welcome-lessons li').count();
      expect(count).toBeGreaterThanOrEqual(3);
      expect(count).toBeLessThanOrEqual(5);
      await screen(`welcome-${role}-lessons`);
      await welcome.getByRole('button', { name: t.welcomeLater }).click();
      await expect(welcome).toHaveCount(0);
      await page.goto('/learn');
      await screen(`learn-${role}`);
      await expect(page.getByRole('link', { name: t.learnTeam })).toHaveCount(role === 'finance' ? 0 : 1);
      expect(problems).toEqual([]);
    });
}
