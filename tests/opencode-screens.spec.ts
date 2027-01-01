import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { ar, en } from '../app/language';
import { fill } from '../app/fill';
import { fakeOpenCode } from './fake-opencode';
import { takesTurns } from './people';
import { checkScreen } from './screens';

// While another spec sets an AI of the service, that one would serve this business too.
takesTurns(test);

const languages = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;
/** Matches the OpenCode origin that playwright.config.ts gives the app server. */
const port = 3111 + Number(process.env.CRM_TEST_PORT_SHIFT ?? 0);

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
  await post('/api/auth/sign-up/email', {
    email: `opencode-${crypto.randomUUID()}@example.test`,
    name: 'Mona Owner',
    password: 'opencode-screen-only-password',
  });
  workspace = (
    await post('/api/workspace', {
      action: 'create',
      name: 'Account house',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'education',
    })
  ).id;
  await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  const button = (name: string, within: Page | Locator = page) =>
    within.getByRole('button', { name, exact: true });
  const sees = (text: string | RegExp, within: Page | Locator = page) =>
    expect(within.getByText(text).first()).toBeVisible({ timeout: 15_000 });
  const press = async (target: Locator, outcome: () => Promise<unknown>) => {
    const name = await target.evaluate((element) =>
      (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 70),
    );
    await target.click();
    await outcome();
    log.push(`${new URL(page.url()).pathname} | ${name}`);
  };
  return {
    t,
    button,
    sees,
    press,
    read: async (path: string) =>
      (await page.request.get(path, { headers: { 'x-workspace': workspace } })).json(),
    screen: (name: string) => checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`)),
    finish() {
      writeFileSync(info.outputPath(`clicks-${locale}.txt`), log.join('\n'));
      expect(problems).toEqual([]);
    },
  };
}

for (const [locale, theme] of languages) {
  test(`OpenCode linked account: sign in, route features, pause, disconnect and link a key in ${locale}, ${theme}`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const fake = await fakeOpenCode(port);
    try {
      const crm = await visit(page, info, locale, theme);
      const { t, sees, press, read } = crm;
      await page.goto('/settings/ai');
      await sees(t.aiLinkedNone);
      await sees(t.aiFeaturesTitle);

      // Sign in: the browser shows the link and code, then finishes on its own once approved.
      await press(crm.button(t.aiLinkSignIn), () => sees(t.aiLinkPending));
      await sees(t.aiLinkOpen);
      fake.deviceApproved = true;
      await sees(t.aiLinkConnected);
      await sees(t.aiLinkedSignedIn);
      await sees('Personal');
      await expect(page.getByRole('meter', { name: t.aiMeterWeekly })).toHaveAttribute('aria-valuenow', '40');

      const feature = async (name: string) =>
        (await read('/api/ai/linked')).features.find((row: any) => row.feature === name);
      const sourceOf = (name: string) => page.getByLabel(`${t.aiFeatureSource}: ${name}`, { exact: true });
      const modelOf = (name: string) => page.getByLabel(`${t.aiModelField}: ${name}`, { exact: true });

      // Chat reply suggestions: choose OpenCode (the first offered Go model is picked), then turn it on.
      await sourceOf(t.aiFeatDraftReply).selectOption('opencode');
      await expect.poll(async () => (await feature('draft_reply')).model).toBe('glm-5.3-flash');
      await expect(sourceOf(t.aiFeatDraftReply)).toHaveValue('opencode');
      await expect(modelOf(t.aiFeatDraftReply)).toHaveValue('glm-5.3-flash');
      await expect(modelOf(t.aiFeatDraftReply).locator('option').first()).toContainText(t.aiTierGo);
      await page.getByLabel(t.aiFeatDraftReply, { exact: false }).first().click();
      await expect.poll(async () => (await feature('draft_reply')).enabled).toBe(true);

      // Voice notes only offer models that take voice, and say so.
      await sourceOf(t.aiFeatTranscribe).selectOption('opencode');
      await expect.poll(async () => (await feature('transcribe_voice')).model).toBe('mimo-v2.6-flash');
      const voiceModels = modelOf(t.aiFeatTranscribe).locator('option');
      await expect(voiceModels).toHaveCount(3);
      for (const option of await voiceModels.all()) await expect(option).toContainText(t.aiAudioTag);
      await expect(modelOf(t.aiFeatTranscribe)).not.toContainText('paid-chat');
      await page.getByLabel(t.aiFeatTranscribe, { exact: false }).first().click();
      await expect.poll(async () => (await feature('transcribe_voice')).enabled).toBe(true);

      // Reply checks on OpenCode: mode "On" still needs a passed accuracy test.
      await sourceOf(t.aiCheckReply).selectOption('opencode');
      await expect.poll(async () => (await feature('check_reply')).source).toBe('opencode');
      await page.getByLabel(t.aiCheckReply, { exact: false }).first().click();
      await expect.poll(async () => (await feature('check_reply')).enabled).toBe(true);
      const mode = page.getByLabel(`${t.aiCheckMode}: ${t.aiCheckReply}`, { exact: true });
      await expect(mode).toHaveValue('silent');
      await mode.selectOption('on');
      await sees(t.aiNotMeasured);
      await expect.poll(async () => (await feature('check_reply')).mode).toBe('silent');

      // Fallback stays off until the owner turns it on.
      const fallback = page.getByLabel(t.aiFallback, { exact: false }).first();
      await expect(fallback).not.toBeChecked();
      await fallback.click();
      await expect.poll(async () => (await read('/api/ai/linked')).fallback).toBe(true);
      await expect(fallback).toBeChecked();
      await fallback.click();
      await expect.poll(async () => (await read('/api/ai/linked')).fallback).toBe(false);
      await crm.screen('opencode-linked');

      // Pause and resume the account.
      await press(crm.button(t.aiLinkedPause), () => sees(t.aiPaused));
      await sees(t.aiLinkedPaused);
      await press(crm.button(t.aiLinkedResume), () => expect(crm.button(t.aiLinkedResume)).toHaveCount(0));
      await expect.poll(async () => (await read('/api/ai/linked')).account.paused).toBe(false);

      // Disconnect: credential cleared, models gone, features kept with the reason.
      await press(crm.button(t.disconnect), () => sees(t.aiLinkedDisconnectConfirm));
      await press(crm.button(t.disconnect, page.getByRole('dialog')), () => sees(t.aiLinkedDisconnected));
      await expect.poll(async () => (await read('/api/ai/linked')).account.status).toBe('disconnected');
      await expectsFeatureKept();

      // A wrong key is refused with the plain reason; the right key links and shows only its end.
      const keyField = page.getByLabel(t.aiLinkKey, { exact: false });
      await keyField.fill('oc_sk_wrong_key_9999');
      await press(crm.button(t.aiLinkKeyButton), () => sees(t.aiKey));
      await keyField.fill(fake.goodKey);
      await press(crm.button(t.aiLinkKeyButton), () => sees(t.aiLinkConnected));
      await sees(fill(t.aiKeyEnds, { hint: '0001' }));
      await expect(page.getByRole('meter', { name: t.aiMeterWeekly })).toHaveAttribute('aria-valuenow', '40');
      await expect.poll(async () => (await feature('draft_reply')).usable).toBe(true);
      await crm.screen('opencode-key');
      crm.finish();

      async function expectsFeatureKept() {
        const draft = await feature('draft_reply');
        expect(draft).toMatchObject({
          enabled: true,
          source: 'opencode',
          model: 'glm-5.3-flash',
          usable: false,
        });
        expect(draft.reason).toBe('aiNotConnected');
        await sees(t.aiNotConnected);
      }
    } finally {
      await fake.stop();
    }
  });
}
