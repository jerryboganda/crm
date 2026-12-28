import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { draftOf, type FakeAi, fakeAi, noFindings, perfect } from './fake-ai';
import { asOwner, takesTurns } from './people';
import { checkScreen } from './screens';
import { calibrate } from '../src/ai/calibration';
import { checkReply } from '../src/ai/checks';
import { runJobs } from '../src/jobs';

// Labels belong to every client, and the queue on PostgreSQL is shared between specs.
takesTurns(test);

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

// The PostgreSQL server leaves background work to the specs, and these two need a server that does it.
const background = !process.env.CRM_TEST_OWNER_URL;

/** Does the queued AI work beside the page until it is stopped. */
function worker() {
  let on = true;
  const done = (async () => {
    while (on) {
      await runJobs({ 'ai.calibrate': calibrate, 'reply.check': checkReply });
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

/** Half a second of silence, small enough to upload and real enough to play. */
function silence() {
  const samples = 4000;
  const bytes = Buffer.alloc(44 + samples);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(36 + samples, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24);
  bytes.writeUInt32LE(8000, 28);
  bytes.writeUInt16LE(1, 32);
  bytes.writeUInt16LE(8, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(samples, 40);
  return bytes.fill(128, 44);
}

async function visit(page: Page, info: TestInfo, locale: 'en' | 'ar', theme: 'light' | 'dark') {
  const t = locale === 'en' ? en : ar;
  const problems: string[] = [];
  const log: string[] = [];
  // A refused request is part of what these screens have to show, so the browser's own note about it is no fault.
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
  const { user } = await post('/api/auth/sign-up/email', {
    email: `ai-${crypto.randomUUID()}@example.test`,
    name: 'Mona Owner',
    password: 'ai-screen-only-password',
  });
  workspace = (
    await post('/api/workspace', {
      action: 'create',
      name: 'Language house',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'education',
    })
  ).id;
  await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  const button = (name: string, within: Page | Locator = page) =>
    within.getByRole('button', { name, exact: true });
  const summary = (name: string, within: Page | Locator = page) =>
    within.locator('summary').getByText(name, { exact: true });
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
  const inbox = async () =>
    (await (await page.request.get('/api/inbox?queue=all', { headers: { 'x-workspace': workspace } })).json())
      .rows[0].conversation as string;
  return {
    t,
    user,
    post,
    button,
    summary,
    sees,
    press,
    inbox,
    read: async (path: string) =>
      (await page.request.get(path, { headers: { 'x-workspace': workspace } })).json(),
    async upload(conversation: string) {
      const answer = await page.request.post('/api/attachments', {
        headers: {
          origin,
          'x-workspace': workspace,
          'x-conversation': conversation,
          'x-file-name': 'note.wav',
          'x-voice': '1',
        },
        data: silence(),
      });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return (await answer.json()).id as string;
    },
    say: async (conversation: string, text: string, files: string[] = []) => {
      const { latest } = await (
        await page.request.get(`/api/conversations/${conversation}`, {
          headers: { 'x-workspace': workspace },
        })
      ).json();
      return post('/api/workspace', {
        action: 'reply',
        conversation,
        text,
        lastMessage: latest,
        request: crypto.randomUUID(),
        private: false,
        offers: [],
        files,
      });
    },
    screen: (name: string) => checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`)),
    finish() {
      writeFileSync(info.outputPath(`clicks-${locale}.txt`), log.join('\n'));
      expect(problems).toEqual([]);
    },
  };
}

const connected = (service: FakeAi, purpose: 'text' | 'speech' = 'text') => ({
  action: 'connect',
  purpose,
  provider: 'compatible',
  endpoint: service.address,
  key: service.key,
  model: purpose === 'speech' ? 'hear-transcribe' : 'steady-1',
  agreed: true,
});
const uses = {
  action: 'save',
  drafts: true,
  voice: true,
  checks: 'silent',
  arabic: 'egyptian',
  textCap: 1_000_000,
  speechMinutes: 60,
};

for (const [locale, theme] of languages) {
  test(`0.09 and 4.01 · an owner connects a service and approves answers in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.skip(!background, 'needs a server with its own worker');
    test.setTimeout(180_000);
    const service = await fakeAi();
    const crm = await visit(page, info, locale, theme);
    const { t, button, summary, sees, press } = crm;

    await page.goto('/settings/ai');
    await sees(t.aiNone);
    const text = page.getByRole('region', { name: t.aiText, exact: true });
    await crm.screen('ai-start');
    await text.getByRole('combobox', { name: t.aiProvider }).selectOption('nvidia');
    await sees(t.aiNvidiaHelp, text);
    await text.getByRole('combobox', { name: t.aiProvider }).selectOption('openrouter');
    await expect(button(t.aiOpenRouterButton, text)).toBeVisible();
    await text.getByRole('combobox', { name: t.aiProvider }).selectOption('compatible');
    await text.locator('input[type=url]').fill(service.address);
    await text.locator('input[type=password]').fill('a-wrong-key');
    await press(button(t.aiFindModels, text), () => sees(t.aiKey));
    await text.locator('input[type=password]').fill(service.key);
    await press(button(t.aiFindModels, text), () =>
      expect(text.getByRole('combobox', { name: t.aiModelField })).toHaveValue('steady-1'),
    );
    await press(summary(t.aiPrices, text), () => expect(text.getByLabel(t.aiInputPrice)).toBeVisible());
    await text.getByLabel(t.aiInputPrice).fill('2');
    await text.getByLabel(t.aiOutputPrice).fill('10');
    await text.getByLabel(t.aiAgreement).check();
    await crm.screen('ai-connect');
    await press(button(t.aiConnectNow, text), () => sees(t.aiConnected));
    await expect(text).not.toContainText(service.key);
    await sees(t.aiIdle);

    await crm.post('/api/ai', connected(service, 'speech'));
    await page.reload();
    const draftFeature = page.getByLabel(t.aiFeatDraftReply).first();
    await draftFeature.click();
    await expect(draftFeature).toBeChecked();
    const voiceFeature = page.getByLabel(t.aiFeatTranscribe).first();
    await voiceFeature.click();
    await expect(voiceFeature).toBeChecked();
    const checkReply = page.getByLabel(t.aiCheckReply, { exact: false }).first();
    await checkReply.click();
    await expect(checkReply).toBeChecked();
    const checkMode = page.getByLabel(`${t.aiCheckMode}: ${t.aiCheckReply}`, { exact: true });
    await checkMode.selectOption('on');
    await sees(t.aiNotMeasured);
    await page.getByLabel(t.aiSpeechCap).fill('90');
    await press(button(t.aiSaveLimits), () => sees(t.aiRunning));
    await crm.screen('ai-running');
    await press(button(t.pauseAll), () => sees(t.aiStopped));
    await press(button(t.resume), () => sees(t.aiRunning));
    const speech = page.getByRole('region', { name: t.aiSpeech, exact: true });
    await press(button(`${t.disconnect}: ${t.aiSpeech}`, speech), () => sees(t.aiDisconnectConfirm));
    await press(button(t.disconnect, page.getByRole('dialog')), () =>
      expect(button(`${t.disconnect}: ${t.aiSpeech}`)).toHaveCount(0),
    );

    await page.goto('/settings/answers');
    await sees(t.answersEmpty);
    await page.getByLabel(t.answerTitle).fill('Can I get my money back?');
    await page.getByLabel(t.answerBody).fill('Yes, before the first class.');
    // The next answer is begun while the rest of the app still catches up, and nothing typed is lost.
    let caughtUp = () => {};
    const slow = new Promise<void>((done) => (caughtUp = done));
    let held = 0;
    await page.route('**/api/workspace*', async (route) => {
      if (route.request().method() === 'GET') {
        held += 1;
        await slow;
      }
      await route.fallback();
    });
    await press(button(t.saveAnswer), () => sees('Yes, before the first class.'));
    const add = page.locator('details').filter({ has: summary(t.addAnswer) });
    await press(summary(t.addAnswer), () => expect(add.getByLabel(t.answerKind)).toBeVisible());
    await add.getByLabel(t.answerKind).selectOption('policy');
    await add.getByLabel(t.answerTitle).fill('Certificates');
    await expect.poll(() => held).toBeGreaterThan(0);
    caughtUp();
    await sees(t.saved);
    await page.unrouteAll({ behavior: 'wait' });
    await expect(add.getByLabel(t.answerTitle)).toHaveValue('Certificates');
    await add.getByLabel(t.answerBody).fill('We post them after the final class.');
    await button(t.approvalMore, add).click();
    await add.getByLabel(t.answerUntil).fill('2020-01-01T10:00');
    await press(button(t.saveAnswer, add), () => sees('We post them after the final class.'));
    const paper = page.locator('.lines > li').filter({ hasText: 'Certificates' });
    await expect(paper.locator('.state.is-bad')).toBeVisible();
    await press(paper.locator('summary'), () => expect(paper.getByLabel(t.answerUntil)).toBeVisible());
    await paper.getByLabel(t.answerUntil).fill('2040-01-01T10:00');
    await press(button(t.saveAnswer, paper), () => expect(paper.locator('.state.is-bad')).toHaveCount(0));
    await crm.screen('answers');
    await paper.locator('summary').click();
    await press(button(t.answerRetire, paper), () => sees(t.answerRetireConfirm));
    await press(button(t.answerRetire, page.getByRole('dialog')), () => expect(paper).toHaveCount(0));

    service.reply = ({ prompt }) =>
      prompt.startsWith('Facts') ? noFindings : draftOf('Hello', [], 'policy');
    await page.goto('/settings/accuracy');
    await sees(t.accuracyNever);
    await press(button(t.accuracyRun), () =>
      expect(page.locator('.flow-state').getByRole('meter')).toBeVisible(),
    );
    await expect(page.getByRole('heading', { name: t.accuracyFailed })).toBeVisible({ timeout: 60_000 });
    await press(page.locator('summary'), () => sees(fill(t.accuracyExpected, { names: '' }).trim()));
    await crm.screen('accuracy');
    crm.finish();
    await service.stop();
  });

  test(`4.01 to 4.08 · a suggestion, a voice note and a wrong price are handled in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.skip(!background, 'needs a server with its own worker');
    test.setTimeout(180_000);
    const service = await fakeAi();
    const crm = await visit(page, info, locale, theme);
    const { t, button, summary, sees, press } = crm;
    await crm.post('/api/ai', connected(service));
    await crm.post('/api/ai', connected(service, 'speech'));
    await crm.post('/api/ai', uses);
    await crm.post('/api/workspace', {
      action: 'product',
      name: 'Speaking Plus',
      sku: 'SPEAK',
      amount: 10000,
      inclusions: ['Three mock tests'],
    });
    await crm.post('/api/answers', {
      action: 'save',
      kind: 'faq',
      title: 'When do classes start?',
      body: 'Every Saturday.',
      validUntil: null,
    });
    const chat = await crm.inbox();

    // A suggestion: sources, another language, a failure, and one that starts the reply.
    let hold = () => {};
    service.reply = async ({ prompt }) => {
      const { offers, approved_answers: answers } = JSON.parse(prompt.split('\n')[1]);
      const offer = offers.find((one: any) => one.name === 'Speaking Plus');
      await new Promise<void>((resolve) => (hold = resolve));
      return draftOf(`Speaking Plus is ${offer.price}. Classes are every Saturday.`, [answers[0].id]);
    };
    await page.goto(`/inbox/${chat}`);
    const reply = page.getByRole('textbox', { name: t.compose });
    await press(button(t.suggestReply), () => sees(t.suggestWorking));
    await reply.fill('Hello.');
    await expect.poll(() => service.asked.length).toBe(1);
    hold();
    const panel = page.getByRole('region', { name: t.suggestTitle });
    await sees(/Speaking Plus is .*100/, panel);
    await expect(panel.locator('.history li')).toHaveCount(2);
    await crm.screen('suggestion');
    const other = (await button(t.suggestInArabic, panel).count()) ? t.suggestInArabic : t.suggestInEnglish;
    await press(button(other, panel), () => expect.poll(() => service.asked.length).toBe(2));
    hold();
    await sees(/Speaking Plus is .*100/, panel);
    service.status = 429;
    await press(button(t.suggestAgain, panel), () => sees(t.aiBusy, panel));
    service.status = 0;
    await press(button(t.retry, panel), () => expect.poll(() => service.asked.length).toBe(3));
    hold();
    await press(button(t.suggestDiscard, panel), () => expect(panel).toHaveCount(0));
    await expect(reply).toHaveValue('Hello.');
    await button(t.suggestReply).click();
    await expect.poll(() => service.asked.length).toBe(4);
    hold();
    await sees(/Speaking Plus is/, panel);
    // A suggestion is for the customer, so a private note does not offer it. It waits beside the reply.
    await page.getByRole('checkbox', { name: t.note }).check();
    await expect(page.getByRole('textbox', { name: t.note })).toHaveValue('');
    await expect(panel).toHaveCount(0);
    await expect(button(t.suggestReply)).toHaveCount(0);
    await page.getByRole('checkbox', { name: t.note }).uncheck();
    await press(button(t.suggestUse, panel), () => expect(reply).toBeFocused());
    await expect(reply).toHaveValue(/^Hello\.\n\nSpeaking Plus is/);
    service.reply = () => noFindings;
    await press(button(t.send), () => expect(reply).toHaveValue(''));
    await sees(t.aiDraftEdited, page.locator('.timeline'));

    // A voice note turns into words, and somebody corrects them.
    service.heard = 'Speaking Plus is £70 for you.';
    const note = await crm.upload(chat);
    await crm.say(chat, '', [note]);
    const words = page.locator('.words');
    await sees('Speaking Plus is £70 for you.', words);
    await sees(t.wordsMachine, words);
    await crm.screen('transcript');

    // The review page finds the wrong price in the note, and one in writing.
    await crm.say(chat, 'Speaking Plus is £80.');
    await expect
      .poll(async () => (await crm.read('/api/reviews?state=open')).rows.length, { timeout: 20_000 })
      .toBe(2);
    await page.goto('/today');
    await press(page.getByRole('link', { name: t.reviewTitle }), () =>
      expect(page.getByRole('heading', { name: t.reviewTitle, level: 1 })).toBeVisible(),
    );
    await sees(t.reviewTrial);
    await sees(t.qualityNone);
    await crm.screen('review-open');
    const spoken = page.locator('.verdict').filter({ has: page.locator('audio') });
    await sees(t.findingListen, spoken);
    await expect(button(t.findingConfirm, spoken)).toBeDisabled();
    await press(summary(t.wordsCorrect, spoken), () => expect(spoken.getByLabel(t.wordsField)).toBeVisible());
    await spoken.getByLabel(t.wordsField).fill('Speaking Plus is £100 for you.');
    // The reply is checked again in the background before it leaves the list.
    await press(button(t.wordsSave, spoken), () => expect(spoken).toHaveCount(0, { timeout: 10_000 }));

    const written = page.locator('.verdict').filter({ hasText: 'Speaking Plus is £80.' });
    await expect(written.locator('mark').first()).toHaveText('£80');
    await written.getByLabel(t.findingWhy).first().fill('The list says otherwise');
    await press(button(t.findingConfirm, written), () => sees(t.reviewSettled));
    await sees(t.reviewNoneOpen);
    await press(button(t.reviewDecided), () => expect(written).toBeVisible());
    await crm.screen('review-decided');
    await written.locator('summary').getByText(t.findingReopen).click();
    await written.getByLabel(t.findingWhy).first().fill('I misread the list');
    await press(button(t.reviewReopenWhy, written), () => expect(written).toHaveCount(0));
    await press(button(`${t.reviewOpen} (${new Intl.NumberFormat(locale).format(1)})`), () =>
      expect(written).toBeVisible(),
    );
    await written.getByLabel(t.findingWhy).first().fill('This customer has an old promise');
    await press(button(t.findingDismiss, written), () => expect(written).toHaveCount(0));

    await press(button(t.reviewUnread), () => expect(page.locator('.verdict').first()).toBeVisible());
    const unread = page.locator('.verdict');
    const before = await unread.count();
    // What the suggestion was made from, and how long both parts of it took.
    const suggested = unread.filter({ hasText: 'Hello.' });
    await press(summary(t.reviewDraftSources, suggested), () =>
      sees(new RegExp(fill(t.suggestTimes, { lookup: '.+', total: '.+' })), suggested),
    );
    await crm.screen('review-sources');
    await press(summary(t.reviewReport, unread.first()), () =>
      expect(unread.first().getByLabel(t.reviewExcerpt)).toBeVisible(),
    );
    const first = unread.first();
    // This business has no guide, so there is nothing a reply could break.
    await expect(
      first.getByLabel(t.reviewCategory).getByRole('option', { name: t.catGuide, includeHidden: true }),
    ).toHaveCount(0);
    await first.getByLabel(t.reviewExcerpt).fill('words nobody wrote');
    await first.getByLabel(t.findingFix).fill('Classes start on Sunday');
    await first.getByLabel(t.findingWhy).fill('The timetable changed');
    await press(button(t.reviewSaveReport, first), () => sees(t.notInReply));
    await crm.screen('review-report');
    await first.getByLabel(t.reviewExcerpt).fill('Speaking Plus');
    await press(button(t.reviewSaveReport, first), () => expect(unread).toHaveCount(before - 1));
    if (before > 1) {
      await unread.first().getByLabel(t.reviewClearWhy).fill('It says what the list says');
      await press(button(t.reviewClear, unread.first()), () => expect(unread).toHaveCount(before - 2));
    }
    await page.getByLabel(t.reviewStaff).selectOption({ label: 'Mona Owner' });
    await button(t.reviewDecided).click();
    await page.getByLabel(t.reviewCategory).selectOption('promise');
    await sees(t.reviewNoneHere);
    await page.getByLabel(t.reviewCategory).selectOption('');
    await press(page.getByRole('link', { name: t.reviewSeeMessage }).first(), () =>
      expect(page.locator('.message.is-sought')).toBeInViewport(),
    );

    // The person's own ranking of this chat, and the queue that explains itself.
    const rank = page.getByRole('region', { name: t.leadTitle, exact: true });
    await press(summary(t.leadChange, rank), () => expect(rank.getByRole('combobox')).toBeVisible());
    await rank.getByRole('combobox').selectOption('high');
    await rank.getByLabel(t.leadWhy).fill('Her brother is a student');
    await press(button(t.leadSave, rank), () => sees('Her brother is a student', rank));
    await crm.screen('lead');
    await page.locator('.inbox-list').locator('summary').filter({ hasText: t.filters }).click();
    await page.getByRole('combobox', { name: t.queue }).selectOption('leads');
    await sees(/Her brother is a student/, page.locator('.why'));
    await crm.screen('likely-buyers');
    await rank.locator('summary').click();
    await press(button(t.leadAuto, rank), () => expect(rank).not.toContainText('Her brother'));
    crm.finish();
    await service.stop();
  });

  test(`4.07 and 4.10 · labelled answers let checks count, and staff see the correction in ${locale}`, async ({
    page,
  }, info) => {
    // Only the database owner can appoint an operator, and an embedded server's database is out of reach from here.
    test.skip(!process.env.CRM_TEST_OWNER_URL, 'needs PostgreSQL');
    test.setTimeout(240_000);
    const service = await fakeAi();
    const crm = await visit(page, info, locale, theme);
    const { t, button, sees, press } = crm;
    const stop = worker();
    try {
      await asOwner('insert into operators (user_id) values ($1)', [crm.user.id]);
      await page.goto('/operator');
      await press(page.getByRole('link', { name: t.examplesTitle }), () => sees(t.examplesHelp));
      await expect(page.locator('article').first()).toBeVisible();
      await page.locator('article summary').first().click();
      await crm.screen('examples');
      await press(button(t.exampleConfirm), () => expect(button(t.exampleConfirm)).toBeEnabled());
      for (const example of await crm.read('/api/operator/examples'))
        await crm.post('/api/operator/examples', {
          action: 'label',
          example: example.id,
          errors: example.proposed.map((name: string) => name.split('|')[0]),
        });
      await page.reload();
      await sees(t.examplesFinished);

      await crm.post('/api/ai', connected(service));
      perfect(service);
      await page.goto('/settings/accuracy');
      await button(t.accuracyRun).click();
      await expect(page.getByRole('heading', { name: t.accuracyPassed })).toBeVisible({ timeout: 90_000 });
      await crm.screen('accuracy-passed');
      await crm.post('/api/ai', { ...uses, voice: false, checks: 'on' });
      service.reply = () => noFindings;
      await crm.post('/api/workspace', {
        action: 'product',
        name: 'Speaking Plus',
        sku: 'SPEAK',
        amount: 10000,
      });
      const chat = await crm.inbox();
      await crm.say(chat, 'Speaking Plus is £80.');
      await expect
        .poll(async () => (await crm.read('/api/reviews?state=open')).rows.length, { timeout: 20_000 })
        .toBe(1);
      await page.goto('/review');
      const written = page.locator('.verdict');
      await written.getByLabel(t.findingWhy).first().fill('The list says otherwise');
      await press(button(t.findingConfirm, written), () => expect(written).toHaveCount(0));
      await expect(page.locator('.figure')).toBeVisible();
      await page.goto(`/inbox/${chat}`);
      await sees(t.correctedTitle);
      await crm.screen('corrected');
      await press(page.locator('.corrected').getByRole('link'), () =>
        expect(page).toHaveURL(/review\?message=/),
      );
      await expect(written).toHaveCount(1);
      crm.finish();
    } finally {
      await stop();
      await asOwner('delete from ai_labels');
      await service.stop();
    }
  });
}
