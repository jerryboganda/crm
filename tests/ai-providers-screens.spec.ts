import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { ar, en } from '../app/language';
import { fill } from '../app/fill';
import { fakeAiCli } from './fake-ai-cli';
import { takesTurns } from './people';
import { aiCliPort, aiCliToken } from '../playwright.config';
import { checkScreen } from './screens';

// The stand-in for the CLI helper has one port, and the service's own accounts would serve this business as well.
takesTurns(test);

const languages = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;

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
    email: `ai-providers-${crypto.randomUUID()}@example.test`,
    name: 'Mona Owner',
    password: 'ai-providers-screen-password',
  });
  workspace = (
    await post('/api/workspace', {
      action: 'create',
      name: 'Clinic house',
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
  test(`AI providers: link Claude Code by CLI, choose model, effort and voice stays out in ${locale}, ${theme}`, async ({
    page,
  }, info) => {
    test.setTimeout(180_000);
    const fake = await fakeAiCli(aiCliToken, aiCliPort);
    try {
      const crm = await visit(page, info, locale, theme);
      const { t, sees, press, read } = crm;
      await page.goto('/settings/ai');
      await sees(t.aiLinkedNone);
      await sees(t.aiFeaturesTitle);
      // Every provider has a card with its own way in.
      for (const name of ['OpenCode', 'Claude Code', 'ChatGPT Codex', 'Cline', 'Kilo Code'])
        await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();

      // Claude Code CLI sign-in: the link opens at the provider, the code comes back here.
      const signIn = crm.button(fill(t.aiSignInWith, { name: 'Claude Code' }));
      await press(signIn, () => sees('https://login.test/claude-code'));
      await sees(t.aiLoginCodeField);
      fake.expectedCode = 'ui-code';
      fake.approved = true;
      await page.getByLabel(t.aiLoginCodeField).fill('ui-code');
      await press(crm.button(t.aiLoginCodeButton), () => sees(t.aiLinkConnected));
      await sees('claude-code account');

      // Feature row: source, model and reasoning effort.
      const feature = async (name: string) =>
        (await read('/api/ai/linked')).features.find((row: any) => row.feature === name);
      const sourceOf = (name: string) => page.getByLabel(`${t.aiFeatureSource}: ${name}`, { exact: true });
      const modelOf = (name: string) => page.getByLabel(`${t.aiModelField}: ${name}`, { exact: true });
      const effortOf = (name: string) => page.getByLabel(`${t.aiReasoning}: ${name}`, { exact: true });
      await sourceOf(t.aiFeatAgentReply).selectOption('claude-code');
      await expect.poll(async () => (await feature('agent_reply')).model).toBe('opus');
      await expect(modelOf(t.aiFeatAgentReply)).toHaveValue('opus');
      await expect(modelOf(t.aiFeatAgentReply).locator('option').first()).toContainText('Claude Opus 5.6');
      await effortOf(t.aiFeatAgentReply).selectOption('high');
      await expect.poll(async () => (await feature('agent_reply')).effort).toBe('high');
      await page.getByLabel(t.aiFeatAgentReply, { exact: false }).first().click();
      await expect.poll(async () => (await feature('agent_reply')).enabled).toBe(true);
      await expect.poll(async () => (await feature('agent_reply')).usable).toBe(true);
      await expect(effortOf(t.aiFeatAgentReply).locator('option')).toHaveText([
        t.aiReasoningDefault,
        t.aiEffortOff,
        t.aiEffortLow,
        t.aiEffortMedium,
        t.aiEffortHigh,
        t.aiEffortMax,
      ]);
      // Other providers offer their key form beside the CLI sign-in.
      await expect(page.getByLabel(t.aiKeyLabel).first()).toBeVisible();
      await crm.screen('ai-providers-own');
      crm.finish();
    } finally {
      await fake.stop();
    }
  });
}
