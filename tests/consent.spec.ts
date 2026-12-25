import { expect, test, type APIRequestContext } from '@playwright/test';
import type { ConsentView } from '../src/consent';
import { whole } from './whole';

test('3.06 · scoped consent preserves withdrawals and allows independent manual support replies', async ({
  playwright,
  baseURL,
}) => {
  async function account(label: string) {
    const email = `consent-${label}@example.test`;
    const client = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL! } });
    const response = await client.post('/api/auth/sign-up/email', {
      data: {
        name: `Consent ${label}`,
        email,
        password: 'consent-local-test-password',
      },
    });
    expect(response.status(), await response.text()).toBe(200);
    return { client, email, id: (await response.json()).user.id as string };
  }
  const owner = await account('owner');
  const agent = await account('agent');
  const finance = await account('finance');
  const other = await account('other');

  async function workspace(client: APIRequestContext, name: string) {
    const response = await client.post('/api/workspace', {
      data: { action: 'create', name, locale: 'en', currency: 'GBP', template: 'retail' },
    });
    expect(response.status(), await response.text()).toBe(200);
    return (await response.json()).id as string;
  }
  const first = await workspace(owner.client, 'Consent A');
  const second = await workspace(other.client, 'Consent B');
  const headers = { 'x-workspace': first };
  const snapshot = await whole(owner.client, first);
  const conversation = snapshot.conversations[0].id as string;
  const path = `/api/consent?conversation=${conversation}`;
  const act = async (data: object) => {
    const response = await owner.client.post('/api/workspace', { data, headers });
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  };
  const record = (client: APIRequestContext, data: object) => client.post(path, { data, headers });
  const read = async (client = owner.client): Promise<ConsentView> => {
    const response = await client.get(path, { headers });
    expect(response.status(), await response.text()).toBe(200);
    expect(response.headers()['cache-control']).toBe('no-store');
    return response.json();
  };

  expect(await read()).toEqual({
    current: { marketing: null, 'sales-followup': null, ads: null },
    history: [],
  });
  expect((await other.client.get(path, { headers })).status()).toBe(403);
  expect((await other.client.get(path, { headers: { 'x-workspace': second } })).status()).toBe(404);
  expect(
    (await record(owner.client, { purpose: 'marketing', status: 'opt-in', source: '   ' })).status(),
  ).toBe(400);
  const verifiedAt = new Date(Date.now() - 60_000).toISOString();
  const initial = await record(owner.client, {
    purpose: 'marketing',
    status: 'opt-in',
    source: 'Customer approved offers in the conversation',
    verifiedAt,
  });
  expect(initial.status(), await initial.text()).toBe(200);

  for (const [guest, role] of [
    [agent, 'agent'],
    [finance, 'finance'],
  ] as const) {
    const invitation = await act({ action: 'invite', role, email: guest.email });
    const token = new URL(invitation.url).hash.split('.')[1];
    const response = await guest.client.post('/api/workspace', { data: { action: 'join', token }, headers });
    expect(response.status(), await response.text()).toBe(200);
  }
  expect((await finance.client.get(path, { headers })).status()).toBe(403);
  expect(
    (await record(finance.client, { purpose: 'marketing', status: 'opt-out', source: 'Fixture' })).status(),
  ).toBe(403);
  expect((await agent.client.get(path, { headers })).status()).toBe(404);
  await act({ action: 'assign', conversation, member: agent.id, note: 'Better placed to help' });
  const withdrawn = await record(agent.client, {
    purpose: 'marketing',
    status: 'opt-out',
    source: 'طلب العميل إيقاف الرسائل التسويقية',
    verifiedAt,
  });
  expect(withdrawn.status(), await withdrawn.text()).toBe(200);
  const late = await record(owner.client, {
    purpose: 'marketing',
    status: 'opt-in',
    source: 'Earlier consent copied late',
    verifiedAt: new Date(Date.now() - 120_000).toISOString(),
  });
  expect(late.status(), await late.text()).toBe(200);
  const stillWithdrawn = await read(agent.client);
  expect(stillWithdrawn.current).toMatchObject({
    marketing: { status: 'opt-out', recordedBy: 'Consent agent' },
    'sales-followup': null,
    ads: null,
  });
  expect(stillWithdrawn.history).toHaveLength(3);
  expect(stillWithdrawn.history[0].status).toBe('opt-in');

  const taken = await act({
    action: 'take',
    conversation,
    from: agent.id,
    note: 'Better placed to help',
  });
  await act({
    action: 'reply',
    conversation,
    text: 'Support reply in the demo inbox',
    lastMessage: taken.note,
    request: crypto.randomUUID(),
  });
  const confirmed = await record(owner.client, {
    purpose: 'marketing',
    status: 'opt-in',
    source: 'Customer explicitly confirmed a new opt-in',
  });
  expect(confirmed.status(), await confirmed.text()).toBe(200);
  const after = await read();
  expect(after.current.marketing?.status).toBe('opt-in');
  expect(after.history).toHaveLength(4);
  expect(after.history.some(({ status }) => status === 'opt-out')).toBeTruthy();
  await act({ action: 'revoke', member: agent.id });
  const left = () => agent.client.get(path, { headers }).then((response) => response.status());
  expect(await left()).toBe(401);
  await agent.client.post('/api/auth/sign-in/email', {
    data: { email: agent.email, password: 'consent-local-test-password' },
  });
  expect(await left()).toBe(403);
});
