import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { Overview } from '../src/reports/overview';
import { whole } from './whole';

test('5.01–5.03 · overview counts manual first replies and distinct converted opportunities using authorized records', async ({
  playwright,
  baseURL,
}) => {
  async function signup(name: string, email: string) {
    const client = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL! } });
    const result = await client.post('/api/auth/sign-up/email', {
      data: { name, email, password: 'manager-report-only-example-2026' },
    });
    expect(result.status(), await result.text()).toBe(200);
    return client;
  }

  const ownerEmail = 'report-owner@example.test';
  const agentEmail = 'report-agent@example.test';
  const managerEmail = 'report-manager@example.test';
  const owner = await signup('Report owner', ownerEmail);
  const agent = await signup('Report agent', agentEmail);
  const manager = await signup('Report manager', managerEmail);

  const api = async (data: object, headers?: Record<string, string>) => {
    const response = await owner.post('/api/workspace', { data, headers });
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  };
  const { id: workspace } = await api({
    action: 'create',
    name: 'Report test workspace',
    locale: 'en',
    timeZone: 'Europe/London',
    currency: 'GBP',
    template: 'education',
  });
  const headers = { 'x-workspace': workspace };
  // Waits count opening hours, so a business that never closes gives the same figures at every hour of the week.
  await api(
    {
      action: 'escalation-policy',
      policy: {
        hours: [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, opens: '00:00', closes: '00:00' })),
        holidays: [],
        warningMinutes: 5,
        escalationMinutes: 10,
      },
    },
    headers,
  );
  const reportPath = '/api/reports/overview';
  const report = async (query = '', client = owner): Promise<Overview> => {
    const response = await client.get(`${reportPath}${query}`, { headers });
    expect(response.status(), await response.text()).toBe(200);
    expect(response.headers()['cache-control']).toBe('no-store');
    return response.json();
  };

  expect((await agent.get(reportPath, { headers })).status()).toBe(403);
  const { conversations, messages, products, staff } = await whole(owner, workspace);
  const conversation = conversations[0].id as string;
  const product = products[0].id as string;
  const ownerId = staff[0].user_id as string;
  const initial = await report();
  expect(initial.firstReply).toMatchObject({ replies: 0, meanSeconds: null, medianSeconds: null });
  expect(initial.pending).toMatchObject({ unanswered: 1, oldestUnansweredAt: expect.any(String) });

  const note = await api(
    {
      action: 'reply',
      conversation,
      text: 'Private review',
      private: true,
      lastMessage: messages[0].id,
      request: crypto.randomUUID(),
    },
    headers,
  );
  expect((await report()).pending.unanswered).toBe(1);

  const opportunities: string[] = [];
  for (let index = 0; index < 10; index += 1) {
    const { id } = await api({ action: 'opportunity', conversation, name: `Deal ${index}` }, headers);
    opportunities.push(id);
  }
  const quotes = [];
  for (const opportunity of [opportunities[0], opportunities[1], opportunities[0]]) {
    quotes.push(await api({ action: 'quote', opportunity, product }, headers));
  }
  await api(
    {
      action: 'reply',
      conversation,
      text: quotes.map(({ url }) => url).join('\n'),
      lastMessage: note.id,
      request: crypto.randomUUID(),
    },
    headers,
  );

  for (const [role, email, client] of [
    ['agent', agentEmail, agent],
    ['manager', managerEmail, manager],
  ] as const) {
    const invitation = await api({ action: 'invite', role, email }, headers);
    const token = new URL(invitation.url).hash.split('.')[1];
    const result = await client.post('/api/workspace', { data: { action: 'join', token }, headers });
    expect(result.status(), await result.text()).toBe(200);
  }
  expect((await agent.get(reportPath, { headers })).status()).toBe(403);
  const staffAfterInvite = (await (await owner.get('/api/workspace', { headers })).json()).staff;
  await api(
    {
      action: 'assign',
      conversation,
      member: staffAfterInvite.find(({ role }: { role: string }) => role === 'agent').user_id,
      note: 'Better placed to help',
    },
    headers,
  );
  for (const { ref } of quotes.slice(0, 2)) await api({ action: 'sandbox-payment', ref }, headers);

  const timestamp = String(Math.floor(Date.now() / 1000));
  const ref = quotes[0].ref;
  const raw = JSON.stringify({
    id: 'report-refund-event',
    ref,
    occurredAt: new Date().toISOString(),
    event: 'refund',
    amount: 2000,
    currency: 'GBP',
    orderId: `demo-${ref}`,
    refundId: 'report-refund',
  });
  const created = await owner.post('/api/integrations', {
    headers,
    data: { action: 'new-commerce-key', stopOldKey: false },
  });
  const { key } = await created.json();
  const signature = createHmac('sha256', key).update(`${timestamp}.${raw}`).digest('hex');
  const result = await owner.post(`/api/webhooks/merchant/${workspace}`, {
    data: raw,
    headers: {
      'x-event-time': timestamp,
      'x-event-signature': signature,
      'content-type': 'application/json',
    },
  });
  expect(await result.json()).toMatchObject({ status: 'applied' });

  const after = await report('?grain=week&channel=Demo%20inbox', manager);
  expect(after).toMatchObject({
    timeZone: 'Europe/London',
    grain: 'week',
    conversion: { opportunities: 10, converted: 2, provisional: 10 },
    firstReply: { replies: 1, under60Minutes: 1 },
    pending: { unanswered: 0, oldestUnansweredAt: null },
    receipts: [{ currency: 'GBP', orders: 2, grossMinor: '20000', refundsMinor: '2000', netMinor: '18000' }],
    staffReceipts: [{ staffId: ownerId, staffName: 'Report owner', netMinor: '18000' }],
    quality: { sent: 1, judged: 0, wrong: 0 },
    satisfaction: { asked: 0, answered: 0, mean: null },
  });
  expect(after.firstReply.meanSeconds).toBeGreaterThan(1100);
  expect(after.firstReply.medianSeconds).toBe(after.firstReply.meanSeconds);
  expect(after.buckets.reduce((sum, bucket) => sum + bucket.settledOrders, 0)).toBe(2);
  expect(JSON.stringify(after)).not.toContain(conversations[0].phone);

  await api({ action: 'sandbox-payment', ref: quotes[2].ref }, headers);
  const repeat = await report();
  expect(repeat.conversion.converted).toBe(2);
  expect(repeat.receipts[0]).toMatchObject({ orders: 3, netMinor: '28000' });
  expect((await report('?channel=Unknown%20channel')).receipts).toEqual([]);
  expect((await report('?from=2001-01-01&through=2001-01-01')).conversion.opportunities).toBe(0);
  expect((await owner.get(`${reportPath}?from=2001-01-01&through=2002-01-01`, { headers })).status()).toBe(
    400,
  );
});
