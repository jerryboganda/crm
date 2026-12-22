import { expect, test } from '@playwright/test';
import { openWorkspacePool, pgTransaction } from '../src/postgres';
import { whole } from './whole';

test('1.08 · approved bilingual saved replies are scoped and inserted into editable drafts without sending', async ({
  baseURL,
  page,
  playwright,
}) => {
  const origin = new URL(baseURL!).origin;
  async function account(name: string) {
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin } });
    const response = await api.post('/api/auth/sign-up/email', {
      data: { email: `${name}@example.test`, name, password: 'only-a-local-saved-reply-fixture' },
    });
    expect(response.ok()).toBeTruthy();
    return { api, id: (await response.json()).user.id as string };
  }
  const owner = await account('snippet-owner');
  const outsider = await account('snippet-outsider');
  const agent = await account('snippet-agent');
  const finance = await account('snippet-finance');
  try {
    async function workspace(user: typeof owner, name: string) {
      const response = await user.api.post('/api/workspace', {
        data: { action: 'create', name, locale: 'en', currency: 'GBP', template: 'retail' },
      });
      expect(response.ok()).toBeTruthy();
      return (await response.json()).id as string;
    }
    const first = await workspace(owner, 'Saved replies A');
    const second = await workspace(outsider, 'Saved replies B');
    const headers = { 'x-workspace': first };
    const route = '/api/saved-replies';
    const workspaceRoute = '/api/workspace';
    const create = (data: object) => owner.api.post(route, { headers, data });
    const arabic = 'مرحبًا، هل ترغب في تفاصيل العرض؟';
    const english = 'Thanks for your message. I can check availability for you.';
    const ar = await create({ action: 'create', language: 'ar', title: 'Arabic greeting', body: arabic });
    expect(ar.status(), await ar.text()).toBe(200);
    const arReply = await ar.json();
    const en = await create({ action: 'create', language: 'en', title: 'English greeting', body: english });
    expect(en.status(), await en.text()).toBe(200);
    const enReply = await en.json();
    expect(
      (
        await create({ action: 'create', language: 'en', title: 'ENGLISH GREETING', body: 'Duplicate' })
      ).status(),
    ).toBe(409);

    for (const [user, role, name] of [
      [agent, 'agent', 'snippet-agent'],
      [finance, 'finance', 'snippet-finance'],
    ] as const) {
      const invite = await owner.api.post(workspaceRoute, {
        headers,
        data: { action: 'invite', role, email: `${name}@example.test` },
      });
      expect(invite.ok()).toBeTruthy();
      const token = new URL((await invite.json()).url).hash.split('.')[1];
      const joined = await user.api.post(workspaceRoute, { headers, data: { action: 'join', token } });
      expect(joined.ok()).toBeTruthy();
    }
    expect((await outsider.api.get(route, { headers })).status()).toBe(403);
    expect(await (await outsider.api.get(route, { headers: { 'x-workspace': second } })).json()).toEqual([]);
    expect(
      (
        await outsider.api.post(route, {
          headers: { 'x-workspace': second },
          data: { action: 'archive', id: arReply.id },
        })
      ).status(),
    ).toBe(404);
    expect((await finance.api.get(route, { headers })).status()).toBe(403);
    expect(
      (await agent.api.post(route, { headers, data: { action: 'archive', id: enReply.id } })).status(),
    ).toBe(403);
    expect(await (await agent.api.get(route, { headers })).json()).toEqual([arReply, enReply]);
    const initial = await whole(owner.api, first);
    const before = initial.messages;

    await page.context().addCookies((await owner.api.storageState()).cookies);
    await page.goto('/');
    await page.getByRole('link', { name: /^Inbox/ }).click();
    await page
      .getByRole('link', { name: /Sam Example/ })
      .first()
      .click();
    const draft = page.getByLabel('Write a reply');
    await draft.fill('My editable draft');
    const library = page.locator('details').filter({ hasText: 'Saved replies' });
    await library.locator('summary').click();
    await library
      .getByRole('listitem')
      .filter({ hasText: 'Arabic greeting' })
      .getByRole('button', { name: 'Insert into draft' })
      .click();
    await expect(draft).toHaveValue(`My editable draft\n\n${arabic}`);
    await draft.fill('Updated draft remains editable');
    const after = (await whole(owner.api, first)).messages;
    expect(after).toEqual(before);
    expect(
      (
        await owner.api.post(workspaceRoute, {
          headers,
          data: {
            action: 'assign',
            conversation: initial.conversations[0].id,
            member: agent.id,
          },
        })
      ).ok(),
    ).toBeTruthy();
    // A session can change without the app's sign-out handler running on a shared device.
    await page.context().clearCookies();
    await page.context().addCookies((await agent.api.storageState()).cookies);
    await page.goto('/');
    await page.getByRole('link', { name: /^Inbox/ }).click();
    await page
      .getByRole('link', { name: /Sam Example/ })
      .first()
      .click();
    await expect(page.getByLabel('Write a reply')).toHaveValue('');

    const archive = () => owner.api.post(route, { headers, data: { action: 'archive', id: arReply.id } });
    expect(await (await archive()).json()).toEqual({ status: 'archived' });
    expect(await (await archive()).json()).toEqual({ status: 'archived' });
    expect(await (await agent.api.get(route, { headers })).json()).toEqual([enReply]);

    if (process.env.CRM_TEST_DATABASE_URL) {
      const pool = await openWorkspacePool(process.env.CRM_TEST_DATABASE_URL);
      try {
        const entries = await pgTransaction(pool, async (tx) => {
          await tx.query("select set_config('crm.workspace',$1,true)", [first]);
          return tx.query("select actor,action,subject from tenant_audit where action like 'saved_reply.%'");
        });
        expect(entries.rows).toEqual(
          expect.arrayContaining([
            { actor: owner.id, action: 'saved_reply.created', subject: arReply.id },
            { actor: owner.id, action: 'saved_reply.created', subject: enReply.id },
            { actor: owner.id, action: 'saved_reply.archived', subject: arReply.id },
          ]),
        );
        expect(entries.rows).toHaveLength(3);
        expect(JSON.stringify(entries.rows)).not.toContain(arabic);
        expect(JSON.stringify(entries.rows)).not.toContain(english);
      } finally {
        await pool.end();
      }
    }
  } finally {
    await Promise.all([
      owner.api.dispose(),
      outsider.api.dispose(),
      agent.api.dispose(),
      finance.api.dispose(),
    ]);
  }
});
