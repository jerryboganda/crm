import { expect, test } from '@playwright/test';
import { act, sales, sell, shop } from './commerce';
import { asOwner, person, takesTurns } from './people';
import { runJobs } from '../src/jobs';
import { checkOrder } from '../src/orders';
import { readRepairs } from '../src/repair';
import { actExports, buildExport, openExport } from '../src/exports';
import { readWorkspace } from '../src/workspace';
import { received } from './whole';

takesTurns(test);

const paid = (ref: string, orderId: string, amount = 10000) => ({
  event: 'payment' as const,
  ref,
  orderId,
  amount,
  currency: 'GBP',
});
const product = async (owner: string, workspace: string, sku = 'SAMPLE-001') =>
  (await readWorkspace(owner, workspace)).products!.find((row) => row.sku === sku)!;

test('2.03, 2.06, PH-D11 · paid is not active, and late access opens a case for the person who sold it', async () => {
  const [owner, seller] = await Promise.all(['Access owner', 'Access seller'].map(person));
  const business = await shop(owner, 'Access');
  await business.join(seller, 'agent');
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: seller.id,
    note: 'Better placed to help',
  });
  const [first, second] = [await business.deal('First', seller), await business.deal('Second', seller)];
  const item = await product(owner.id, business.id);
  const quote = await business.offer(first, { product: item.id }, seller);
  await business.offer(second, { product: item.id }, seller);
  expect(await business.event(paid(quote.ref, 'o-1'))).toBe('applied');
  expect([await business.stage(first), await business.stage(second)]).toEqual(['Paid', 'Awaiting payment']);

  const [job] = await business.query<{ minutes: number }>(
    "select round(extract(epoch from run_at-now())/60)::int minutes from jobs where kind='order.check'",
  );
  expect(job.minutes).toBe(60);
  const late = async () => {
    await business.query("update jobs set run_at=now() where kind='order.check'");
    await runJobs({ 'order.check': checkOrder });
  };
  await late();
  await late();
  const cases = async () => (await business.chat(seller)).cases;
  expect(await cases()).toMatchObject([
    { late: true, status: 'open', order: { ref: quote.ref }, owner_id: seller.id, opened_by: null },
  ]);
  expect(await cases()).toHaveLength(1);
  // It is a matter of service and not of money, so nobody has it on two lists.
  expect((await readRepairs(owner.id, business.id)).issues).toEqual([]);
  const notices = (await readWorkspace(seller.id, business.id)).notices;
  expect(notices!.map(({ kind }) => kind)).toEqual(['access', 'paid', 'assigned']);
  expect((await business.order(quote.ref)).late).toBe(true);

  expect(
    await business.event({ event: 'activation', orderId: 'o-1', accessUntil: '2040-01-01T00:00:00Z' }),
  ).toBe('applied');
  expect(await business.stage(first)).toBe('Active');
  expect(await business.order(quote.ref)).toMatchObject({ status: 'fulfilled', late: false });
  expect(await cases()).toMatchObject([{ status: 'closed', closed_at: expect.any(Object) }]);
  expect(await business.event({ event: 'expiry', orderId: 'o-1' })).toBe('applied');
  expect((await business.order(quote.ref)).access_ended_at).not.toBeNull();
});

