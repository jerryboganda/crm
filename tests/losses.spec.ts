import { expect, test } from '@playwright/test';
import type { LossReport } from '../src/reports/losses';
import { whole } from './whole';

test('5.06 · a closed opportunity keeps its loss reason and links a later verified sale after reopening', async ({
  request,
}) => {
  const base = { origin: process.env.CRM_TEST_ORIGIN! };
  const signup = await request.post('/api/auth/sign-up/email', {
    headers: base,
    data: {
      name: 'Loss owner',
      email: 'loss-owner@example.test',
      password: 'a-demo-strong-password-2026',
    },
  });
  expect(signup.status(), await signup.text()).toBe(200);
  const created = await request.post('/api/workspace', {
    headers: base,
    data: {
      action: 'create',
      name: 'Lost and recovered',
      locale: 'en',
      currency: 'GBP',
      template: 'retail',
    },
  });
  expect(created.status(), await created.text()).toBe(200);
  const headers = { ...base, 'x-workspace': (await created.json()).id };
  const read = () => whole(request, headers['x-workspace']);
  const losses = async () => {
    const answer = await request.get('/api/reports/losses', { headers });
    const { rows }: LossReport = await answer.json();
    return rows.map(({ reason, lost, reopened, recovered }) => ({ reason, lost, reopened, recovered }));
  };
  const act = async (data: object, status = 200) => {
    const result = await request.post('/api/workspace', { headers, data });
    expect(result.status(), await result.text()).toBe(status);
    return result.json();
  };
  const start = await read();
  const conversation = start.conversations[0].id;
  const one = await act({ action: 'opportunity', conversation, name: 'First deal' });
  const two = await act({ action: 'opportunity', conversation, name: 'Independent deal' });
  await act({ action: 'stage', opportunity: one.id, stage: 'Interested' });
  const quote = await act({ action: 'quote', opportunity: one.id, product: start.products[0].id });
  await act({
    action: 'reply',
    conversation,
    text: `The quote is ready. ${quote.url}`,
    lastMessage: start.messages.at(-1).id,
    request: crypto.randomUUID(),
  });
  await act({ action: 'followup', opportunity: one.id, due: '2040-01-01T10:00:00Z', note: 'Check later' });
  await act({ action: 'stage', opportunity: one.id, stage: 'Lost' }, 400);
  await act({ action: 'stage', opportunity: one.id, stage: 'Lost', reason: 'price' });
  const lost = await read();
  expect(await losses()).toEqual([{ reason: 'price', lost: 1, reopened: 0, recovered: 0 }]);
  expect(lost.tasks[0].status).toBe('cancelled');
  expect(lost.opportunities.find(({ id }: { id: string }) => id === two.id).stage).toBe('New');
  await act({ action: 'stage', opportunity: one.id, stage: 'Interested' });
  await act({ action: 'sandbox-payment', ref: quote.ref });
  const recovered = await read();
  expect(await losses()).toEqual([{ reason: 'price', lost: 1, reopened: 1, recovered: 1 }]);
  expect(recovered.opportunities.find(({ id }: { id: string }) => id === one.id).stage).toBe('Paid');
  expect(recovered.orders[0].opportunity_id).toBe(one.id);
});
