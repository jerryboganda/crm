import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('0.10 · an edited reply and a verified payment credit one sale and suppress only its reminder', async ({
  playwright,
}) => {
  const baseURL = process.env.CRM_TEST_ORIGIN!;
  async function signup(name: string) {
    const client = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
    const credentials = { email: `${name}@example.test`, password: 'only-a-local-test-password-2026' };
    expect((await client.post('/api/auth/sign-up/email', { data: { name, ...credentials } })).status()).toBe(
      200,
    );
    expect((await client.post('/api/auth/sign-out', { data: {} })).status()).toBe(200);
    expect((await client.post('/api/auth/sign-in/email', { data: credentials })).status()).toBe(200);
    return client;
  }
  const edu = await signup('Education');
  const retail = await signup('Retail');
  const provision = async (client: typeof edu, name: string, template: string) => {
    const result = await client.post('/api/workspace', {
      data: { action: 'create', name, locale: 'en', currency: 'GBP', template },
    });
    expect(result.status(), await result.text()).toBe(200);
    return (await result.json()).id as string;
  };
  const eduId = await provision(edu, 'Synthetic Education', 'education');
  const retailId = await provision(retail, 'Synthetic Retail', 'retail');
  const blankId = await provision(retail, 'Blank', 'blank');
  const read = async (client: typeof edu, workspace: string) => {
    const result = await client.get('/api/workspace', { headers: { 'x-workspace': workspace } });
    expect(result.status(), await result.text()).toBe(200);
    return result.json();
  };
  const act = async (data: object, status = 200) => {
    const result = await edu.post('/api/workspace', { headers: { 'x-workspace': eduId }, data });
    expect(result.status(), await result.text()).toBe(status);
    return result.json();
  };
  const a = await read(edu, eduId);
  const b = await read(retail, retailId);
  const blank = await read(retail, blankId);
  expect(blank.conversations).toEqual([]);
  expect(blank.products).toEqual([]);
  expect(a.conversations[0].phone).toBe(b.conversations[0].phone);
  expect(a.products[0].sku).toBe(b.products[0].sku);
  expect(a.products[0].amount).toBe(10000);
  expect(b.products[0].amount).toBe(2500);
  expect((await edu.get('/api/workspace', { headers: { 'x-workspace': retailId } })).status()).toBe(403);
  await act({ action: 'opportunity', conversation: b.conversations[0].id, name: 'Forbidden' }, 404);
  const conversation = a.conversations[0].id;
  const one = await act({ action: 'opportunity', conversation, name: 'First enquiry' });
  const two = await act({ action: 'opportunity', conversation, name: 'Second enquiry' });
  await act({ action: 'quote', opportunity: one.id, product: b.products[0].id }, 404);
  const quote = await act({ action: 'quote', opportunity: one.id, product: a.products[0].id });
  await act({ action: 'sandbox-payment', ref: quote.ref }, 409);
  const reminder = (opportunity: string) =>
    act({ action: 'followup', opportunity, due: '2040-01-01T10:00:00Z', note: 'Call tomorrow' });
  await reminder(one.id);
  await reminder(two.id);
  await act({
    action: 'reply',
    conversation,
    text: `I checked the offer. Here is your sandbox checkout: ${quote.url}`,
    lastMessage: a.messages[0].id,
    request: crypto.randomUUID(),
  });
  const agent = await signup('Agent');
  const invitation = await act({ action: 'invite', role: 'agent', email: 'agent@example.test' });
  const invitationToken = new URL(invitation.url).hash.split('.')[1];
  const accept = (client: typeof edu) =>
    client.post('/api/workspace', {
      headers: { 'x-workspace': eduId },
      data: { action: 'join', token: invitationToken },
    });
  expect((await accept(retail)).status()).toBe(403);
  expect((await accept(agent)).status()).toBe(200);
  expect((await accept(agent)).status()).toBe(403);
  expect((await read(agent, eduId)).conversations).toEqual([]);
  const ownerView = await read(edu, eduId);
  const agentMember = ownerView.staff.find((person: { role: string }) => person.role === 'agent');
  const independent = ownerView.tasks.find(
    (row: { opportunity_id: string }) => row.opportunity_id === two.id,
  );
  const reschedule = {
    action: 'followup',
    opportunity: two.id,
    task: independent.id,
    due: '2040-01-02T10:00:00Z',
    note: 'Call on the second day',
    assignedTo: agentMember.user_id,
  };
  await act(reschedule, 404);
  await act({ action: 'assign', conversation, member: agentMember.user_id });
  await act(reschedule);
  const assigned = await read(agent, eduId);
  expect(assigned.conversations[0].id).toBe(conversation);
  expect(assigned.tasks).toMatchObject([
    { id: independent.id, owner_id: agentMember.user_id, note: 'Call on the second day' },
  ]);
  expect((await read(edu, eduId)).summary.sales).toBe(0);
  expect((await edu.post(`/api/webhooks/merchant/${eduId}`, { data: { ref: quote.ref } })).status()).toBe(
    401,
  );
  await act({ action: 'sandbox-payment', ref: quote.ref });
  await act({ action: 'sandbox-payment', ref: quote.ref });
  const after = await read(edu, eduId);
  expect(after.messages.at(-1).text).toContain('I checked the offer');
  expect(after.summary).toMatchObject({ sales: 1, net: [{ currency: 'GBP', amount: 10000 }] });
  expect(after.orders).toHaveLength(1);
  expect(after.opportunities.find((row: { id: string }) => row.id === one.id).stage).toBe('Paid');
  expect(after.opportunities.find((row: { id: string }) => row.id === one.id).sales_owner).toBe(
    a.conversations[0].assignee,
  );
  expect(after.tasks.map((row: { status: string }) => row.status).sort()).toEqual(['cancelled', 'scheduled']);
  expect(after.tasks.find((row: { opportunity_id: string }) => row.opportunity_id === two.id).status).toBe(
    'scheduled',
  );
  expect((await read(retail, retailId)).summary.sales).toBe(0);
  for (const [client, workspace, receipts] of [
    [edu, eduId, [{ currency: 'GBP', netMinor: '10000' }]],
    [retail, retailId, []],
  ] as const) {
    const reported = await client.get('/api/reports/overview', { headers: { 'x-workspace': workspace } });
    expect((await reported.json()).receipts).toMatchObject([...receipts]);
  }

  const eventTime = new Date().toISOString();
  const event = { ref: quote.ref, orderId: `demo-${quote.ref}`, occurredAt: eventTime, currency: 'GBP' };
  const signingKey = async (client: typeof edu, workspace: string) => {
    const result = await client.post('/api/integrations', {
      headers: { 'x-workspace': workspace },
      data: { action: 'new-commerce-key', stopOldKey: false },
    });
    expect(result.status(), await result.text()).toBe(200);
    return (await result.json()).key as string;
  };
  const signingKeys: Record<string, string> = {
    [eduId]: await signingKey(edu, eduId),
    [retailId]: await signingKey(retail, retailId),
  };
  async function deliver(workspace: string, payload: object, signingWorkspace = workspace) {
    const raw = JSON.stringify(payload);
    const time = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', signingKeys[signingWorkspace])
      .update(`${time}.${raw}`)
      .digest('hex');
    const response = await edu.post(`/api/webhooks/merchant/${workspace}`, {
      data: raw,
      headers: { 'x-event-time': time, 'x-event-signature': signature, 'content-type': 'application/json' },
    });
    return { code: response.status(), ...(await response.json()) };
  }
  const partial = { ...event, id: 'partial-refund', event: 'refund', refundId: 'refund-1', amount: 2000 };
  expect(await deliver(retailId, partial, eduId)).toMatchObject({ code: 401 });
  expect(await deliver(eduId, partial)).toMatchObject({ status: 'applied' });
  expect(await deliver(eduId, { ...partial, id: 'second-delivery-id' })).toMatchObject({ status: 'ignored' });
  expect(
    await deliver(eduId, { ...event, id: 'stale-checkout', event: 'checkout', amount: 10000 }),
  ).toMatchObject({ status: 'ignored' });
  expect((await read(edu, eduId)).summary).toMatchObject({
    sales: 1,
    net: [{ currency: 'GBP', amount: 8000 }],
  });
  expect(
    await deliver(eduId, { ...event, id: 'activation', event: 'fulfilment', amount: 10000 }),
  ).toMatchObject({ status: 'applied' });
  const fulfilled = await read(edu, eduId);
  expect(fulfilled.orders[0]).toMatchObject({ status: 'fulfilled', refunded: 2000 });
  expect(fulfilled.opportunities.find((row: { id: string }) => row.id === one.id).stage).toBe('Active');

  const retailAct = async (data: object) => {
    const result = await retail.post('/api/workspace', { headers: { 'x-workspace': retailId }, data });
    expect(result.status(), await result.text()).toBe(200);
    return result.json();
  };
  const other = await retailAct({
    action: 'opportunity',
    conversation: b.conversations[0].id,
    name: 'Retail Opportunity',
  });
  await retailAct({ action: 'product', sku: 'SAMPLE-001', name: '=1+1 "Synthetic tote"', amount: 2500 });
  const otherQuote = await retailAct({ action: 'quote', opportunity: other.id, product: b.products[0].id });
  await retailAct({
    action: 'reply',
    conversation: b.conversations[0].id,
    text: otherQuote.url,
    lastMessage: b.messages[0].id,
    request: crypto.randomUUID(),
  });
  const otherEvent = { ...event, ref: otherQuote.ref, occurredAt: new Date().toISOString() };
  expect(
    await deliver(retailId, { ...otherEvent, id: 'wrong-retail-price', event: 'payment', amount: 10000 }),
  ).toMatchObject({ status: 'needs_review' });
  expect((await read(retail, retailId)).summary.sales).toBe(0);
  expect(
    await deliver(retailId, {
      ...otherEvent,
      id: 'retail-future-refund',
      event: 'refund',
      amount: 100,
      refundId: 'refund-1',
    }),
  ).toMatchObject({ status: 'pending' });
  expect(
    await deliver(retailId, { ...otherEvent, id: 'paid-retail', event: 'payment', amount: 2500 }),
  ).toMatchObject({ status: 'applied' });
  expect((await read(retail, retailId)).summary).toMatchObject({
    sales: 1,
    net: [{ currency: 'GBP', amount: 2400 }],
  });
  expect((await read(edu, eduId)).summary).toMatchObject({
    sales: 1,
    net: [{ currency: 'GBP', amount: 8000 }],
  });
  const exportSales = (client: typeof edu, workspace: string) =>
    client.post('/api/exports/sales', { headers: { 'x-workspace': workspace } });
  expect((await exportSales(agent, eduId)).status()).toBe(403);
  expect((await exportSales(edu, retailId)).status()).toBe(403);
  const csv = await exportSales(retail, retailId);
  expect(csv.status()).toBe(200);
  expect(csv.headers()['cache-control']).toBe('no-store');
  const exported = await csv.text();
  expect(exported).toContain('"\'=1+1 ""Synthetic tote"""');
  expect(exported).toContain('2500,100,2400');
  expect(exported).not.toContain('Sample study pack');
  expect(exported).not.toContain(b.conversations[0].phone);
  const competingQuotes: { url: string; ref: string }[] = [];
  for (const name of ['Second retail offer', 'Third retail offer']) {
    const opportunity = await retailAct({ action: 'opportunity', conversation: b.conversations[0].id, name });
    competingQuotes.push(
      await retailAct({ action: 'quote', opportunity: opportunity.id, product: b.products[0].id }),
    );
  }
  await retailAct({
    action: 'reply',
    conversation: b.conversations[0].id,
    text: competingQuotes.map(({ url }) => url).join('\n'),
    lastMessage: (await read(retail, retailId)).messages.at(-1).id,
    request: crypto.randomUUID(),
  });
  const settled = await Promise.all(
    competingQuotes.map(({ ref }, index) =>
      deliver(retailId, {
        ...otherEvent,
        id: `concurrent-retail-${index}`,
        ref,
        occurredAt: new Date().toISOString(),
        orderId: 'shared-concurrent-retail-order',
        event: 'payment',
        amount: 2500,
      }),
    ),
  );
  expect(settled.map(({ status }) => status).sort()).toEqual(['applied', 'needs_review']);
  expect((await read(retail, retailId)).summary).toMatchObject({
    sales: 2,
    net: [{ currency: 'GBP', amount: 4900 }],
  });
  await act({ action: 'revoke', member: agentMember.user_id });
  expect((await agent.get('/api/workspace', { headers: { 'x-workspace': eduId } })).status()).toBe(403);
});
