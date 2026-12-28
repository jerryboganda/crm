import { expect, test, type Page } from '@playwright/test';
import { ar, en } from '../app/language';
import { whole } from './whole';

test.use({ actionTimeout: 20_000 });

const origin = () => process.env.CRM_TEST_ORIGIN ?? 'http://127.0.0.1:3101';
const post = async (page: Page, path: string, data: object, workspace = '') => {
  const answer = await page.request.post(path, {
    headers: { origin: origin(), 'x-workspace': workspace },
    data,
  });
  expect(answer.ok(), await answer.text()).toBeTruthy();
  return answer.json();
};

for (const [locale, t] of [
  ['en', en],
  ['ar', ar],
] as const)
  test(`PH-M12 · on a phone two taps open a waiting chat and take it, in ${locale}`, async ({
    page,
    context,
  }) => {
    const name = 'Two taps';
    const email = `taps-${crypto.randomUUID()}@example.test`;
    await post(page, '/api/auth/sign-up/email', { email, password: 'phone-work-only-password', name });
    const { id } = await post(page, '/api/workspace', {
      action: 'create',
      name: 'Bicycle shop',
      template: 'retail',
      locale,
      currency: 'GBP',
      timeZone: 'UTC',
    });
    const conversation = (await whole(page.request, id)).conversations[0].id;
    // Left on, the business would give the chat to somebody by itself.
    const awayReply = { on: false, en: '', ar: '' };
    await post(page, '/api/workspace', { action: 'routing', autoAssign: false, awayReply }, id);
    await post(
      page,
      '/api/workspace',
      { action: 'assign', conversation, member: null, note: 'Passing it on' },
      id,
    );
    await context.addCookies([{ name: 'crm-locale', value: locale, url: origin() }]);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/inbox');
    await page.locator(`a[href*="/inbox/${conversation}"]`).first().click();
    const take = page.getByRole('button', { name: t.take, exact: true });
    // Without scrolling: it is in sight as soon as the chat is open.
    await expect(take).toBeInViewport({ ratio: 1 });
    await take.click();
    await expect(take).toHaveCount(0);
    await expect
      .poll(async () => (await whole(page.request, id)).conversations[0])
      .toMatchObject({ assignee_name: name });
  });

test('PH-S10 · every page tells the browser to give no location, no camera and nothing that reads a body', async ({
  request,
}) => {
  for (const path of ['/', '/sign-in', '/api/health']) {
    const policy = (await request.get(path)).headers()['permissions-policy'];
    expect(policy, path).toContain('geolocation=()');
    expect(policy, path).toContain('camera=()');
  }
});
