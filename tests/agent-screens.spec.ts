import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { fill } from '../app/fill';
import { ar, en } from '../app/language';
import { draftOf, type FakeAi, fakeAi } from './fake-ai';
import { asOwner, takesTurns } from './people';
import { checkScreen } from './screens';

takesTurns(test);

test.use({ actionTimeout: 7000 });
test.describe.configure({ mode: 'parallel' });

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
    (await page.request.get(path, { headers: { 'x-workspace': workspace } })).json();
  const { user } = await post('/api/auth/sign-up/email', {
    email: `agent-${crypto.randomUUID()}@example.test`,
    name: 'Lina Owner',
    password: 'agent-screen-only-password',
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
    screen: (name: string) => checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`)),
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

for (const [locale, theme] of languages) {
  test(`PH-W6 and PH-AI1 · an owner writes, tries, publishes and brings back the agent profile in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const service = await fakeAi();
    const crm = await visit(page, info, locale, theme);
    const { t, button, summary, field, sees, press } = crm;
    const who = page.getByRole('region', { name: t.agentWho, exact: true });
    const seen = (language: 'en' | 'ar', label: 'agentPreviewFirst' | 'agentPreviewAsked') =>
      page
        .locator('.stack.tight')
        .filter({ hasText: fill(t[label], { language: language === 'en' ? t.english : t.arabic }) })
        .locator('.bubble')
        .last();

    await page.goto('/settings');
    await press(page.getByRole('link', { name: t.agentTitle, exact: true }), () => sees(t.modeOff));
    await sees(t.modeNeedsService);
    await sees(t.agentNothing);
    // Nobody finds a name here that they did not choose.
    for (const label of [t.stageNameEn, t.stageNameAr]) await expect(field(label, who)).toHaveValue('');
    await expect(field(t.agentBrandEn)).toHaveValue('Corner Bikes');
    await crm.screen('agent-start');

    await field(t.stageNameEn, who).fill(words.nameEn);
    await field(t.agentRoleEn).fill(words.roleEn);
    await expect(seen('en', 'agentPreviewFirst')).toHaveText(
      "Hi Mona, I'm Robin, bike advisor at Corner Bikes.",
    );
    // An unfinished profile can wait as a draft and cannot be published.
    await press(button(t.agentSaveDraft), () =>
      sees(
        t.agentDraftBy
          .split('{by}')[0]
          .replace(/[\u2066-\u2069]/g, '')
          .trim(),
      ),
    );
    await button(t.agentPublish).click();
    await expect(field(t.stageNameAr, who)).toBeFocused();
    await page.reload();
    await expect(field(t.agentRoleEn)).toHaveValue(words.roleEn);
    await field(t.stageNameAr, who).fill(words.nameAr);
    await field(t.agentRoleAr).fill(words.roleAr);
    await field(t.agentBrandAr).fill(words.brandAr);
    await field(t.agentGreetingEn).fill('Hi [[name]], welcome.');
    await sees(t.agentLabels);
    await press(button(t.agentPublish), () =>
      expect(page.getByRole('status').filter({ hasText: t.agentLabels }).first()).toBeVisible(),
    );
    await field(t.agentGreetingEn).fill('Welcome, ');
    const chips = page.getByRole('group', { name: `${t.putIn}: ${t.agentGreetingEn}` });
    await sees(t.agentNameless);
    await button(t.chipCustomer, chips).click();
    await page.keyboard.type('. I am ');
    await button(t.chipName, chips).click();
    await page.keyboard.type('.');
    await expect(field(t.agentGreetingEn)).toHaveValue('Welcome, {customer}. I am {name}.');
    await expect(seen('en', 'agentPreviewFirst')).toHaveText('Welcome, Mona. I am Robin.');
    await expect(seen('ar', 'agentPreviewFirst')).toContainText('روبن');
    await field(t.agentDialect).selectOption('gulf');
    await field(t.agentTone).fill(words.tone);
    await press(button(t.agentPublish), () => sees(t.agentPublished));
    await expect(page.locator('.toast.is-bad')).toHaveCount(0);
    const inUse = (version: number) =>
      expect(page.getByText(t.agentInUse.split('{version}')[0], { exact: false }).first()).toContainText(
        new Intl.NumberFormat(locale).format(version),
      );
    await inUse(1);

    // Only what works now is offered: off and suggestions, and nothing about answers without staff.
    await crm.connect(service);
    await page.reload();
    await expect(button(t.modeToAutomatic)).toHaveCount(0);
    await press(button(t.modeToDrafts), () => sees(t.modeDrafts));
    await press(button(t.modeToOff), () => sees(t.modeOff));
    await press(button(t.modeToDrafts), () => sees(t.modeDrafts));
    // Everything paused under AI help means that nothing is suggested, and the panel says so.
    await crm.post('/api/ai', { action: 'pause', paused: true });
    await page.reload();
    await sees(t.modeOff);
    await sees(t.modePausedHelp);
    await crm.post('/api/ai', { action: 'pause', paused: false });
    await page.reload();
    await sees(t.modeDrafts);

    service.reply = () => draftOf('We open at nine.');
    const tried = page.getByRole('region', { name: t.agentTry });
    await field(t.agentTryLanguage).selectOption('en');
    await press(tried.getByRole('button', { name: en.agentSampleB }), () =>
      expect(field(t.agentQuestion)).toHaveValue(en.agentSampleB),
    );
    await press(button(t.agentAsk), () => sees('We open at nine.', tried));
    await expect(tried.locator('.bubble')).toHaveText('Welcome. I am Robin.\n\nWe open at nine.');
    expect(service.asked.at(-1)!.system).toContain(words.tone);
    service.status = 500;
    await press(button(t.agentAsk), () => sees(t.aiUnavailable));
    service.status = 0;
    await crm.screen('agent-profile');

    await field(t.agentRoleEn).fill('repair advisor');
    await press(button(t.agentPublish), () => inUse(2));
    await press(summary(t.agentVersions), () => expect(page.locator('.lines .reply-body')).toHaveCount(2));
    const first = `${t.agentRestore}: ${fill(t.agentVersion, { version: new Intl.NumberFormat(locale).format(1) })}`;
    await press(button(first), () => sees(t.agentRestoreHelp));
    await crm.agree(t.agentRestore, () => inUse(3));
    await expect(field(t.agentRoleEn)).toHaveValue(words.roleEn);

    // A colleague saved a draft meanwhile. Their words are shown first, and mine are not lost before that.
    await field(t.agentTone).fill('My own words');
    await crm.post('/api/ai/profile', {
      action: 'save',
      channel: null,
      seen: (await crm.read('/api/ai/profile')).scopes[0].changedAt,
      words: { ...words, tone: 'Their words' },
    });
    // Pressing save is refused. The page can also have loaded the change by itself, which switches the button off.
    await button(t.agentSaveDraft)
      .click({ timeout: 2000 })
      .catch(() => expect(button(t.agentSaveDraft)).toBeDisabled());
    await sees(t.agentElsewhere);
    await expect(button(t.agentSaveDraft)).toBeDisabled();
    await expect(button(t.agentPublish)).toBeDisabled();
    await expect(field(t.agentTone)).toHaveValue('My own words');
    await press(button(t.agentTheirs), () => expect(field(t.agentTone)).toHaveValue('Their words'));
    await press(button(t.agentDiscard), () => sees(t.agentDiscardHelp));
    await crm.agree(t.agentDiscard, () => expect(button(t.agentDiscard)).toHaveCount(0));

    await page.goto('/settings/ai');
    await press(page.getByRole('link', { name: t.aiToProfile }), () => sees(t.agentWhoHelp));
    crm.finish();
    await service.stop();
  });

  test(`PH-AI1 and PH-Q1 · topics are named, handed over, read and approved in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const service = await fakeAi();
    const crm = await visit(page, info, locale, theme);
    const { t, button, summary, field, sees, press } = crm;
    await crm.connect(service);
    await crm.post('/api/workspace', { action: 'team', name: 'Lesson team', languages: [], members: [] });
    await crm.post('/api/ai/profile', { action: 'publish', channel: null, seen: null, words });
    await crm.post('/api/ai/topics', { action: 'mode', mode: 'drafts' });

    await page.goto('/settings/agent');
    const section = page.getByRole('region', { name: t.topicsTitle, exact: true });
    await sees(t.topicsEmpty, section);
    const add = section.locator('details').last();
    const name = async (english: string, arabic: string, about: string, within: Locator) => {
      await field(t.stageNameEn, within).fill(english);
      await field(t.stageNameAr, within).fill(arabic);
      await within.getByLabel(t.topicAbout).fill(about);
    };
    await press(summary(t.topicAdd, section), () => expect(add.getByLabel(t.topicAbout)).toBeVisible());
    await name('Repairs', 'التصليح', 'Prices and times of repairs', add);
    await press(button(t.topicAdd, add), () => sees(t.topicByAgent, section));
    await press(summary(t.topicAdd, section), () => expect(add.getByLabel(t.topicAbout)).toBeVisible());
    await name('repairs', 'دروس', 'Riding lessons', add);
    await add.getByLabel(t.topicRoute).selectOption('team');
    await add.locator('select[name=team]').selectOption({ label: 'Lesson team' });
    await field(t.topicHelperEn, add).fill('Lesson desk');
    await field(t.topicHelperAr, add).fill('مكتب الدروس');
    await press(button(t.topicAdd, add), () => sees(t.topicNameTaken));
    await field(t.stageNameEn, add).fill('Lessons');
    await crm.screen('agent-topic-form');
    await press(button(t.topicAdd, add), () => expect(section.locator('.lines > li')).toHaveCount(2));
    await press(summary(t.topicAdd, section), () => expect(add.getByLabel(t.topicAbout)).toBeVisible());
    await name('Manuals', 'الكتيبات', 'How a part is fitted', add);
    await add.getByLabel(t.topicRoute).selectOption('link');
    await add.getByLabel(t.topicLink).fill('https://help.example.com/chat');
    await field(t.topicHelperEn, add).fill('Pip');
    await field(t.topicHelperAr, add).fill('بيب');
    await press(button(t.topicAdd, add), () => expect(section.locator('.lines > li')).toHaveCount(3));
    const line = (topic: string) => section.locator('.lines > li').filter({ hasText: topic });
    const called = (english: string, arabic: string) => (locale === 'en' ? english : arabic);
    const manuals = called('Manuals', 'الكتيبات');
    await press(line(manuals).locator('summary'), () =>
      expect(line(manuals).locator('textarea')).toBeVisible(),
    );
    await line(manuals).locator('textarea').fill('How a spare part is fitted at home');
    await press(button(t.saveFlow, line(manuals)), () => sees('How a spare part is fitted at home', section));
    await press(button(`${t.topicArchive}: ${manuals}`), () => sees(t.topicArchiveHelp));
    await crm.agree(t.topicArchive, () => expect(section.locator('.lines > li')).toHaveCount(2));

    // A question for the other team is handed over from the suggestion.
    const chats = async () => (await crm.read('/api/inbox?queue=all')).rows as { conversation: string }[];
    const [{ conversation }] = await chats();
    service.reply = () => ({ ...draftOf('The lesson desk will answer you here.'), topic: 'T2' });
    await page.goto(`/inbox/${conversation}`);
    const panel = page.getByRole('region', { name: t.suggestTitle });
    const helper = called('Lesson desk', 'مكتب الدروس');
    await press(button(t.suggestReply), () => sees('The lesson desk will answer you here.', panel));
    await sees(helper, panel);
    await crm.screen('agent-suggestion');
    await press(panel.getByRole('button', { name: t.suggestPass.replace('{helper}', helper) }), () =>
      expect(panel).toHaveCount(0),
    );
    const { conversation: chat } = await crm.read(`/api/conversations/${conversation}`);
    expect(chat).toMatchObject({ assignee: null });
    expect(chat.team_id).not.toBeNull();

    // Managers read what it suggests. Marks and approval wait for the test of a topic.
    service.reply = () => ({ ...draftOf('Yes, within two days.'), topic: 'T1' });
    await crm.post('/api/workspace', { action: 'take', conversation });
    for (let turn = 0; turn < 5; turn++) await crm.post('/api/ai/drafts', { action: 'draft', conversation });
    await page.goto('/settings/agent');
    const repairs = called('Repairs', 'التصليح');
    const read = line(repairs)
      .getByRole('button', { name: new RegExp(`${repairs}$`) })
      .first();
    const dialog = page.getByRole('dialog');
    await press(read, () => sees(t.topicReadHelp, dialog));
    await expect(dialog.locator('.verdict')).toHaveCount(5);
    await expect(button(t.judgeRight, dialog)).toHaveCount(0);
    await expect(button(t.topicApprove, dialog)).toHaveCount(0);
    await button(t.close, dialog).click();
    await expect(button(t.modeToAutomatic)).toHaveCount(0);

    crm.finish();
    await service.stop();
  });

  test(`PH-W6 and PH-Q1 · a number speaks for itself and a tested topic is approved in ${locale}, ${theme} theme`, async ({
    page,
  }, info) => {
    // Nothing tests a topic from inside the app yet, so this one writes the outcome beside the server.
    test.skip(!process.env.CRM_TEST_OWNER_URL, 'needs a database that the spec can reach as well');
    test.setTimeout(180_000);
    const service = await fakeAi();
    const crm = await visit(page, info, locale, theme);
    const { t, button, summary, field, sees, press } = crm;
    const who = page.getByRole('region', { name: t.agentWho, exact: true });
    const inUse = (version: number) =>
      expect(page.getByText(t.agentInUse.split('{version}')[0], { exact: false }).first()).toContainText(
        new Intl.NumberFormat(locale).format(version),
      );
    await crm.connect(service);
    await crm.post('/api/ai/profile', { action: 'publish', channel: null, seen: null, words });
    await crm.post('/api/ai/topics', { action: 'mode', mode: 'drafts' });
    await crm.post('/api/ai/topics', {
      ...{ action: 'topic', nameEn: 'Repairs', nameAr: 'التصليح', about: 'Repairs', route: 'agent' },
    });
    const [{ conversation }] = (await crm.read('/api/inbox?queue=all')).rows;
    service.reply = () => ({ ...draftOf('Yes, within two days.'), topic: 'T1' });
    for (let turn = 0; turn < 5; turn++) await crm.post('/api/ai/drafts', { action: 'draft', conversation });
    const integration = crypto.randomUUID();
    await asOwner(
      "insert into integrations (workspace_id,id,kind,external_id,status) values ($1,$2,'chatwoot',$3,'active')",
      [crm.workspace, integration, integration],
    );
    await asOwner(
      `insert into channels (workspace_id,id,integration_id,external_id,name,kind)
       values ($1,gen_random_uuid(),$2,$3,'Second shop','whatsapp')`,
      [crm.workspace, integration, integration],
    );
    await page.goto('/settings/agent');
    // One number speaks for itself, and later goes back to the profile of the business.
    await field(t.agentScope).selectOption({ label: t.agentNumberShared.replace('{name}', 'Second shop') });
    await sees(t.agentShares);
    await press(button(t.agentGiveOwn), () => expect(field(t.stageNameEn, who)).toHaveValue(words.nameEn));
    await field(t.stageNameEn, who).fill('Sky');
    await press(button(t.agentPublish), () => inUse(1));
    await crm.screen('agent-number');
    await press(button(t.agentShareAgain), () => sees(t.agentShareAgainHelp));
    await crm.agree(t.agentShareAgain, () => sees(t.agentShares));

    const repairs = locale === 'en' ? 'Repairs' : 'التصليح';
    const section = page.getByRole('region', { name: t.topicsTitle, exact: true });
    const read = section.getByRole('button', { name: new RegExp(`${repairs}$`) }).first();
    const dialog = page.getByRole('dialog');
    await asOwner('update agent_topics set passed_at=now() where workspace_id=$1 and name_en=$2', [
      crm.workspace,
      'Repairs',
    ]);
    await page.reload();
    await press(read, () => expect(button(t.topicApprove, dialog)).toBeDisabled());
    await press(summary(t.judgeWrong, dialog).first(), () =>
      expect(field(t.judgeWhy, dialog).first()).toBeVisible(),
    );
    await field(t.judgeWhy, dialog).first().fill('It names no price');
    await press(button(t.judgeSave, dialog), () => sees('It names no price', dialog));
    await crm.screen('agent-examples');
    for (let left = 5; left; left--) {
      await expect(button(t.judgeRight, dialog)).toHaveCount(left);
      await button(t.judgeRight, dialog).first().click();
    }
    await expect(dialog.getByText(t.judgedRight)).toHaveCount(5);
    await press(button(t.topicApprove, dialog), () => expect(button(t.topicApprove, dialog)).toHaveCount(0));
    await button(t.close, dialog).click();
    // Whoever changes a tested topic reads first what that costs.
    const line = section.locator('.lines > li').filter({ hasText: repairs });
    await press(line.locator('summary'), () => sees(t.topicChangeTested, line));
    await press(button(t.modeToAutomatic), () => sees(t.modeToAutomaticHelp));
    await crm.agree(t.modeToAutomatic, () => sees(t.modeAutomatic));
    await crm.screen('agent-automatic');
    await press(button(t.modeBackToDrafts), () => sees(t.modeDrafts));
    await press(button(`${t.topicWithdraw}: ${repairs}`), () => sees(t.topicArchiveApproved));
    await crm.agree(t.topicWithdraw, () => expect(button(t.modeToAutomatic)).toHaveCount(0));

    // Somebody who leads one team looks and changes nothing.
    await asOwner(
      "update memberships set role='manager',scope='teams' where workspace_id=$1 and user_id=$2",
      [crm.workspace, crm.user.id],
    );
    await page.goto('/settings/agent');
    await sees(t.agentLeadOnly);
    await sees(t.agentOwnerOnly);
    for (const gone of [t.agentPublish, t.agentSaveDraft, t.modeToOff, t.topicAdd])
      await expect(button(gone)).toHaveCount(0);
    await expect(field(t.stageNameEn, who)).toBeDisabled();
    crm.finish();
    await service.stop();
  });
}