test('2.05 · nothing but a signed event marks a sale as paid', async () => {
  const owner = await person('Trust owner');
  const business = await shop(owner, 'Trust');
  const deal = await business.deal('Course');
  const quote = await business.offer(deal, { product: (await product(owner.id, business.id)).id });
  await business.say('Here is my receipt, I paid 100 pounds');
  await expect(business.event(paid(quote.ref, 'forged'), '0'.repeat(64))).rejects.toMatchObject({
    status: 401,
  });
  expect(await business.event({ event: 'checkout', ref: quote.ref })).toBe('applied');
  expect(await business.stage(deal)).toBe('Awaiting payment');

  const event = { ...paid(quote.ref, 'o-2'), id: 'same-event' };
  expect(await business.event(event)).toBe('applied');
  expect(await business.event(event)).toBe('duplicate');
  expect(await business.event({ ...event, id: 'same-order-again' })).toBe('ignored');
  expect(await business.event(paid(quote.ref, 'second-order'))).toBe('needs_review');
  expect((await received(owner.id, business.id)).sales).toBe(1);
  const [issue] = (await readRepairs(owner.id, business.id)).issues;
  expect(issue).toMatchObject({
    kind: 'duplicate',
    code: 'paidTwice',
    event: { amount: 10000 },
    can: ['count', 'close'],
  });
  await sell(owner, business.id, {
    action: 'resolve',
    issue: issue.id,
    as: 'close',
    reason: 'Refunded by the website',
  });
  expect((await readRepairs(owner.id, business.id)).issues).toEqual([]);
});

test('2.07, 2.09 · refunds, renewals and top-ups settle once whatever order they arrive in', async () => {
  const [owner, closer, renewer] = await Promise.all(
    ['Money owner', 'Money closer', 'Money renewer'].map(person),
  );
  const business = await shop(owner, 'Money');
  for (const user of [closer, renewer]) await business.join(user, 'agent');
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: closer.id,
    note: 'Better placed to help',
  });
  const deal = await business.deal('Course', closer);
  const quote = await business.offer(deal, { product: (await product(owner.id, business.id)).id }, closer);
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: renewer.id,
    note: 'Better placed to help',
  });

  const now = Date.now();
  const at = (seconds: number) => new Date(now + seconds * 1000).toISOString();
  const story = [
    { ...paid(quote.ref, 'first'), id: 'e1', occurredAt: at(1) },
    { event: 'activation', orderId: 'first', ref: quote.ref, id: 'e2', occurredAt: at(2) },
    {
      event: 'refund',
      orderId: 'first',
      ref: quote.ref,
      refundId: 'r1',
      amount: 2500,
      currency: 'GBP',
      id: 'e3',
      occurredAt: at(3),
    },
    {
      event: 'payment',
      orderId: 'again',
      parentOrderId: 'first',
      ref: quote.ref,
      kind: 'renewal',
      amount: 8000,
      currency: 'GBP',
      id: 'e4',
      occurredAt: at(4),
    },
    { event: 'activation', orderId: 'again', ref: quote.ref, id: 'e5', occurredAt: at(5) },
    {
      event: 'refund',
      orderId: 'again',
      ref: quote.ref,
      refundId: 'r2',
      amount: 8000,
      currency: 'GBP',
      id: 'e6',
      occurredAt: at(6),
    },
    {
      event: 'payment',
      orderId: 'extra',
      parentOrderId: 'first',
      ref: quote.ref,
      kind: 'top_up',
      amount: 1500,
      currency: 'GBP',
      id: 'e7',
      occurredAt: at(7),
    },
  ] as any[];
  // A renewal needs the sale it renews, so only the payments keep their order. Everything else arrives backwards.
  const isPayment = ({ event }: { event: string }) => event === 'payment';
  for (const event of story.filter((row) => !isPayment(row)).reverse()) await business.event(event);
  for (const event of story.filter(isPayment)) await business.event(event);
  for (const event of [...story].reverse()) expect(await business.event(event)).toBe('duplicate');

  const { orders, opportunities } = await business.chat(renewer);
  const of = (kind: string) => orders.find((row) => row.kind === kind);
  expect(orders).toHaveLength(3);
  expect(of('initial')).toMatchObject({ status: 'fulfilled', refunded: 2500 });
  expect(of('renewal')).toMatchObject({ status: 'fulfilled', refunded: 8000, parent_ref: quote.ref });
  expect(of('top_up')).toMatchObject({ status: 'paid', refunded: 0, amount: 1500 });
  expect(opportunities[0].sales_owner).toBe(closer.id);
  const { money } = await sales(owner, business.id);
  expect(money).toMatchObject([
    {
      currency: 'GBP',
      gross: 19500,
      refunds: 10500,
      orders: 3,
      initial: 1,
      renewals: 1,
      topUps: 1,
      pipeline: 0,
    },
  ]);
  expect((await readRepairs(owner.id, business.id)).issues).toEqual([]);
  // The events above carry times a few seconds ahead, and a report stops at this moment.
  await asOwner('update orders set settled_at=now() where workspace_id=$1', [business.id]);
  const { id: file } = await actExports(owner.id, business.id, {
    action: 'request',
    kind: 'sales',
    filters: { grain: 'day' },
    fullContacts: false,
  });
  await runJobs({ 'export.build': buildExport });
  const csv = Buffer.from((await openExport(owner.id, business.id, file)).bytes).toString('utf8');
  expect(csv).toMatch(/,renewal,[^,]+,GBP,80\.00,80\.00,0\.00,/);
  expect(
    await business.event({
      event: 'refund',
      orderId: 'first',
      refundId: 'r9',
      amount: 9000,
      currency: 'GBP',
    }),
  ).toBe('needs_review');
});

