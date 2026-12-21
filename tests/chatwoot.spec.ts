import { expect, test } from '@playwright/test';
import { Chatwoot } from '../src/chatwoot';

test('0.01 · Chatwoot v4.21 application and platform requests use separate documented credentials', async () => {
  const calls: { url: string; method: string; token: string | null; body: unknown; redirect: string }[] = [];
  const transport: typeof fetch = async (url, init) => {
    const request = new Request(url, init);
    calls.push({
      url: request.url,
      method: request.method,
      token: request.headers.get('authorization'),
      body: await request.json(),
      redirect: request.redirect,
    });
    return Response.json({ id: 17, content: 'Synthetic reply', private: false });
  };
  const api = new Chatwoot('http://127.0.0.1:3200', transport);
  await api.createAccount('platform-fixture', 'Synthetic demo');
  await api.reply(17, 'application-fixture', 2, 'Synthetic reply');
  expect(calls).toEqual([
    {
      url: 'http://127.0.0.1:3200/platform/api/v1/accounts',
      method: 'POST',
      token: 'Bearer platform-fixture',
      body: { name: 'Synthetic demo' },
      redirect: 'error',
    },
    {
      url: 'http://127.0.0.1:3200/api/v1/accounts/17/conversations/2/messages',
      method: 'POST',
      token: 'Bearer application-fixture',
      body: { content: 'Synthetic reply', message_type: 'outgoing', private: false },
      redirect: 'error',
    },
  ]);
  await expect(api.createTestInbox(17, 'application-fixture', 'Malformed fixture')).rejects.toThrow(
    /inbox_identifier/,
  );
});
