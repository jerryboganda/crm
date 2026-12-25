import { expect, test } from '@playwright/test';
import { act, sales, shop } from './commerce';
import { fakeKeys, fakeStripe, type FakeStripe } from './fake-stripe';
import { asOwner, operator, person, takesTurns, type User, withMail, withoutMail } from './people';
import { actBilling, billingAction, type BillingView, readBilling, receiveBilling } from '../src/billing';
import { scoped } from '../src/db';
import { runJobs } from '../src/jobs';
import { handlers } from '../src/worker';
import { actPlans, planAction, readPlans } from '../src/platform/plans';
import { planStops } from '../src/platform/usage';
import { readWorkspace } from '../src/workspace';

takesTurns(test);
test.describe.configure({ mode: 'serial' });

let stripe: FakeStripe;
let boss: User;
test.beforeAll(async () => {
  stripe = await fakeStripe();
  process.env.CRM_STRIPE_SECRET_KEY = fakeKeys.key;
  process.env.CRM_STRIPE_WEBHOOK_SECRET = fakeKeys.secret;
  process.env.CRM_STRIPE_API = stripe.address;
  stripe.price('price_core_month', 2000, 'Core (test price)');
  stripe.price('price_core_year', 20_000, 'Core yearly (test price)', 'year');
  stripe.metered('price_more_messages', 'extra_messages', '2.5');
  stripe.metered('price_more_ai', 'extra_ai', '10');
  boss = await operator('Platform operator');
});
test.afterAll(async () => {
  // Another spec on the same database must not find a plan on offer, since that starts trials.
  await asOwner('update platform_plans set offered=false');
  for (const name of ['SECRET_KEY', 'WEBHOOK_SECRET', 'API']) delete process.env[`CRM_STRIPE_${name}`];
  await stripe.close();
});

const plan = (fields: object = {}) =>
  actPlans(
    boss,
    planAction.parse({
      action: 'save-plan',
      price: 'price_core_month',
      channels: 2,
      messages: 5,
      aiCalls: 3,
      storageMb: 1,
      extraMessages: 'price_more_messages',
      extraAi: 'price_more_ai',
      offered: true,
      ...fields,
    }),
  ) as Promise<{ id: string }>;
const bill = (owner: User, id: string, data: object) =>
  actBilling(owner, id, billingAction.parse(data)) as Promise<any>;
const view = (owner: User, id: string) => readBilling(owner.id, id);
const work = async () => {
  for (let turn = 0; turn < 20 && (await runJobs(handlers)); turn++);
};
const customerOf = async (id: string) =>
  (await scoped('', id, (tx) => tx.query<{ customer_id: string }>('select customer_id from subscriptions')))
    .rows[0].customer_id;
const tell = async (id: string, type = 'customer.subscription.updated') => {
  const { payload, signature } = stripe.event(type, {
    object: 'subscription',
    customer: await customerOf(id),
  });
  await receiveBilling(payload, signature);
  await work();
};
const buy = async (owner: User, id: string, seats = 2, which?: string) => {
  const { url } = await bill(owner, id, { action: 'checkout', plan: which ?? (await plan()).id, seats });
  stripe.pay(url.split('/').at(-1));
  await tell(id, 'checkout.session.completed');
};
const send = (id: string, conversation: string, count: number) =>
  scoped('', id, (tx) =>
    tx.query(
      `insert into messages (workspace_id,id,conversation_id,direction,text)
       select $1,gen_random_uuid(),$2,'outgoing','Counted' from generate_series(1,$3::int)`,
      [id, conversation, count],
    ),
  );
const useOf = (billing: BillingView, measure: string) => billing.use.find((one) => one.measure === measure)!;
const measure = async (id: string) => {
  const { measureUse } = await import('../src/platform/watch');
  await measureUse({ workspace_id: id, id: '', kind: 'billing.measure', subject: id, attempts: 1 });
};