test('2.08 · an offline payment counts after someone else confirms it, and never twice', async () => {
  const [owner, seller, books] = await Promise.all(['Cash owner', 'Cash seller', 'Cash finance'].map(person));
  const business = await shop(owner, 'Cash');
  await business.join(seller, 'agent');
  await business.join(books, 'finance');
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: seller.id,
    note: 'Better placed to help',
  });
  const item = await product(owner.id, business.id);
  const deal = await business.deal('Course', seller);
  const quote = await business.offer(deal, { product: item.id }, seller);
  const record = {
    action: 'record-payment',
    ref: quote.ref,
    method: 'bank',
    reference: 'BANK-778',
    paidAt: new Date().toISOString(),
  };
  await sell(seller, business.id, record);
  expect(await business.stage(deal)).toBe('Awaiting payment');
  expect(await business.order(quote.ref)).toMatchObject({
    status: 'awaiting',
    recorded: { state: 'waiting' },
  });
  await expect(sell(seller, business.id, record)).rejects.toMatchObject({
    code: /referenceUsed|paymentRecorded/,
  });
  const other = await business.offer(await business.deal('Other', seller), { product: item.id }, seller);
  await expect(
    sell(seller, business.id, { ...record, ref: other.ref, reference: 'bank-778' }),
  ).rejects.toMatchObject({ code: 'referenceUsed' });

  const [waiting] = (await readRepairs(books.id, business.id)).payments;
  expect(waiting).toMatchObject({ reference: 'BANK-778', recorder: 'Cash seller', amount: 10000 });
  const approve = { action: 'review-payment', payment: waiting.id, approve: true };
  await expect(sell(seller, business.id, approve)).rejects.toMatchObject({ status: 403 });
  await sell(books, business.id, approve);
  expect(await business.stage(deal)).toBe('Paid');
  expect(await business.order(quote.ref)).toMatchObject({ status: 'paid', manual: true, recorded: null });

  // The same money turns up online. It waits for a decision and is then tied to the sale already counted.
  expect(await business.event(paid(quote.ref, 'web-55'))).toBe('needs_review');
  const [issue] = (await readRepairs(owner.id, business.id)).issues;
  expect(issue).toMatchObject({ kind: 'duplicate', code: 'paidManually', can: ['count', 'same', 'close'] });
  await sell(owner, business.id, { action: 'resolve', issue: issue.id, as: 'same' });
  expect(await received(owner.id, business.id)).toEqual({
    sales: 1,
    net: [{ currency: 'GBP', amount: 10000 }],
  });
  expect(await business.event(paid(quote.ref, 'web-55'))).toBe('ignored');

  // Recorded by the owner while finance exists: finance has to look. An online twin has to be ruled out first.
  await sell(owner, business.id, { ...record, ref: other.ref, reference: 'BANK-779' });
  const [mine] = (await readRepairs(owner.id, business.id)).payments;
  await expect(
    sell(owner, business.id, { action: 'review-payment', payment: mine.id, approve: true }),
  ).rejects.toMatchObject({ code: 'needsOtherReviewer' });
  expect(await business.event(paid('8'.repeat(32), 'BANK-779'))).toBe('needs_review');
  const review = { action: 'review-payment', payment: mine.id, approve: true };
  await expect(sell(books, business.id, review)).rejects.toMatchObject({ code: 'matchingOnline' });
  await sell(books, business.id, {
    action: 'review-payment',
    payment: mine.id,
    approve: false,
    reason: 'Paid online',
  });
  expect(await business.order(other.ref)).toMatchObject({
    status: 'awaiting',
    recorded: { state: 'rejected', reason: 'Paid online' },
  });
  const [log] = await business.query<{ actor: string; detail: object }>(
    "select actor,detail from tenant_audit where action='payment.rejected'",
  );
  expect(log).toEqual({
    actor: books.id,
    detail: { before: { state: 'waiting' }, after: { state: 'rejected' }, reason: 'Paid online' },
  });
});

