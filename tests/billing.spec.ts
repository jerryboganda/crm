import { expect, test, type APIRequestContext } from '@playwright/test';
import type { BillingView } from '../src/billing';
import { whole } from './whole';

test('S2.01 and S2.04 · a no-charge trial enforces a scoped seat limit independently of merchant receipts', async ({
  playwright,
  baseURL,
}) => {
  async function signup(name: string, email: string) {
    const client = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL! } });
    const response = await client.post('/api/auth/sign-up/email', {
      data: { name, email, password: 'billing-demo-test-password-2026' },
    });
    expect(response.status(), await response.text()).toBe(200);
    return client;
  }
  async function provision(client: APIRequestContext, template: string) {
    const response = await client.post('/api/workspace', {
      data: {
        action: 'create',
        name: `Billing ${template}`,
        locale: 'en',
        timeZone: 'UTC',
        currency: 'GBP',
        template,
      },
    });
    expect(response.status(), await response.text()).toBe(200);
    return (await response.json()).id as string;
  }

  const owner = await signup('Billing owner', 'billing-owner@example.test');
  const guests = await Promise.all(
    ['first', 'second'].map(async (label) => {
      const name = `Billing guest ${label}`;
      const email = `billing-guest-${label}@example.test`;
      return { name, email, client: await signup(name, email) };
    }),
  );
  const workspace = await provision(owner, 'retail');
  const otherWorkspace = await provision(guests[0].client, 'blank');
  const headers = { 'x-workspace': workspace };
  const endpoint = '/api/billing';
  const act = async (data: object) => {
    const response = await owner.post('/api/workspace', { headers, data });
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  };
  const billing = async (client = owner, id = workspace): Promise<BillingView> => {
    const response = await client.get(endpoint, { headers: { 'x-workspace': id } });
    expect(response.status(), await response.text()).toBe(200);
    expect(response.headers()['cache-control']).toBe('no-store');
    return response.json();
  };
  const change = async (data: object, status = 200) => {
    const response = await owner.post(endpoint, { headers, data });
    expect(response.status(), await response.text()).toBe(status);
    return response.json();
  };
  expect(await billing()).toMatchObject({ seatsUsed: 1, trial: null, standing: 'open' });
  expect((await guests[0].client.get(endpoint, { headers })).status()).toBe(403);
  expect(
    (
      await owner.post(endpoint, {
        headers: { ...headers, origin: 'https://example.test' },
        data: { action: 'start' },
      })
    ).status(),
  ).toBe(403);
  const started = await change({ action: 'start', seatLimit: 1 });
  expect(started.trial).toMatchObject({ status: 'active', seatLimit: 1 });
  expect(Date.parse(started.trial.endsAt) - Date.parse(started.trial.startedAt)).toBe(14 * 86_400_000);
  expect((await change({ action: 'start', seatLimit: 5 })).trial).toEqual(started.trial);
  expect(await billing(guests[0].client, otherWorkspace)).toMatchObject({
    seatsUsed: 1,
    trial: null,
    standing: 'open',
  });

  const invitations: string[] = [];
  for (const guest of guests) {
    const invite = await act({ action: 'invite', email: guest.email, role: 'agent' });
    invitations.push(new URL(invite.url).hash.split('.')[1]);
  }
  const join = (index: number) =>
    guests[index].client.post('/api/workspace', {
      headers,
      data: { action: 'join', token: invitations[index] },
    });
  const full = await join(0);
  expect(full.status()).toBe(409);
  expect(await full.json()).toEqual({ error: 'seatLimit' });
  await change({ action: 'seat-limit', seatLimit: 2 });
  const concurrent = await Promise.all([join(0), join(1)]);
  const winner = concurrent.findIndex((response) => response.status() === 200);
  expect(concurrent.map((response) => response.status()).sort()).toEqual([200, 409]);
  expect(await change({ action: 'seat-limit', seatLimit: 1 }, 409)).toEqual({ error: 'seatLimit' });
  expect((await guests[winner].client.get(endpoint, { headers })).status()).toBe(403);
  const snapshot = await whole(owner, headers['x-workspace']);
  const member = snapshot.staff.find(({ name }: { name: string }) => name === guests[winner].name);
  await act({ action: 'revoke', member: member.user_id });
  expect((await join(1 - winner)).status()).toBe(200);
  const capacityBeforePayment = await billing();
  expect(capacityBeforePayment).toMatchObject({ seatsUsed: 2, trial: { seatLimit: 2 } });

  const conversation = snapshot.conversations[0].id;
  const opportunity = await act({ action: 'opportunity', conversation, name: 'Merchant checkout' });
  const quote = await act({ action: 'quote', opportunity: opportunity.id, product: snapshot.products[0].id });
  await act({
    action: 'reply',
    conversation,
    text: quote.url,
    lastMessage: snapshot.messages[0].id,
    request: crypto.randomUUID(),
  });
  await act({ action: 'sandbox-payment', ref: quote.ref });
  const after = await whole(owner, headers['x-workspace']);
  expect(after.received).toEqual({ sales: 1, net: [{ currency: 'GBP', amount: 2500 }] });
  const { standing, seatsUsed, trial, subscription, invoices } = await billing();
  expect({ standing, seatsUsed, trial, subscription, invoices }).toEqual({
    standing: 'trial',
    seatsUsed: 2,
    trial: capacityBeforePayment.trial,
    subscription: null,
    invoices: [],
  });
});