test('S2.01 · an operator offers a plan from the provider’s own prices, and nothing unsuitable is accepted', async () => {
  const { id } = await plan();
  expect((await plan()).id).toBe(id);
  const [saved] = (await readPlans(boss.id)).plans;
  expect(saved).toMatchObject({
    name: 'Core (test price)',
    currency: 'GBP',
    seat_minor: 2000,
    live: false,
    extras: { messages: { event: 'extra_messages', unit: '2.5' }, ai: { unit: '10' } },
  });
  await expect(plan({ price: 'price_none' })).rejects.toThrow('priceMissing');
  await expect(plan({ price: 'price_more_ai' })).rejects.toThrow('priceUnfit');
  await expect(plan({ extraAi: 'price_core_month' })).rejects.toThrow('priceUnfit');
  await expect(plan({ messages: null })).rejects.toThrow('extraWithoutLimit');
  await expect(plan({ price: 'price_core_year' })).rejects.toThrow('priceUnfit');
  const outsider = await person('Curious owner');
  expect(await readPlans(outsider.id)).toMatchObject({ plans: [], clients: [], income: [], costs: [] });
  await expect(
    actPlans(
      outsider,
      planAction.parse({ action: 'save-cost', month: '2026-01', supplier: 'x', amount: 5, currency: 'GBP' }),
    ),
  ).rejects.toThrow('missing');
});

test('S2.01 · a business starts a trial by itself, pays, adds seats and changes plan without a developer', async () => {
  await plan();
  const owner = await person('Growing owner');
  const store = await shop(owner, 'Growing shop', 'retail');
  let now = await view(owner, store.id);
  expect(now).toMatchObject({
    standing: 'trial',
    seatLimit: 3,
    seatsUsed: 1,
    payments: 'test',
    subscription: null,
  });
  const monthly = now.plans.find(({ every }) => every === 'month')!;
  await expect(
    bill(owner, store.id, { action: 'checkout', plan: crypto.randomUUID(), seats: 2 }),
  ).rejects.toThrow('planGone');
  await expect(bill(owner, store.id, { action: 'preview', plan: monthly.id, seats: 2 })).rejects.toThrow(
    'noSubscription',
  );

  // The second payment page closes the first, so two tabs cannot buy two subscriptions.
  const first = await bill(owner, store.id, { action: 'checkout', plan: monthly.id, seats: 2 });
  const second = await bill(owner, store.id, { action: 'checkout', plan: monthly.id, seats: 2 });
  expect(() => stripe.pay(first.url.split('/').at(-1))).toThrow('closed');
  const session = stripe.state.sessions.get(second.url.split('/').at(-1));
  expect(session.success_url).toContain('/settings/plan?paid=1');
  // What is left of the trial stays free.
  expect(Number(session.subscription_data.trial_end)).toBe(Math.floor(Date.parse(now.trial!.endsAt) / 1000));
  stripe.pay(session.id);
  await tell(store.id, 'checkout.session.completed');
  await expect(bill(owner, store.id, { action: 'checkout', plan: monthly.id, seats: 2 })).rejects.toThrow(
    'alreadySubscribed',
  );
  now = await view(owner, store.id);
  expect(now).toMatchObject({
    standing: 'active',
    seatLimit: 2,
    subscription: { status: 'trialing', seats: 2 },
  });

  stripe.renew(await customerOf(store.id));
  await tell(store.id);
  const colleague = await person('First colleague');
  await store.join(colleague, 'agent');
  const late = await person('Second colleague');
  await expect(store.join(late, 'agent')).rejects.toThrow('seatLimit');

  const ask = await bill(owner, store.id, { action: 'preview', plan: monthly.id, seats: 3 });
  expect(ask).toMatchObject({ due: 2000, credit: 0, renewal: 6000, currency: 'GBP', every: 'month' });
  expect(Date.parse(ask.renewsAt)).toBe(
    new Date((await view(owner, store.id)).subscription!.periodEnd!).getTime(),
  );
  await expect(
    bill(owner, store.id, { action: 'change', plan: monthly.id, seats: 3, at: ask.at, due: ask.due - 1 }),
  ).rejects.toThrow('costChanged');
  stripe.state.declines = true;
  await expect(
    bill(owner, store.id, { action: 'change', plan: monthly.id, seats: 3, at: ask.at, due: ask.due }),
  ).rejects.toThrow('cardDeclined');
  stripe.state.declines = false;
  expect((await view(owner, store.id)).seatLimit).toBe(2);
  const grown = await bill(owner, store.id, {
    action: 'change',
    plan: monthly.id,
    seats: 3,
    at: ask.at,
    due: ask.due,
  });
  expect(grown).toMatchObject({ seatLimit: 3, subscription: { seats: 3 } });
  await store.join(late, 'agent');
  await expect(bill(owner, store.id, { action: 'preview', plan: monthly.id, seats: 2 })).rejects.toThrow(
    'seatLimit',
  );

  await act(owner, store.id, { action: 'revoke', member: late.id });
  const fewer = await bill(owner, store.id, { action: 'preview', plan: monthly.id, seats: 2 });
  expect(fewer).toMatchObject({ due: 0, credit: 2000, renewal: 4000 });
  await bill(owner, store.id, { action: 'change', plan: monthly.id, seats: 2, at: fewer.at, due: 0 });

  const yearly = await plan({ price: 'price_core_year', extraMessages: null, extraAi: null, messages: 500 });
  const longer = await bill(owner, store.id, { action: 'preview', plan: yearly.id, seats: 2 });
  expect(longer).toMatchObject({ due: 36_000, renewal: 40_000, every: 'year', renewsAt: null });
  const moved = await bill(owner, store.id, {
    action: 'change',
    plan: yearly.id,
    seats: 2,
    at: longer.at,
    due: 36_000,
  });
  expect(moved.subscription).toMatchObject({ plan: yearly.id, seats: 2 });
  expect(useOf(moved, 'messages').allowance).toBe(500);
  // A yearly plan still hands out its allowance month by month.
  expect(new Date(moved.window.end).getTime() - new Date(moved.window.start).getTime()).toBeLessThan(
    32 * 86_400_000,
  );

  await expect(bill(colleague, store.id, { action: 'cancel' })).rejects.toThrow('denied');
  await asOwner('update platform_plans set offered=false where price_id=$1', ['price_core_year']);
});

