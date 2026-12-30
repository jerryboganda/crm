import { expect, test } from '@playwright/test';
import { person, type User } from './people';
import { shop } from './commerce';
import { openWorkspacePool, pgTransaction } from '../src/postgres';
import { savedReplies, savedReplyAction } from '../src/saved-replies';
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
      const seen = await user.api.post('/api/learning', {
        headers,
        data: { action: 'mark', mark: 'welcome' },
      });
      expect(seen.ok()).toBeTruthy();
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
            note: 'Better placed to help',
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

test('PH-C9 · an edited saved reply is a new version, and what was sent before stays as it was', async () => {
  const owner = await person('Reply Owner');
  const at = await shop(owner, 'Bicycle shop');
  const agent = await person('Reply Agent');
  await at.join(agent, 'agent');
  const write = (data: object, user: User = owner) =>
    savedReplies(user.id, at.id, savedReplyAction.parse(data)) as Promise<any>;
  const list = () => savedReplies(owner.id, at.id) as Promise<any[]>;
  const first = await write({ action: 'create', language: 'en', title: 'Hours', body: 'We open at ten.' });
  const other = await write({ action: 'create', language: 'en', title: 'Parking', body: 'Behind the shop.' });
  await at.say(first.body);

  const words = { language: 'en', title: 'Hours', body: 'We open at nine.' };
  await expect(write({ action: 'update', id: first.id, ...words }, agent)).rejects.toMatchObject({
    status: 403,
    code: 'denied',
  });
  const second = await write({ action: 'update', id: first.id, ...words });
  expect(second).toEqual({ id: expect.any(String), ...words });
  expect(second.id).not.toBe(first.id);
  expect(await list()).toEqual([second, other]);
  expect((await at.chat()).messages.at(-1)!.text).toBe('We open at ten.');
  // The words that were approved before are kept, and nobody can offer them any more.
  expect(
    await at.query('select body,archived_at is not null gone from saved_replies where id=$1', [first.id]),
  ).toEqual([{ body: 'We open at ten.', gone: true }]);

  // Somebody who still sees the old version hears that it changed. Their words do not win by being late.
  await expect(write({ action: 'update', id: first.id, ...words, body: 'Late' })).rejects.toMatchObject({
    status: 409,
    code: 'replyChanged',
  });
  // A name that is in use is refused, and the reply stays as it was.
  await expect(write({ action: 'update', id: second.id, ...words, title: 'PARKING' })).rejects.toMatchObject({
    status: 409,
    code: 'replyExists',
  });
  // Saving without a change makes no version.
  expect(await write({ action: 'update', id: second.id, ...words, body: ' We open at nine. ' })).toEqual(
    second,
  );
  expect(await list()).toEqual([second, other]);
  await expect(write({ action: 'update', id: crypto.randomUUID(), ...words })).rejects.toMatchObject({
    status: 404,
    code: 'missing',
  });
  const stranger = await person('Reply Stranger');
  const elsewhere = await shop(stranger, 'Language school');
  await expect(
    savedReplies(
      stranger.id,
      elsewhere.id,
      savedReplyAction.parse({ action: 'update', id: second.id, ...words, body: 'Not yours' }),
    ),
  ).rejects.toMatchObject({ status: 404 });
  expect(() => savedReplyAction.parse({ action: 'update', id: second.id, ...words, body: ' ' })).toThrow();

  const audited = await at.query<{ action: string; subject: string; detail: unknown }>(
    "select action,subject,detail from tenant_audit where action like 'saved_reply.%' order by occurred_at",
  );
  expect(audited.map(({ action }) => action)).toEqual([
    'saved_reply.created',
    'saved_reply.created',
    'saved_reply.updated',
  ]);
  expect(audited[2]).toMatchObject({
    subject: second.id,
    detail: { before: { version: first.id }, after: { version: second.id } },
  });
  expect(JSON.stringify(audited)).not.toContain('We open');
});

test('PH-C9 · a full library can still be edited, and two edits of one reply leave one version', async () => {
  const owner = await person('Library Owner');
  const at = await shop(owner, 'Full library');
  const write = (data: object) => savedReplies(owner.id, at.id, savedReplyAction.parse(data)) as Promise<any>;
  const { id } = await write({ action: 'create', language: 'ar', title: 'one', body: 'مرحبًا' });
  await at.query(
    `insert into saved_replies (workspace_id,id,title,language,body)
     select $1,gen_random_uuid(),'Reply '||n,'en','Text' from generate_series(1,99) n`,
    [at.id],
  );
  await expect(
    write({ action: 'create', language: 'en', title: 'One more', body: 'Text' }),
  ).rejects.toMatchObject({ code: 'replyLimit' });
  const edits = await Promise.allSettled(
    ['أهلًا', 'أهلًا وسهلًا'].map((body) => write({ action: 'update', id, language: 'ar', title: 'one', body })),
  );
  expect(edits.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  const [{ count }] = await at.query<{ count: number }>(
    "select count(*)::int count from saved_replies where title='one' and archived_at is null",
  );
  expect(count).toBe(1);
});