test('2.08 · a business of one may confirm its own payment, and money given back is recorded with a reason', async () => {
  const owner = await person('Solo owner');
  const business = await shop(owner, 'Solo', 'retail');
  const deal = await business.deal('Bag');
  const quote = await business.offer(deal, { product: (await product(owner.id, business.id)).id });
  const { id } = (await sell(owner, business.id, {
    action: 'record-payment',
    ref: quote.ref,
    method: 'cash',
    reference: 'TILL-1',
    paidAt: new Date().toISOString(),
  })) as { id: string };
  await sell(owner, business.id, { action: 'review-payment', payment: id, approve: true });
  const refund = {
    action: 'record-refund',
    ref: quote.ref,
    amount: 500,
    reference: 'TILL-2',
    reason: 'Small mark',
  };
  await sell(owner, business.id, refund);
  await expect(sell(owner, business.id, refund)).rejects.toMatchObject({ code: 'referenceUsed' });
  await expect(
    sell(owner, business.id, { ...refund, reference: 'TILL-3', amount: 2001 }),
  ).rejects.toMatchObject({ code: 'refundTooLarge' });
  expect((await received(owner.id, business.id)).net).toEqual([{ currency: 'GBP', amount: 2000 }]);
});

/** A shop of one that takes money by hand, with as many paid orders as a test wants. */
async function till(name: string) {
  const owner = await person(`${name} owner`);
  const at = await shop(owner, name, 'retail');
  const { id: item } = await product(owner.id, at.id);
  const offered = async () => (await at.offer(await at.deal('Bag'), { product: item })).ref;
  const record = (ref: string, method: string, reference: string, extra: object = {}) =>
    sell(owner, at.id, {
      action: 'record-payment',
      ...{ ref, method, reference, paidAt: new Date().toISOString() },
      ...extra,
    }) as Promise<{ id: string }>;
  const confirm = ({ id }: { id: string }) =>
    sell(owner, at.id, { action: 'review-payment', payment: id, approve: true });
  return { at, owner, offered, record, confirm };
}

test('PH-D11 · one refund reference lowers net receipts once, on whichever order and however it is written', async () => {
  const { at, owner, offered, record, confirm } = await till('Refund till');
  const [first, second] = [await offered(), await offered()];
  await confirm(await record(first, 'cash', 'TILL-A'));
  await confirm(await record(second, 'cash', 'TILL-B'));
  const refund = (ref: string, reference: string) =>
    sell(owner, at.id, { action: 'record-refund', ref, amount: 500, reference, reason: 'Small mark' });
  await refund(first, 'Till-2');
  const net = async () => (await received(owner.id, at.id)).net;
  const once = await net();
  const used = { status: 409, code: 'referenceUsed' };
  await expect(refund(first, 'TILL-2')).rejects.toMatchObject(used);
  await expect(refund(second, 'Till-2')).rejects.toMatchObject(used);
  await expect(refund(second, 'till-2')).rejects.toMatchObject(used);
  expect(await net()).toEqual(once);
  // Both at once, and only one of them counts.
  const both = await Promise.allSettled([refund(first, 'TILL-3'), refund(second, 'till-3')]);
  expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
});