test('S2.02 · failed payment, grace, recovery, invoice, refund, cancellation and return', async () => {
  await plan();
  const owner = await person('Paying owner');
  const store = await shop(owner, 'Paying shop');
  await asOwner(
    `update workspace_billing set trial_started_at=now()-interval '20 days',trial_ends_at=now()-interval '6 days'
    where workspace_id=$1`,
    [store.id],
  );
  expect((await view(owner, store.id)).standing).toBe('restricted');
  expect(((await readWorkspace(owner.id, store.id)) as any).plan).toMatchObject({ standing: 'restricted' });
  await buy(owner, store.id, 2);
  const customer = await customerOf(store.id);
  let now = await view(owner, store.id);
  expect(now).toMatchObject({ standing: 'active', subscription: { status: 'active' } });
  expect(now.invoices).toMatchObject([
    { status: 'paid', total: 4000, paid: 4000, refunded: 0, currency: 'GBP' },
  ]);
  expect(((await readWorkspace(owner.id, store.id)) as any).plan).toBeNull();

  stripe.state.declines = true;
  stripe.renew(customer);
  await tell(store.id, 'invoice.payment_failed');
  now = await view(owner, store.id);
  expect(now).toMatchObject({ standing: 'grace', subscription: { status: 'past_due' } });
  expect(Math.round((now.subscription!.graceUntil!.getTime() - Date.now()) / 86_400_000)).toBe(7);
  expect(now.invoices[0]).toMatchObject({ status: 'open', paid: 0 });
  const colleague = await person('Grace colleague');
  await store.join(colleague, 'agent');

  await asOwner("update subscriptions set late_since=now()-interval '8 days' where workspace_id=$1", [
    store.id,
  ]);
  expect((await view(owner, store.id)).standing).toBe('restricted');
  // A second notice of the same failure does not restart the grace period.
  await tell(store.id, 'invoice.payment_failed');
  expect((await view(owner, store.id)).standing).toBe('restricted');
  await store.say('We can still answer you.');
  await expect(store.join(await person('Late colleague'), 'agent')).rejects.toThrow('planEnded');

  stripe.state.declines = false;
  stripe.recover(customer);
  await tell(store.id, 'invoice.paid');
  now = await view(owner, store.id);
  expect(now).toMatchObject({ standing: 'active', subscription: { graceUntil: null } });

  const { url } = await bill(owner, store.id, { action: 'invoice', id: now.invoices[0].id });
  expect(url).toContain(now.invoices[0].id);
  await expect(bill(owner, store.id, { action: 'invoice', id: 'in_foreign' })).rejects.toThrow('missing');
  expect((await bill(owner, store.id, { action: 'portal' })).url).toContain(customer);

  stripe.refund(now.invoices[0].id, 1500);
  await tell(store.id, 'charge.refunded');
  await tell(store.id, 'charge.refunded');
  expect((await view(owner, store.id)).invoices[0]).toMatchObject({ paid: 4000, refunded: 1500 });

  now = await bill(owner, store.id, { action: 'cancel' });
  expect(now).toMatchObject({ standing: 'active' });
  expect(now.subscription!.cancelAt).toEqual(now.subscription!.periodEnd);
  const [{ id: offered }] = now.plans;
  await expect(
    bill(owner, store.id, {
      action: 'change',
      plan: offered,
      seats: 4,
      at: Math.floor(Date.now() / 1000),
      due: 1,
    }),
  ).rejects.toThrow('resumeFirst');
  expect((await bill(owner, store.id, { action: 'resume' })).subscription.cancelAt).toBeNull();
  await bill(owner, store.id, { action: 'cancel' });
  stripe.renew(customer);
  await tell(store.id, 'customer.subscription.deleted');
  expect(await view(owner, store.id)).toMatchObject({
    standing: 'restricted',
    subscription: { status: 'canceled' },
  });
  expect((await readPlans(boss.id)).totals.cancelled).toBeGreaterThan(0);

  await buy(owner, store.id, 2);
  expect(await customerOf(store.id)).toBe(customer);
  now = await view(owner, store.id);
  expect(now).toMatchObject({ standing: 'active', subscription: { status: 'active', seats: 2 } });
  expect(now.invoices).toHaveLength(3);
});

