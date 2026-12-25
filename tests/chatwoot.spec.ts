import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { person } from './people';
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

test('the account API registers and validates the v4.21 webhook envelope', async () => {
  const transport: typeof fetch = async (url, init) => {
    const request = new Request(url, init);
    expect(request.url).toBe('http://127.0.0.1:3200/api/v1/accounts/17/webhooks');
    expect(request.headers.get('authorization')).toBe('Bearer application-fixture');
    expect(await request.json()).toEqual({
      webhook: {
        name: 'Conversation Sales',
        url: 'https://crm.example.test/api/webhooks/chatwoot',
        subscriptions: [
          'message_created',
          'message_updated',
          'conversation_typing_on',
          'conversation_typing_off',
        ],
      },
    });
    return Response.json({
      payload: { webhook: { id: 5, account_id: 17, secret: 'webhook-fixture-signing-secret' } },
    });
  };
  const api = new Chatwoot('http://127.0.0.1:3200', transport);
  await expect(
    api.subscribeEvents(17, 'application-fixture', 'https://crm.example.test/api/webhooks/chatwoot'),
  ).resolves.toMatchObject({ id: 5, account_id: 17 });
});

test('signed Chatwoot deliveries are scoped, durable, replay-safe and stripped of message content', async () => {
  const alpha = crypto.randomUUID();
  const beta = crypto.randomUUID();
  const key = 'chatwoot-fixture-signing-secret-alpha';
  const settings = {
    STARTUP_DB: 'memory://',
    AUTH_SECRET: 'chatwoot-event-test-fake-auth-secret',
    CRM_DATABASE_URL: process.env.CRM_TEST_DATABASE_URL,
    CRM_AUTH_DATABASE_URL: process.env.CRM_TEST_AUTH_DATABASE_URL,
  };
  const previous = Object.fromEntries(Object.keys(settings).map((name) => [name, process.env[name]]));
  const set = (values: Record<string, string | undefined>) => {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  set(settings);
  const { POST } = await import('../app/api/webhooks/chatwoot/[workspace]/route');
  const { scoped } = await import('../src/db');
  const { integrations } = await import('../src/integrations');
  const owner = (await person('Chatwoot owner')).id;
  try {
    for (const [workspace, account, inbox, secret] of [
      [alpha, 17, 9, key],
      [beta, 18, 10, 'chatwoot-fixture-signing-secret-beta'],
    ] as const) {
      await scoped('', workspace, async (tx) => {
        await tx.query('insert into workspaces (id,name,locale,currency) values ($1,$2,$3,$4)', [
          workspace,
          'Provider test tenant',
          'en',
          'USD',
        ]);
        await tx.query(
          "insert into memberships (workspace_id,user_id,role,name) values ($1,$2,'owner','Owner')",
          [workspace, owner],
        );
      });
      await integrations(owner, workspace, {
        action: 'connect-chatwoot',
        account,
        inboxes: [inbox],
        secret,
      });
    }
    const sample = {
      event: 'message_created',
      id: 33,
      account: { id: 17 },
      inbox: { id: 9 },
      conversation: { id: 7, inbox_id: 9, account: { id: 17 } },
      message_type: 'outgoing',
      status: 'sent',
      private: false,
      created_at: '2026-01-09T09:07:06.111Z',
      content: 'سلام 📎',
      sender: { phone_number: '+10000000000' },
      workspace: beta,
    };
    const deliver = (
      body: string,
      options: { signedBody?: string; timestamp?: string; delivery?: string; workspace?: string } = {},
    ) => {
      const ts = options.timestamp ?? String(Math.floor(Date.now() / 1000));
      const signature = createHmac('sha256', key)
        .update(`${ts}.${options.signedBody ?? body}`)
        .digest('hex');
      return POST(
        new Request(`${process.env.CRM_TEST_ORIGIN}/api/webhooks/chatwoot`, {
          method: 'POST',
          body,
          headers: {
            'x-chatwoot-timestamp': ts,
            'x-chatwoot-signature': `sha256=${signature}`,
            'x-chatwoot-delivery': options.delivery ?? crypto.randomUUID(),
          },
        }),
        { params: Promise.resolve({ workspace: options.workspace ?? alpha }) },
      );
    };
    const raw = JSON.stringify(sample);
    const initial = crypto.randomUUID();
    const receipt = await deliver(raw, { delivery: initial });
    expect(receipt.status).toBe(200);
    expect(await receipt.json()).toEqual({ status: 'received' });
    expect(await (await deliver(raw)).json()).toEqual({ status: 'duplicate' });
    expect(
      await (
        await deliver(JSON.stringify({ ...sample, content: 'Same creation, reshaped snapshot' }))
      ).json(),
    ).toEqual({ status: 'duplicate' });
    const updated = JSON.stringify({ ...sample, event: 'message_updated', status: 'delivered' });
    const later = await Promise.all([deliver(updated), deliver(updated)]);
    expect(
      (await Promise.all(later.map((response) => response.json()))).map(({ status }) => status).sort(),
    ).toEqual(['duplicate', 'received']);

    expect(
      (await deliver(JSON.stringify({ ...sample, content: 'Modified' }), { signedBody: raw })).status,
    ).toBe(401);
    expect((await deliver(raw, { timestamp: String(Math.floor(Date.now() / 1000) - 301) })).status).toBe(401);
    expect((await deliver(JSON.stringify({ ...sample, account: { id: 18 } }))).status).toBe(403);
    expect((await deliver(raw, { workspace: beta })).status).toBe(401);
    expect((await deliver(raw, { workspace: crypto.randomUUID() })).status).toBe(401);
    expect((await deliver(JSON.stringify({ ...sample, inbox: { id: 10 } }))).status).toBe(403);
    expect(
      (
        await deliver(
          JSON.stringify({ ...sample, conversation: { ...sample.conversation, account: { id: 18 } } }),
        )
      ).status,
    ).toBe(403);
    expect((await deliver(JSON.stringify({ ...sample, content: 'x'.repeat(2 * 1024 * 1024) }))).status).toBe(
      413,
    );

    const query = (workspace: string) =>
      scoped('', workspace, (tx) => tx.query('select * from chatwoot_events order by event_name'));
    const result = await query(alpha);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({
      workspace_id: alpha,
      delivery_id: initial,
      event_name: 'message_created',
      status: 'sent',
      source_created_at: new Date(sample.created_at),
    });
    expect(result.rows[1]).toMatchObject({ event_name: 'message_updated', status: 'delivered' });
    expect(JSON.stringify(result.rows)).not.toContain(sample.content);
    expect(JSON.stringify(result.rows)).not.toContain(sample.sender.phone_number);
    expect((await query(beta)).rows).toEqual([]);
    expect((await query('')).rows).toEqual([]);

    const { connected } = await integrations(owner, alpha);
    await integrations(owner, alpha, { action: 'disconnect', id: connected[0].id });
    expect((await deliver(raw)).status).toBe(401);
  } finally {
    set(previous);
  }
});
