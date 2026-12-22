import { expect, test } from '@playwright/test';

test('1.05 · a refreshed conversation keeps the second staff member’s draft behind a review step', async ({
  page,
  browser,
}) => {
  const origin = process.env.CRM_TEST_ORIGIN!;
  const owner = page.request;
  const compose = await browser.newContext({ baseURL: origin });
  const password = 'a-long-haul-test-password';
  const headers = { origin };
  try {
    expect(
      (
        await owner.post('/api/auth/sign-up/email', {
          headers,
          data: { email: 'collision-owner@example.test', password, name: 'Conversation owner' },
        })
      ).ok(),
    ).toBeTruthy();
    const created = await owner.post('/api/workspace', {
      headers,
      data: {
        action: 'create',
        name: 'Collision fixture',
        template: 'retail',
        locale: 'en',
        currency: 'GBP',
      },
    });
    expect(created.ok()).toBeTruthy();
    const { id: workspace } = await created.json();
    const scope = { origin, 'x-workspace': workspace };
    const email = 'collision-manager@example.test';
    const invited = await owner.post('/api/workspace', {
      headers: scope,
      data: { action: 'invite', role: 'manager', email },
    });
    expect(invited.ok()).toBeTruthy();
    expect(
      (
        await compose.request.post('/api/auth/sign-up/email', {
          headers,
          data: { email, password, name: 'Second staff member' },
        })
      ).ok(),
    ).toBeTruthy();
    const token = new URL((await invited.json()).url).hash.split('.')[1];
    expect(
      (
        await compose.request.post('/api/workspace', { headers: scope, data: { action: 'join', token } })
      ).ok(),
    ).toBeTruthy();
    const second = await compose.newPage();
    await second.goto('/');
    await second.getByRole('button', { name: /Sam Example/ }).click();
    const draft = 'My unsent reply needs review.';
    await second.getByLabel('Write a reply').fill(draft);
    const original = await (await owner.get('/api/workspace', { headers: scope })).json();
    const conversation = original.conversations[0].id;
    const reply = async (text: string, lastMessage: string) => {
      const response = await owner.post('/api/workspace', {
        headers: scope,
        data: { action: 'reply', conversation, lastMessage, text, request: crypto.randomUUID() },
      });
      expect(response.ok()).toBeTruthy();
      return (await response.json()).id as string;
    };
    const first = await reply('The first staff member already replied.', original.messages.at(-1).id);
    await second.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(second.getByText('The first staff member already replied.')).toBeVisible();
    await expect(second.getByLabel('Write a reply')).toHaveValue(draft);
    const send = second.getByRole('button', { name: 'Send to demo inbox' });
    await expect(send).toBeDisabled({ timeout: 4000 });

    await second.reload();
    await second.getByRole('button', { name: 'Inbox', exact: true }).click();
    await second.getByRole('button', { name: /Sam Example/ }).click();
    await expect(second.getByLabel('Write a reply')).toHaveValue(draft);
    await expect(send).toBeDisabled();
    const reviewed = second.getByRole('button', { name: 'I reviewed the latest messages' });
    await reviewed.click();
    await reply('Here is another reply before the draft was sent.', first);
    await send.click();
    await expect(
      second.locator('.timeline').getByText('Here is another reply before the draft was sent.'),
    ).toBeVisible();
    await expect(second.getByLabel('Write a reply')).toHaveValue(draft);
    await expect(send).toBeDisabled();
    await reviewed.click();
    await send.click();
    await expect(second.getByText(draft, { exact: true })).toBeVisible();
    await expect(second.getByLabel('Write a reply')).toHaveValue('');
  } finally {
    await compose.close();
  }
});
