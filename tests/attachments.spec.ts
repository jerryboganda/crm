import { expect, test } from '@playwright/test';
import { whole } from './whole';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jq8YAAAAASUVORK5CYII=',
  'base64',
);

test('S1.06 · private conversation attachments survive storage round trips and deny another or revoked workspace', async ({
  playwright,
}) => {
  const origin = process.env.CRM_TEST_ORIGIN!;
  async function account(name: string) {
    const api = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: { origin } });
    const result = await api.post('/api/auth/sign-up/email', {
      data: { name, email: `${name}@example.test`, password: 'only-a-local-attachments-fixture' },
    });
    expect(result.ok()).toBeTruthy();
    return { api, user: (await result.json()).user.id as string };
  }
  const owner = await account('attachment-owner');
  const stranger = await account('attachment-stranger');
  const agent = await account('attachment-agent');
  async function setup({ api }: typeof owner, name: string) {
    const created = await api.post('/api/workspace', {
      data: { action: 'create', name, locale: 'en', currency: 'GBP', template: 'retail' },
    });
    expect(created.ok()).toBeTruthy();
    const workspace = (await created.json()).id as string;
    const headers = { 'x-workspace': workspace };
    const conversation = (await whole(api, workspace)).conversations[0].id as string;
    return { workspace, headers, conversation };
  }
  const first = await setup(owner, 'Files A');
  const second = await setup(stranger, 'Files B');
  const upload = (data: Buffer, name: string) =>
    owner.api.post('/api/attachments', {
      headers: {
        ...first.headers,
        'x-conversation': first.conversation,
        'x-file-name': encodeURIComponent(name),
      },
      data,
    });
  expect((await upload(Buffer.from('wrong media'), 'draft.png')).status()).toBe(415);
  expect((await upload(Buffer.alloc(16 * 1024 * 1024 + 1), 'large.png')).status()).toBe(413);
  const stored = await upload(png, 'Order photo.png');
  expect(stored.status(), await stored.text()).toBe(200);
  const meta = await stored.json();
  expect(meta).toMatchObject({ name: 'Order photo.png', byte_count: png.length, media_type: 'image/png' });
  const route = `/api/attachments/${meta.id}`;
  const fileList = `/api/attachments?conversation=${first.conversation}`;
  const listed = await owner.api.get(fileList, { headers: first.headers });
  expect(await listed.json()).toEqual([{ ...meta, sendable: true }]);
  expect((await stranger.api.get(fileList, { headers: second.headers })).status()).toBe(404);
  expect(
    (await stranger.api.post(route, { headers: second.headers, data: { action: 'grant' } })).status(),
  ).toBe(404);
  expect(
    (await stranger.api.post(route, { headers: first.headers, data: { action: 'grant' } })).status(),
  ).toBe(403);

  const issued = await owner.api.post(route, { headers: first.headers, data: { action: 'grant' } });
  expect(issued.status()).toBe(200);
  const { token } = await issued.json();
  const got = await owner.api.post(route, { headers: first.headers, data: { action: 'download', token } });
  expect(got.status()).toBe(200);
  expect(got.headers()['cache-control']).toBe('private, no-store');
  expect(got.headers()['x-content-type-options']).toBe('nosniff');
  expect(got.headers()['content-disposition']).toContain('attachment;');
  expect(await got.body()).toEqual(png);
  const [, signature] = token.split('.');
  const stale = `${Math.floor(Date.now() / 1000) - 1}.${signature}`;
  expect(
    (
      await owner.api.post(route, { headers: first.headers, data: { action: 'download', token: stale } })
    ).status(),
  ).toBe(403);

  const act = (data: object) => owner.api.post('/api/workspace', { headers: first.headers, data });
  const invited = await act({ action: 'invite', role: 'agent', email: 'attachment-agent@example.test' });
  expect(invited.ok()).toBeTruthy();
  const invite = new URL((await invited.json()).url).hash.split('.')[1];
  expect(
    (
      await agent.api.post('/api/workspace', {
        headers: first.headers,
        data: { action: 'join', token: invite },
      })
    ).ok(),
  ).toBeTruthy();
  expect((await agent.api.get(fileList, { headers: first.headers })).status()).toBe(404);
  expect(
    (
      await act({
        action: 'assign',
        conversation: first.conversation,
        member: agent.user,
        note: 'Better placed to help',
      })
    ).ok(),
  ).toBeTruthy();
  expect(
    (await agent.api.post(route, { headers: first.headers, data: { action: 'download', token } })).status(),
  ).toBe(403);
  const grant = await agent.api.post(route, { headers: first.headers, data: { action: 'grant' } });
  expect(grant.ok()).toBeTruthy();
  const ownToken = (await grant.json()).token;
  expect((await act({ action: 'revoke', member: agent.user })).ok()).toBeTruthy();
  const late = () =>
    agent.api
      .post(route, { headers: first.headers, data: { action: 'download', token: ownToken } })
      .then((response) => response.status());
  expect(await late()).toBe(401);
  await agent.api.post('/api/auth/sign-in/email', {
    data: { email: 'attachment-agent@example.test', password: 'only-a-local-attachments-fixture' },
  });
  expect(await late()).toBe(403);
});