test('PH-D10 · a reference counts once for each way of paying, and the same one elsewhere is pointed out first', async () => {
  const { at, owner, offered, record, confirm } = await till('Reference till');
  const [first, second, third] = [await offered(), await offered(), await offered()];
  await confirm(await record(first, 'bank', 'No-778'));
  await expect(record(second, 'bank', 'NO-778', { repeated: true })).rejects.toMatchObject({
    status: 409,
    code: 'referenceUsed',
  });
  const told = { status: 409, code: 'referenceElsewhere', detail: { about: 'bank' } };
  await expect(record(second, 'wallet', 'NO-778')).rejects.toMatchObject(told);
  // Nothing was saved by asking.
  expect((await readRepairs(owner.id, at.id)).payments).toEqual([]);
  const wallet = await record(second, 'wallet', 'NO-778', { repeated: true });
  // Whoever confirms it learns the same.
  expect((await readRepairs(owner.id, at.id)).payments).toMatchObject([{ id: wallet.id, elsewhere: 'bank' }]);
  await confirm(wallet);
  expect((await at.order(second)).status).toBe('paid');

  const { id: claim } = (await sell(owner, at.id, { action: 'claim-payment', ref: third })) as { id: string };
  const found = { method: 'cash', reference: 'no-778', paidAt: new Date().toISOString() };
  const settle = (extra: object = {}) =>
    sell(owner, at.id, { action: 'settle-claim', claim, found: { ...found, ...extra } });
  await expect(settle()).rejects.toMatchObject({ status: 409, code: 'referenceElsewhere' });
  expect((await at.order(third)).status).toBe('awaiting');
  await settle({ repeated: true });
  expect((await at.order(third)).status).toBe('paid');
});

test('S1.10 · a shop sells from its own catalogue with stock, delivery and dispatch', async () => {
  const owner = await person('Shop owner');
  const business = await shop(owner, 'Corner shop', 'retail');
  await act(owner, business.id, {
    action: 'product',
    sku: 'MUG',
    name: 'Blue mug',
    amount: 800,
    needsDispatch: true,
    inclusions: ['Gift box'],
  });
  const mug = await product(owner.id, business.id, 'MUG');
  await sell(owner, business.id, { action: 'count-stock', product: mug.id, stock: 3 });
  const tote = await product(owner.id, business.id);
  const [first, second] = [await business.deal('Gifts'), await business.deal('More gifts')];
  const cart = (quantity: number) => ({
    items: [
      { product: mug.id, quantity },
      { product: tote.id, quantity: 1 },
    ],
    delivery: 350,
    deliverTo: '1 Example Street',
  });
  await expect(
    act(owner, business.id, { action: 'quote', opportunity: first, ...cart(4) }),
  ).rejects.toMatchObject({ code: 'outOfStock' });
  const one = await business.offer(first, cart(2));
  expect(one.offer).toEqual({ name: 'Blue mug × 2, Sample everyday tote', amount: 4450, currency: 'GBP' });
  const two = await business.offer(second, cart(2));
  expect(await business.event(paid(one.ref, 's-1', 4450))).toBe('applied');
  expect((await product(owner.id, business.id, 'MUG')).stock).toBe(1);

  // The second buyer paid before anyone noticed. The sale stands and a person decides what to do.
  expect(await business.event(paid(two.ref, 's-2', 4450))).toBe('applied');
  expect((await product(owner.id, business.id, 'MUG')).stock).toBe(0);
  expect((await readRepairs(owner.id, business.id)).issues).toMatchObject([
    { kind: 'stock', code: 'oversold' },
  ]);

  await expect(sell(owner, business.id, { action: 'dispatch', ref: '7'.repeat(32) })).rejects.toMatchObject({
    status: 404,
  });
  await sell(owner, business.id, {
    action: 'dispatch',
    ref: one.ref,
    carrier: 'Example Post',
    tracking: 'EX1',
  });
  expect(await business.order(one.ref)).toMatchObject({
    status: 'paid',
    needs_dispatch: true,
    carrier: 'Example Post',
    deliver_to: '1 Example Street',
    delivery_amount: 350,
  });
  await sell(owner, business.id, { action: 'complete-order', ref: one.ref });
  expect(await business.stage(first)).toBe('Fulfilled');

  // A price that changed after the offer was written, and an offer past its last day, are both refused.
  const third = await business.deal('Third');
  const stale = await act(owner, business.id, { action: 'quote', opportunity: third, product: tote.id });
  await act(owner, business.id, { action: 'product', sku: 'SAMPLE-001', name: tote.name, amount: 2600 });
  await expect(
    business.say(`${stale.offer.name} ${stale.url}`, owner, { offers: [stale.id] }),
  ).rejects.toMatchObject({ code: 'priceChanged' });
  await expect(business.say(stale.url)).rejects.toMatchObject({ code: 'priceChanged' });
  await act(owner, business.id, {
    action: 'product',
    sku: 'SAMPLE-001',
    name: tote.name,
    amount: 2600,
    priceUntil: '2020-01-01T00:00:00Z',
  });
  await expect(
    act(owner, business.id, { action: 'quote', opportunity: third, product: tote.id }),
  ).rejects.toMatchObject({ code: 'priceExpired' });
});