test('S2.02 · forged, foreign and out-of-order events change nothing', async () => {
  const owner = await person('Careful owner');
  const store = await shop(owner, 'Careful shop');
  await buy(owner, store.id, 1);
  const customer = await customerOf(store.id);
  const object = { object: 'subscription', customer, status: 'canceled' };
  const forged = stripe.event('customer.subscription.deleted', object, { secret: 'whsec_other' });
  await expect(receiveBilling(forged.payload, forged.signature)).rejects.toThrow('signature');
  const live = stripe.event('customer.subscription.deleted', object, { livemode: true });
  await expect(receiveBilling(live.payload, live.signature)).rejects.toThrow('wrongMode');
  const foreign = stripe.event('customer.subscription.deleted', { ...object, customer: 'cus_other' });
  expect(await receiveBilling(foreign.payload, foreign.signature)).toEqual({ received: true });
  // An old event says the subscription ended. The provider says it runs, and the provider is right.
  const stale = stripe.event('customer.subscription.deleted', object);
  await receiveBilling(stale.payload, stale.signature);
  await receiveBilling(stale.payload, stale.signature);
  await work();
  expect(await view(owner, store.id)).toMatchObject({ standing: 'active' });
  stripe.state.down = true;
  await expect(bill(owner, store.id, { action: 'portal' })).rejects.toThrow('billingUnavailable');
  stripe.state.down = false;
});

