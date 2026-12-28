import { expect, test, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { checkScreen } from './screens';

test.use({ actionTimeout: 20_000 });
test.describe.configure({ mode: 'parallel' });

async function signUp(page: Page, locale: 'en' | 'ar', theme: 'light' | 'dark') {
  const origin = new URL(test.info().project.use.baseURL!).origin;
  const answer = await page.request.post('/api/auth/sign-up/email', {
    headers: { origin },
    data: {
      email: `screens-${crypto.randomUUID()}@example.test`,
      name: 'Screens Owner',
      password: 'account-screens-only',
    },
  });
  expect(answer.ok(), await answer.text()).toBeTruthy();
  await page.context().addCookies([{ name: 'crm-locale', value: locale, url: origin }]);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
  return origin;
}

for (const [locale, theme, t] of [
  ['en', 'dark', en],
  ['ar', 'light', ar],
] as const) {
  test(`S1.02 · an owner sees and restarts the messaging setup in ${locale}`, async ({ page }, info) => {
    test.setTimeout(60_000);
    const screen = (name: string) =>
      checkScreen(page, name, (file) => info.outputPath(`${file}-${locale}.png`));
    const origin = await signUp(page, locale, theme);
    const created = await page.request.post('/api/workspace', {
      headers: { origin },
      data: {
        action: 'create',
        name: 'Connecting shop',
        locale,
        currency: 'GBP',
        timeZone: 'UTC',
        template: 'blank',
      },
    });
    expect(created.ok(), await created.text()).toBeTruthy();
    // The states come from a message server this suite does not run. Provisioning itself is proved in provisioning.spec.ts.
    let messaging = 'absent';
    const sent: string[] = [];
    await page.route('**/api/integrations', (route) => {
      if (route.request().method() === 'POST') {
        sent.push(route.request().postDataJSON().action);
        messaging = 'waiting';
      }
      return route.fulfill({
        json: {
          messaging,
          connected:
            messaging === 'connected'
              ? [
                  {
                    id: crypto.randomUUID(),
                    kind: 'chatwoot',
                    external_id: '7',
                    created_at: '2026-01-02T10:00:00Z',
                    key_created_at: '2026-01-02T10:00:00Z',
                    old_key_until: null,
                    channels: 1,
                    webhook: `${origin}/api/webhooks/chatwoot/example`,
                  },
                ]
              : [],
        },
      });
    });
    await page.goto('/settings/connections');
    await expect(page.getByText(t.messagesAbsent)).toBeVisible();
    await screen('connections-absent');
    await page.getByRole('button', { name: t.setUpMessages }).click();
    await expect(page.getByText(t.messagesWaiting)).toBeVisible();
    await expect(page.getByRole('button', { name: t.setUpMessages })).toHaveCount(0);
    messaging = 'failed';
    await expect(page.getByText(t.messagesFailed)).toBeVisible({ timeout: 8_000 });
    await screen('connections-failed');
    await page.getByRole('button', { name: t.retry }).click();
    await expect(page.getByText(t.messagesWaiting)).toBeVisible();
    messaging = 'connected';
    await expect(page.getByRole('heading', { name: t.chatwoot })).toBeVisible({ timeout: 8_000 });
    expect(sent).toEqual(['provision-chatwoot', 'provision-chatwoot']);
    await screen('connections-ready');
  });

  test(`S1.01 · someone without a business is told what to do while registration is closed in ${locale}`, async ({
    page,
  }, info) => {
    await signUp(page, locale, theme);
    // The local server always has open registration, so the page data is changed as it arrives.
    await page.addInitScript(() => {
      const data: unknown[] = [];
      let add = (item: unknown) => Array.prototype.push.call(data, item);
      Object.defineProperty(data, 'push', {
        get: () => (item: unknown) =>
          add(JSON.parse(JSON.stringify(item).replaceAll('signupOpen\\":true', 'signupOpen\\":false'))),
        set: (next) => (add = next),
      });
      Object.assign(self, { __next_f: data });
    });
    await page.goto('/today');
    await expect(page.getByRole('heading', { name: t.noWorkspace })).toBeVisible();
    await expect(page.getByLabel(t.business)).toHaveCount(0);
    await checkScreen(page, 'closed', (file) => info.outputPath(`${file}-${locale}.png`));
    await page.getByRole('button', { name: t.signOut }).click();
    await expect(page.getByRole('button', { name: t.signIn, exact: true })).toBeVisible();
  });
}
