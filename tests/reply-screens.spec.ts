import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';
import { whole } from './whole';

const looks = [
  ['en', 'light', en],
  ['ar', 'dark', ar],
] as const;

for (const [locale, theme, t] of looks)
  test(`PH-S6 PH-S9 · the owner sets the reply target, and the chat shows the time left and how long each reply took, in ${locale}, ${theme} theme`, async ({
    browser,
  }, info) => {
    test.setTimeout(180_000);
    const origin = new URL(info.project.use.baseURL!).origin;
    const context = await browser.newContext({
      baseURL: origin,
      reducedMotion: 'reduce',
      colorScheme: theme,
    });
    await context.addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
    const page = await context.newPage();
    const faults: string[] = [];
    page.on('pageerror', (error) => faults.push(error.message));
    const post = async (path: string, data: object, workspace = '') => {
      const answer = await page.request.post(path, { headers: { origin, 'x-workspace': workspace }, data });
      expect(answer.ok(), await answer.text()).toBeTruthy();
      return answer.json();
    };
    await post('/api/auth/sign-up/email', {
      email: `reply-${crypto.randomUUID()}@example.test`,
      name: 'Nour Owner',
      password: 'reply-screen-password',
    });
    const { id } = await post('/api/workspace', {
      action: 'create',
      name: 'Prompt bicycles',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
      template: 'retail',
    });
    const hours = [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, opens: '00:00', closes: '00:00' }));
    await post(
      '/api/workspace',
      {
        action: 'escalation-policy',
        policy: { hours, holidays: [], warningMinutes: 3, escalationMinutes: 5 },
      },
      id,
    );
    const shot = (file: string) => info.outputPath(`${file}-${locale}.png`);

    await page.goto('/settings/hours');
    await expect(page.getByLabel(t.escalationMinutes)).toHaveValue('5');
    await page.getByLabel(t.warningMinutes).fill('50');
    await page.getByLabel(t.escalationMinutes).fill('60');
    const pass = page.getByRole('checkbox', { name: t.replyReassign });
    await expect(pass).not.toBeChecked();
    await pass.press('Space');
    await checkScreen(page, 'target', shot);
    await page.getByRole('button', { name: t.saveEscalationSettings }).click();
    await expect(page.getByText(t.saved, { exact: true })).toBeVisible();
    await page.reload();
    await expect(pass).toBeChecked();
    await expect(page.getByLabel(t.escalationMinutes)).toHaveValue('60');

    // The time left counts down beside the name of the customer.
    const chat = (await whole(page.request, id)).conversations[0].id;
    await page.goto(`/inbox/${chat}`);
    const facts = page.locator('.thread-facts');
    const [before, after] = t.replyDueIn.split('{time}');
    const left = facts.locator('time', { hasText: before.trim() || after.trim() });
    await expect(left).toBeVisible();
    await checkScreen(page, 'time-left', shot);

    // No worker runs behind this screen, so the answer of the server is moved into the past.
    const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    await page.route(`**/api/conversations/${chat}*`, async (route) => {
      const answer = await route.fetch();
      const record = await answer.json();
      record.waiting &&= { since: minutesAgo(75), due: minutesAgo(15) };
      await route.fulfill({ response: answer, json: record });
    });
    await page.reload();
    await expect(facts.getByText(t.replyLate)).toBeVisible();
    await checkScreen(page, 'overdue', shot);
    await page.unroute(`**/api/conversations/${chat}*`);

    // The reply says how long it took, and nothing is due any more.
    await page.getByLabel(t.compose).fill('It is ready to collect.');
    await page.getByRole('button', { name: t.send, exact: true }).click();
    const [answered] = t.firstReplyAfter.split('{time}');
    const line = page.locator('.message .waited');
    await expect(line).toHaveCount(1);
    await expect(line).toContainText(answered.trim());
    await expect(line).not.toContainText(t.replyWasLate);
    await expect(facts.getByText(t.replyLate)).toHaveCount(0);
    await expect(left).toHaveCount(0);

    // A late one says so, in words and not by colour alone.
    let waited = { first: false, asked: false, elapsed: 93_600, working: 7_320, late: true };
    await page.route(`**/api/conversations/${chat}*`, async (route) => {
      const response = await route.fetch();
      const record = await response.json();
      for (const message of record.messages) message.waited &&= waited;
      await route.fulfill({ response, json: record });
    });
    await page.reload();
    await expect(line).toContainText(t.replyWasLate);
    await expect(line).toContainText(t.waitedOpen.replace('{time}', '').trim());
    const { violations } = await new AxeBuilder({ page }).include('.timeline').analyze();
    expect(violations.map(({ id: rule }) => rule)).toEqual([]);
    await checkScreen(page, 'late-reply', shot);
    // Time before a person was needed is not called time that a person took.
    waited = { first: true, asked: true, elapsed: 2_040, working: 240, late: false };
    await page.setViewportSize({ width: 360, height: 800 });
    await page.emulateMedia({ colorScheme: theme === 'light' ? 'dark' : 'light' });
    await page.reload();
    await expect(line).toContainText(t.waitedAsked.replace('{time}', '').trim());
    await page.screenshot({ path: shot('asked-360') });
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 1280, height: 800 });

    // Today lists what waits, and the note at the top of any screen names it and opens the chat.
    let told = false;
    const notice = crypto.randomUUID();
    await page.route('**/api/workspace*', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const response = await route.fetch();
      const snapshot = await response.json();
      if (told)
        snapshot.notices = [
          {
            id: notice,
            kind: 'reply-overdue',
            conversation: chat,
            name: 'Mona Adel',
            by: null,
            at: new Date().toISOString(),
            message: null,
          },
        ];
      await route.fulfill({ response, json: snapshot });
    });
    await page.goto('/settings/hours');
    await expect(page.getByLabel(t.escalationMinutes)).toHaveValue('60');
    told = true;
    await page.getByRole('button', { name: t.saveEscalationSettings }).click();
    const note = page.locator('.new-notice').getByRole('link');
    await expect(note).toContainText(t.noticeReplyOverdue);
    await expect(note).toHaveAttribute('href', new RegExp(chat));
    expect(faults).toEqual([]);
    // The page still asks for news, and an answer on its way must not outlive it.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await context.close();
  });