test('2.03 · a stage moved by mistake can be put back, with the tasks it closed', async () => {
  const [owner, other] = await Promise.all(['Undo owner', 'Undo manager'].map(person));
  const business = await shop(owner, 'Undo');
  await business.join(other, 'manager');
  const deal = await business.deal('Course');
  await act(owner, business.id, {
    action: 'followup',
    opportunity: deal,
    due: '2040-01-01T10:00:00Z',
    note: 'Call',
  });
  await act(owner, business.id, { action: 'stage', opportunity: deal, stage: 'Lost', reason: 'Price' });
  const undo = { action: 'undo-stage', opportunity: deal };
  await expect(act(other, business.id, undo)).rejects.toMatchObject({ code: 'cannotUndo' });
  await act(owner, business.id, undo);
  const chat = await business.chat();
  expect(chat.opportunities[0]).toMatchObject({ stage: 'New', lost_reason: null });
  expect(chat.tasks).toMatchObject([{ status: 'scheduled' }]);
  expect(await business.query('select id from opportunity_losses')).toEqual([]);
  await expect(act(owner, business.id, undo)).rejects.toMatchObject({ code: 'cannotUndo' });
});

test('2.10 · the overview adds up to the orders behind it, for every filter', async () => {
  const [owner, seller, books] = await Promise.all(['Sums owner', 'Sums seller', 'Sums finance'].map(person));
  const business = await shop(owner, 'Sums');
  await business.join(seller, 'agent');
  await business.join(books, 'finance');
  await act(owner, business.id, { action: 'product', sku: 'BOOK', name: 'Book', amount: 3000 });
  const [pack, book] = [await product(owner.id, business.id), await product(owner.id, business.id, 'BOOK')];
  const sold = await business.offer(await business.deal('Sold'), { product: pack.id });
  await business.event(paid(sold.ref, 't-1'));
  await business.event({ event: 'activation', orderId: 't-1' });
  await business.event({ event: 'refund', orderId: 't-1', refundId: 'x', amount: 1000, currency: 'GBP' });
  const unpaid = await business.deal('Unpaid');
  // Offered twice. The newer offer is the one the customer can still accept, so only it counts.
  await business.offer(unpaid, { product: pack.id });
  await business.offer(unpaid, { product: book.id });
  await act(owner, business.id, {
    action: 'assign',
    conversation: business.conversation,
    member: seller.id,
    note: 'Better placed to help',
  });
  const draft = await business.deal('Draft', seller);
  await act(seller, business.id, { action: 'quote', opportunity: draft, product: book.id });
  const gone = await business.deal('Gone', seller);
  await act(seller, business.id, { action: 'quote', opportunity: gone, product: book.id });
  await act(seller, business.id, { action: 'stage', opportunity: gone, stage: 'Lost', reason: 'Price' });
  await business.query("update opportunities set created_at='2026-01-05T12:00:00Z' where name='Draft'");

  const all = await sales(owner, business.id);
  expect(all).toMatchObject({
    money: [
      {
        currency: 'GBP',
        pipeline: 6000,
        pipelineDeals: 2,
        pending: 3000,
        pendingDeals: 1,
        gross: 10000,
        refunds: 1000,
        orders: 1,
      },
    ],
    stages: { Active: 1, 'Awaiting payment': 1, New: 1, Lost: 1 },
    confirmed: 1,
    waiting: 0,
    next: null,
  });
  expect(all.rows.map(({ name }) => name)).toEqual(['Gone', 'Unpaid', 'Sold', 'Draft']);
  const names = async (query: Record<string, string>, user = owner) =>
    (await sales(user, business.id, query)).rows.map(({ name }) => name).sort();
  expect(await names({ stage: 'Awaiting payment' })).toEqual(['Unpaid']);
  expect(await names({ product: pack.id })).toEqual(['Sold', 'Unpaid']);
  expect(await names({ from: '2026-01-05', through: '2026-01-05' })).toEqual(['Draft']);
  expect(await names({ owner: owner.id })).toEqual(['Sold', 'Unpaid']);
  expect(await names({ owner: seller.id })).toEqual(['Draft', 'Gone']);
  expect((await sales(owner, business.id, { owner: seller.id })).money).toMatchObject([
    { pipeline: 3000, orders: 0 },
  ]);
  expect(await names({ view: 'board' })).toEqual(['Draft', 'Gone', 'Sold', 'Unpaid']);

  const seen = await sales(books, business.id);
  expect(seen.money).toEqual(all.money);
  expect(seen.rows.every(({ customer }) => customer === null)).toBe(true);
  expect(all.rows.every(({ customer }) => customer === 'Sam Example')).toBe(true);
  await expect(sales(await person('Sums outsider'), business.id)).rejects.toMatchObject({ status: 403 });
});