test('S2.03 · use is counted once, alerts come before the limit, and paid extra use needs a yes and stops at its cap', async () => {
  test.setTimeout(90_000);
  const owner = await person('Measured owner');
  const store = await shop(owner, 'Measured shop');
  const start = useOf(await view(owner, store.id), 'messages').used;
  await buy(owner, store.id, 1);
  // Counting starts with the paid period, so nothing sent on the trial is carried into it.
  await scoped('', store.id, (tx) => tx.query('select 1'));
  await asOwner(`update messages set created_at=created_at-interval '1 day' where workspace_id=$1`, [
    store.id,
  ]);
  expect(start).toBeGreaterThanOrEqual(0);
  const used = async () => useOf(await view(owner, store.id), 'messages');
  const stops = (what: 'messages' | 'ai') => scoped('', store.id, (tx) => planStops(tx, store.id, what));
  const told = () =>
    store.query<{ subject: string }>(
      "select subject from tenant_audit where action='billing.owners_told' order by occurred_at",
    );

  await send(store.id, store.conversation, 4);
  await measure(store.id);
  await measure(store.id);
  await withMail(work);
  expect(await used()).toMatchObject({ used: 4, allowance: 5, spent: false, payable: 0 });
  expect(await told()).toEqual([{ subject: 'messages:80' }]);
  expect(await stops('messages')).toBeNull();

  await send(store.id, store.conversation, 3);
  await measure(store.id);
  await withMail(work);
  expect(await used()).toMatchObject({ used: 7, spent: true, payable: 0, cost: 0 });
  expect((await told()).at(-1)).toEqual({ subject: 'messages:100' });
  // Where no mail leaves nobody was warned outside the app, so the log does not say so.
  const before = (await told()).length;
  const { tellOwners } = await import('../src/platform/watch');
  await withoutMail(() => tellOwners({ workspace_id: store.id, subject: 'messages:100' } as never));
  expect(await told()).toHaveLength(before);
  expect(await stops('messages')).toBe('planMessages');
  expect(stripe.state.events).toEqual([]);
  await store.say('A person can always reply.');

  // The yes covers what comes next. The three over the limit stay free.
  await bill(owner, store.id, { action: 'extras', measures: ['messages'], cap: 10 });
  expect(await used()).toMatchObject({ used: 8, payable: 0, spent: false });
  expect(await stops('messages')).toBeNull();
  await send(store.id, store.conversation, 3);
  await measure(store.id);
  expect(await used()).toMatchObject({ used: 11, payable: 3, cost: 8 });
  expect(stripe.state.events.map(({ event_name, value }) => [event_name, value])).toEqual([
    ['extra_messages', 3],
  ]);

  // The answer to the next report is lost. The same report goes out again and counts once.
  await send(store.id, store.conversation, 1);
  stripe.state.drops = 'meter_events';
  await measure(store.id);
  await measure(store.id);
  expect(stripe.state.events.reduce((sum, { value }) => sum + value, 0)).toBe(4);
  // The cap of 10 pence buys four at 2.5 pence, and the rest is never charged.
  await send(store.id, store.conversation, 5);
  await measure(store.id);
  expect(await used()).toMatchObject({ used: 17, payable: 4, cost: 10, spent: true });
  expect(await stops('messages')).toBe('planMessages');
  expect(stripe.state.events.reduce((sum, { value }) => sum + value, 0)).toBe(4);

  // Deleting old chats does not undo their use.
  await asOwner('delete from messages where workspace_id=$1 and text=$2', [store.id, 'Counted']);
  expect((await used()).used).toBe(17);
  expect(await stops('ai')).toBeNull();
  const now = await view(owner, store.id);
  expect(now.channels.allowance).toBe(2);
  expect(now.storage.allowance).toBe(1_048_576);
});

test('S2.03 · automatic messages wait at the limit and say why, and files and channels stop at theirs', async () => {
  const { assertRoom } = await import('../src/platform/usage');
  const { decide } = await import('../src/outreach-policy');
  const owner = await person('Full owner');
  const store = await shop(owner, 'Full shop');
  await send(store.id, store.conversation, 5);
  const due = new Date();
  const verdict = () =>
    scoped('', store.id, (tx) =>
      decide(
        tx,
        {
          id: null,
          workflow: 'manual',
          conversation_id: store.conversation,
          opportunity_id: null,
          ref: null,
          anchor: '9999999',
          text: 'Hello',
          template: null,
          first_due_at: due,
        },
        due,
      ),
    );
  expect(await verdict()).toMatchObject({ do: 'wait', reason: 'planMessages' });
  const room = (what: 'channel' | 'file') => scoped('', store.id, (tx) => assertRoom(tx, store.id, what));
  await room('file');
  await scoped(owner.id, store.id, (tx) =>
    tx.query(
      `insert into attachments (workspace_id,id,conversation_id,uploaded_by,name,media_type,byte_count,ready_at)
       values ($1,gen_random_uuid(),$2,$3,'big.pdf','application/pdf',1048576,now())`,
      [store.id, store.conversation, owner.id],
    ),
  );
  await expect(room('file')).rejects.toThrow('planStorageFull');
  await room('channel');
  await asOwner(
    `update workspace_billing set trial_started_at=now()-interval '20 days',trial_ends_at=now()-interval '6 days'
    where workspace_id=$1`,
    [store.id],
  );
  await expect(room('channel')).rejects.toThrow('planEnded');
  expect(await verdict()).toMatchObject({ do: 'wait', reason: 'planEnded' });
});

