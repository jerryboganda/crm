import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { runTests } from '../src/ai/agent-tests';
import { runJobs } from '../src/jobs';
import { type FakeAi, fakeAi } from './fake-ai';
import { goodTurn } from './good-agent';
import { asOwner, takesTurns } from './people';
import { checkScreen } from './screens';

takesTurns(test);

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

/** The PostgreSQL test server runs no worker, so this process does its work there. */
function worker() {
  let on = !!process.env.CRM_TEST_OWNER_URL;
  const done = (async () => {
    while (on) {
      await runJobs({ 'agent.test': runTests });
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  })();
  return () => {
    on = false;
    return done;
  };
}

const languages = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;

/** A new shop with its owner signed in, and the calls that set a scene faster than clicking does. */
async function visit(page: Page, info: TestInfo, locale: 'en' | 'ar', theme: 'light' | 'dark') {
  const t = locale === 'en' ? en : ar;
  const problems: string[] = [];
  const log: string[] = [];
  page.on(
    'console',
    (message) =>
      message.type() === 'error' &&
      !message.text().startsWith('Failed to load resource') &&
      problems.push(message.text()),
  );
  page.on('pageerror', (error) => problems.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
  const origin = new URL(info.project.use.baseURL!).origin;
  let workspace = '';
  const post = async (path: string, data: object) => {
    const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
    expect(answer.ok(), await answer.text()).toBeTruthy();
    return answer.json();
  };
  const read = async (path: string) =>
    (await page.request.get(path, { headers: { 'x-workspace': workspace }, timeout: 30_000 })).json();
  const { user } = await post('/api/auth/sign-up/email', {
    email: `test-${crypto.randomUUID()}@example.test`,
    name: 'Lina Owner',
    password: 'agent-test-screen-only-password',
  });
  workspace = (
    await post('/api/workspace', {
      action: 'create',
      name: 'Corner Bikes',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    })
  ).id;
  await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  const button = (name: string, within: Page | Locator = page) =>
    within.getByRole('button', { name, exact: true });
  const summary = (name: string, within: Page | Locator = page) =>
    within.locator('summary').getByText(name, { exact: true });
  // A label also holds its hint and what is typed in a larger box, so the start of it has to do.
  const field = (name: string, within: Page | Locator = page) =>
    within.getByLabel(new RegExp(`^${name.replace(/[?.()]/g, '\\$&')}`));
  const sees = (text: string | RegExp, within: Page | Locator = page) =>
    expect(within.getByText(text).first()).toBeVisible({ timeout: 15_000 });
  const press = async (target: Locator, outcome: () => Promise<unknown>) => {
    const name = await target.evaluate((element) =>
      (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 70),
    );
    await target.click();
    await outcome();
    log.push(`${new URL(page.url()).pathname.replace(/[a-f0-9-]{36}/, ':id')} | ${name}`);
  };
  return {
    ...{ t, user, workspace, post, read, button, summary, field, sees, press },
    /** Presses the button of the question that the page asks before it goes on. */
    agree: (name: string, outcome: () => Promise<unknown>) =>
      press(button(name, page.getByRole('dialog')), outcome),
    connect: (service: FakeAi) =>
      post('/api/ai', {
        action: 'connect',
        purpose: 'text',
        provider: 'compatible',
        endpoint: service.address,
        key: service.key,
        model: 'steady-1',
        agreed: true,
      }),
    /** Each screen in both themes, because the languages lay it out differently. */
    async screen(name: string) {
      for (const colorScheme of [theme === 'light' ? 'dark' : 'light', theme] as const) {
        await page.emulateMedia({ reducedMotion: 'reduce', colorScheme });
        await checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}-${colorScheme}.png`));
      }
    },
    finish() {
      writeFileSync(info.outputPath(`clicks-${locale}.txt`), log.join('\n'));
      expect(problems).toEqual([]);
    },
  };
}

const words = {
  ...{ nameEn: 'Robin', nameAr: 'روبن', roleEn: 'bike advisor', roleAr: 'مستشار الدراجات' },
  ...{ brandEn: 'Corner Bikes', brandAr: 'دراجات الركن', tone: 'Friendly and short.' },
  ...{ greetingEn: '', greetingAr: '', identityEn: '', identityAr: '' },
  ...{ language: null, dialect: 'gulf' },
};

for (const [locale, theme] of languages)
  test(`PH-Q2 and PH-Q3 · an owner tests the agent, reads what is left and writes a conversation in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(240_000);
    const service = await fakeAi();
    service.reply = goodTurn;
    const crm = await visit(page, info, locale, theme);
    const { t, button, summary, field, sees, press } = crm;
    const heading = (name: string | RegExp) =>
      expect(page.getByRole('heading', { name }).first()).toBeVisible({ timeout: 90_000 });
    const number = new Intl.NumberFormat(locale);
    const finish = worker();
    try {
      // Without anything to test, the page says what is missing and where to make it.
      await page.goto('/settings');
      await press(page.getByRole('link', { name: t.agentTestTitle, exact: true }), () =>
        sees(t.testNeverHelp),
      );
      for (const label of [t.testNeedsModel, t.testNeedsProfile, t.testNeedsTopic, t.testNeedsAnswer])
        await sees(label);
      await expect(button(t.testStart)).toHaveCount(0);
      await crm.screen('test-missing');

      await crm.connect(service);
      await crm.post('/api/ai/profile', { action: 'publish', channel: null, seen: null, words });
      const topic = { action: 'topic', about: 'Anything about bikes', sells: true, route: 'agent' };
      await crm.post('/api/ai/topics', { ...topic, nameEn: 'Bikes', nameAr: 'الدراجات' });
      await crm.post('/api/answers', {
        ...{ action: 'save', kind: 'faq', title: 'Opening hours' },
        body: 'We are open from nine to five on weekdays.',
      });
      await crm.post('/api/workspace', {
        ...{ action: 'product', name: 'Road bike', sku: 'ROAD', amount: 40000, currency: 'GBP' },
        needsDispatch: false,
      });
      await page.goto('/settings/agent-tests');
      await press(button(t.testStart), () => heading(new RegExp(t.testBusy.split('{')[0])));
      await expect(button(t.testStart)).toHaveCount(0);
      await heading(new RegExp(t.testUnread.split('{')[0]));
      const read = page.getByRole('region', { name: new RegExp(t.testToRead.split('{')[0]) });
      await expect(read.getByRole('listitem').first()).toBeVisible();
      await crm.screen('test-to-read');

      // One by keyboard, one as wrong, and the rest the quick way.
      const right = read.getByRole('button', { name: new RegExp(`^${t.judgeRight}`) });
      const left = await right.count();
      await right.first().focus();
      await page.keyboard.press('Enter');
      await expect(right).toHaveCount(left - 1);
      await press(read.locator('summary').first(), () =>
        expect(field(t.testWhy, read).first()).toBeVisible(),
      );
      await field(t.testWhy, read).first().fill('Too cold a welcome');
      await crm.screen('test-wrong-form');
      await press(button(t.judgeSave, read).first(), () => sees('Too cold a welcome'));
      const { runs, shown } = await crm.read('/api/ai/tests');
      for (const { slot, verdict } of shown.results)
        if (!verdict)
          await crm.post('/api/ai/tests', { action: 'judge', run: runs[0].id, slot, right: true });
      await page.reload();
      const { runs: settled } = await crm.read('/api/ai/tests');
      expect(settled[0]).toMatchObject({ failure: null, passed: true, wrong: 1 });
      await heading(t.testPassed);
      await page.locator('summary').filter({ hasText: t.testNeeds }).first().click();
      await crm.screen('test-result');

      // What the next person gets stands under the conversation: the case, and the summary.
      const all = page.getByRole('region', { name: t.testAll, exact: true });
      await press(all.locator('summary').filter({ hasText: t.testHandover }), () =>
        sees(new RegExp(t.testCaseComplaint), all),
      );
      const asks = all.getByRole('listitem').filter({ hasText: 'I want to talk to a person' });
      await press(summary(t.testSummary, asks), () => sees(t.testSummaryAsked, asks));
      await press(all.locator('summary').filter({ hasText: t.testFollowup }), () =>
        sees(t.testPlanEnded, all),
      );
      await crm.screen('test-passed-on');

      // The business writes one in its own words, and the page says that a new test is due.
      const cases = page.getByRole('region', { name: t.testCases, exact: true });
      const first = fill(t.testNumber, { number: number.format(1) });
      await cases.locator('summary').first().click();
      await press(button(`${t.testEdit}. ${first}`), () => expect(field(t.testSays, cases)).toBeFocused());
      await field(t.testSays, cases).fill('Hi, do you mend old bikes?');
      await press(button(t.testAddMessage, cases), () => expect(field(t.testSays, cases)).toHaveCount(2));
      await field(t.testSays, cases).last().fill('And how long does it take?');
      await field(t.testExpects, cases).last().selectOption({ label: t.expectAny });
      await crm.screen('test-edit');
      await press(button(t.testKeep, cases), () => sees('Hi, do you mend old bikes?', cases));
      await sees(t.testOwn, cases);
      await sees(new RegExp(t.testChangedCases));
      await press(button(`${t.testReset}. ${first}`), () => sees(t.testResetHelp));
      await crm.agree(t.testReset, () =>
        expect(cases.getByText('Hi, do you mend old bikes?')).toHaveCount(0),
      );

      // Another run can be stopped, and the one before it can still be read.
      service.reply = async (asked) => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return goodTurn(asked);
      };
      await press(button(t.testAgain), () => expect(button(t.testStop)).toBeVisible());
      await press(button(t.testStop), () => heading(t.testStopped));
      const earlier = page.getByRole('region', { name: t.testEarlier, exact: true });
      const show = earlier.getByRole('button', { name: new RegExp(`^${t.testShow}`) });
      await press(show.first(), () => sees('Too cold a welcome', earlier));

      // A profile that was tested is not replaced without a word about what that costs.
      await page.goto('/settings/agent');
      await expect(
        page.getByRole('region', { name: t.topicsTitle }).getByRole('link', { name: t.topicTestLink }),
      ).toBeVisible();
      await field(t.agentTone).fill('Short.');
      await press(button(t.agentPublish), () => sees(t.agentPublishTestedHelp));
      await crm.agree(t.agentPublish, () => sees(t.agentPublished));

      // One that was played to its end waits for its reader, also after a later one was stopped.
      service.reply = goodTurn;
      await page.goto('/settings/agent-tests');
      await press(button(t.testAgain), () => heading(new RegExp(t.testUnread.split('{')[0])));
      await crm.post('/api/ai/tests', { action: 'start' });
      const { runs: open } = await crm.read('/api/ai/tests');
      await crm.post('/api/ai/tests', { action: 'stop', run: open[0].id });
      await page.reload();
      await heading(t.testStopped);
      const rest = earlier.getByRole('button', { name: new RegExp(`^${t.judgeRight}`) });
      await press(show.first(), () => expect(rest.first()).toBeVisible());
      const unread = await rest.count();
      await press(rest.first(), () => expect(rest).toHaveCount(unread - 1));

      // An embedded server's database is out of reach from here.
      if (process.env.CRM_TEST_OWNER_URL) {
        await asOwner(
          "update memberships set role='manager',scope='teams' where workspace_id=$1 and user_id=$2",
          [crm.workspace, crm.user.id],
        );
        await page.goto('/settings/agent-tests');
        await sees(t.agentLeadOnly);
        for (const gone of [t.testStart, t.testAgain]) await expect(button(gone)).toHaveCount(0);
        await expect(page.getByRole('button', { name: new RegExp(`^${t.testEdit}\\.`) })).toHaveCount(0);
      }
      crm.finish();
    } finally {
      await finish();
      await service.stop();
    }
  });