test('2.10 · finance staff find deals by name and never by who the customer is', async () => {
  const [owner, finance] = await Promise.all(['Search owner', 'Search finance'].map(person));
  const business = await shop(owner, 'Search', 'retail');
  await business.join(finance, 'finance');
  await business.deal('Blue lamp');
  const names = async (reader: typeof owner, q: string) =>
    (await sales(reader, business.id, { q })).rows.map(({ name, customer }) => [name, customer]);
  expect(await names(owner, 'sam')).toEqual([['Blue lamp', 'Sam Example']]);
  expect(await names(finance, 'sam')).toEqual([]);
  expect(await names(finance, 'blue')).toEqual([['Blue lamp', null]]);
  expect(await names(owner, '%')).toEqual([]);
});

test('2.05 · a shop whose clock runs behind still gets its payment and access recorded, in order', async () => {
  const owner = await person('Clock owner');
  const business = await shop(owner, 'Clock');
  const item = await product(owner.id, business.id);
  const behind = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const quote = await business.offer(await business.deal('Slow clock'), { product: item.id });
  expect(await business.event({ ...paid(quote.ref, 'o-slow'), occurredAt: behind(2) })).toBe('applied');
  expect(await business.event({ event: 'activation', orderId: 'o-slow', occurredAt: behind(2) })).toBe(
    'applied',
  );
  const [sale] = await business.query<{ ordered: boolean }>(
    `select date_trunc('milliseconds',sent_at)<=settled_at and settled_at<=fulfilled_at ordered
     from orders where ref=$1`,
    [quote.ref],
  );
  expect(sale.ordered).toBe(true);

  const early = await business.offer(await business.deal('Paid before the link'), { product: item.id });
  expect(await business.event({ ...paid(early.ref, 'o-early'), occurredAt: behind(6) })).toBe('needs_review');
});