test('S2.04 · a customer’s payment and the service’s own invoice never touch each other', async () => {
  const owner = await person('Separate owner');
  const store = await shop(owner, 'Separate shop');
  await buy(owner, store.id, 1);
  const income = async () =>
    (await readPlans(boss.id)).income.filter(({ workspace_id }) => workspace_id === store.id);
  const before = { billing: await view(owner, store.id), income: await income() };
  // The trial's last days are free, so the first invoice is for nothing.
  expect(before.income).toMatchObject([{ currency: 'GBP', paid: 0, refunded: 0 }]);

  const { products } = (await readWorkspace(owner.id, store.id)) as any;
  const deal = await store.deal('A course');
  const offer = await store.offer(deal, { product: products[0].id });
  const total = async () =>
    (
      await store.query<{ sales: number }>("select count(*)::int sales from orders where status<>'awaiting'")
    )[0];
  const unpaid = await total();
  await store.event({
    event: 'payment',
    ref: offer.ref,
    orderId: 'ORDER-1',
    amount: offer.offer.amount,
    currency: 'GBP',
  } as any);
  const sold = await total();
  expect(sold.sales).toBe(unpaid.sales + 1);
  expect(await income()).toEqual(before.income);
  expect((await view(owner, store.id)).invoices).toEqual(before.billing.invoices);

  stripe.renew(await customerOf(store.id));
  await tell(store.id, 'invoice.paid');
  expect((await income())[0].paid).toBe(2000);
  expect(await total()).toEqual(sold);
  expect(JSON.stringify(await sales(owner, store.id))).not.toContain('in_');
});

test('S2.04 · the operator sees recurring revenue, income, costs and margins per currency, without customer data', async () => {
  const cost = (amount: number) =>
    actPlans(
      boss,
      planAction.parse({
        action: 'save-cost',
        month: new Date().toISOString().slice(0, 7),
        supplier: 'Test hosting',
        amount,
        currency: 'GBP',
      }),
    );
  await cost(900);
  await cost(1200);
  const now = await readPlans(boss.id);
  const pounds = now.money.find(({ currency }) => currency === 'GBP')!;
  expect(pounds.costs).toBe(1200);
  expect(pounds.monthly).toBeGreaterThanOrEqual(2000);
  expect(pounds.income).toBeGreaterThan(pounds.refunds);
  expect(now.totals.paying).toBeGreaterThan(0);
  expect(JSON.stringify(now)).not.toMatch(/buyer|@example/);
  await cost(0);
  expect((await readPlans(boss.id)).costs).toEqual([]);
});

test('PH-W9 · beside the card service, an agreed plan and a card plan never run together', async () => {
  const card = await plan();
  const agreed = (data: object) => actPlans(boss, planAction.parse(data)) as Promise<{ id: string }>;
  const hand = await agreed({
    ...{ action: 'save-hand-plan', plan: null, name: 'Team by agreement', currency: 'GBP', seat: 1500 },
    ...{ every: 'month', channels: 2, messages: 1000, aiCalls: null, storageMb: null },
  });
  const owner = await person('Two ways owner');
  const { id } = await shop(owner, 'Two ways to pay');
  const account = async () =>
    (await readPlans(boss.id)).clients.find(({ workspace_id }) => workspace_id === id)!;
  const buyCard = () => bill(owner, id, { action: 'checkout', plan: card.id, seats: 1 });
  const agree = () =>
    agreed({
      ...{ action: 'agree-plan', request: crypto.randomUUID(), workspace: id, plan: hand.id, seats: 4 },
      ...{ start: new Date().toISOString().slice(0, 10), months: 6, amount: 24_000, paid: null },
    });
  // A payment page that is still open must not start a second plan later.
  const open = (await buyCard()).url.split('/').at(-1);
  await agree();
  expect(() => stripe.pay(open)).toThrow();
  await expect(buyCard()).rejects.toMatchObject({ code: 'planByHand' });
  // A look at the card service leaves the agreement as it is.
  await bill(owner, id, { action: 'refresh' });
  expect(await account()).toMatchObject({ source: 'manual', standing: 'active', seats: 4 });

  await agreed({ action: 'end-plan', workspace: id, when: 'now' });
  // It stops at once, although days of the trial are left.
  expect((await account()).standing).toBe('restricted');
  // Nobody can buy a plan that was only ever agreed.
  await expect(bill(owner, id, { action: 'checkout', plan: hand.id, seats: 1 })).rejects.toMatchObject({
    code: 'planGone',
  });
  // Opening the payment page opens nothing yet.
  const { url } = await buyCard();
  expect((await account()).standing).not.toBe('active');
  stripe.pay(url.split('/').at(-1));
  await bill(owner, id, { action: 'refresh' });
  expect(await account()).toMatchObject({ source: 'stripe', standing: 'active', seats: 1 });
  await expect(agree()).rejects.toMatchObject({ code: 'cardPlanRuns' });
  const after = await view(owner, id);
  expect(after.terms).toMatchObject([{ plan_name: 'Team by agreement', months: 6 }]);
  expect(after.subscription).toMatchObject({ byHand: false });
});
