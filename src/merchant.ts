import { createHmac, timingSafeEqual } from 'node:crypto';
import { claimAccount } from './accounts.ts';
import { audit } from './access.ts';
import { closeLateCase } from './case-hold.ts';
import { releaseOrder } from './claims.ts';
import { type MerchantEvent, merchantEvent } from './connector.ts';
import { noteRefund, settingsOf } from './conversion-events.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { credentialsFor } from './integrations.ts';
import { enqueue } from './jobs.ts';
import { type IssueKind, openIssue, settleIssues } from './issues.ts';
import {
  addSale,
  dispatchOrder,
  fulfilOrder,
  lockOrder,
  type Order,
  orderRefOf,
  settleOrder,
} from './orders.ts';
import { moveEnd } from './outreach-hand.ts';
import { noteVisit } from './touches.ts';

export const signMerchant = (key: string, timestamp: string, raw: string) =>
  createHmac('sha256', key).update(`${timestamp}.${raw}`).digest('hex');

/** `needs_review` always comes with a code that tells a person what does not add up. */
type Outcome = {
  status: 'applied' | 'ignored' | 'pending' | 'needs_review';
  code?: string;
  kind?: IssueKind;
  order?: Order;
};
const applied: Outcome = { status: 'applied' };
const ignored: Outcome = { status: 'ignored' };
const pending: Outcome = { status: 'pending' };
const review = (code: string, order?: Order, kind?: IssueKind): Outcome => ({
  status: 'needs_review',
  code,
  order,
  kind,
});
const manual = 'manual:';

/** A shop's clock may run a little behind this one, by as much as its signature may be old. */
const clockDrift = 300_000;
const onOurClock = (occurred: Date, after: Date) =>
  occurred < after && after.getTime() - occurred.getTime() <= clockDrift ? after : occurred;

export async function receiveMerchant(workspace: string, timestamp: string, signature: string, raw: string) {
  uuid.parse(workspace);
  if (
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Date.now() - Number(timestamp) * 1000) > clockDrift ||
    !/^[a-f0-9]{64}$/.test(signature)
  ) {
    throw new ClientError(401, 'unverified');
  }
  const commerce = await scoped('', workspace, (tx) => credentialsFor(tx, workspace, 'commerce'));
  const received = Buffer.from(signature, 'hex');
  if (
    !commerce?.secrets.some((key) =>
      timingSafeEqual(received, Buffer.from(signMerchant(key, timestamp, raw), 'hex')),
    )
  )
    throw new ClientError(401, 'unverified');
  return { status: await takeEvent(workspace, merchantEvent.parse(JSON.parse(raw))) };
}

const browserSeconds = 48 * 3600;
/** Who paid with which browser is kept only while this app reports the website's sales, and never for long. */
async function withoutBrowser(tx: Transaction, event: MerchantEvent): Promise<MerchantEvent> {
  if (event.event !== 'payment' || !event.browser) return event;
  const settings = await settingsOf(tx);
  return settings?.on && settings.website === 'crm' ? event : { ...event, browser: undefined };
}

/** Stores the event before anything acts on it, then applies it with whatever was waiting for it. */
export const takeEvent = (workspace: string, given: MerchantEvent) =>
  scoped('', workspace, async (tx) => {
    // shortcut: serialize merchant events within a workspace, switch to a provider-order claim table when event volume requires finer locks.
    await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 6943182))', [workspace]);
    const event = await withoutBrowser(tx, given);
    const inserted = await tx.query(
      `insert into merchant_events (workspace_id,event_id,payload) values ($1,$2,$3)
       on conflict do nothing returning event_id`,
      [workspace, event.id, event],
    );
    if (!inserted.rows.length) return 'duplicate';
    if ('browser' in event && event.browser)
      await enqueue(tx, workspace, 'conversion.forget', event.id, browserSeconds);
    return (await applyWaiting(tx, workspace, event)) ?? 'pending';
  });

/** Applies every stored event about the same order in the order they must have happened, however they arrived. */
export async function applyWaiting(
  tx: Transaction,
  workspace: string,
  about: { id?: string; ref?: string; orderId?: string },
) {
  const { rows } = await tx.query<{ payload: MerchantEvent }>(
    `select payload from merchant_events where disposition='pending'
       and (event_id=$1 or payload->>'ref'=$2 or payload->>'orderId'=$3)
     order by array_position(array['registration','checkout','payment','refund','dispatch','activation','fulfilment','expiry'],
       payload->>'event'),received_at,event_id`,
    [about.id ?? null, about.ref ?? null, about.orderId ?? null],
  );
  let status: Outcome['status'] | undefined;
  for (const { payload: event } of rows) {
    const outcome = await apply(tx, workspace, event);
    if (event.id === about.id) status = outcome.status;
    if (outcome.status === 'pending') continue;
    // The website sent a better account of the same payment, so the question about it is answered.
    if (outcome.status === 'applied' && event.event === 'payment') {
      await settleIssues(tx, 'payment', `payment:${event.orderId}`, 'Put right by a later event');
      const ref = await orderRefOf(tx, event.orderId);
      if (ref) await releaseOrder(tx, workspace, ref);
    }
    await tx.query('update merchant_events set disposition=$1 where event_id=$2', [outcome.status, event.id]);
    if (outcome.code)
      await openIssue(tx, workspace, {
        kind: outcome.kind ?? (event.event === 'refund' ? 'refund' : 'payment'),
        subject: 'orderId' in event && event.orderId ? `${event.event}:${event.orderId}` : event.id,
        code: outcome.code,
        ref: outcome.order?.ref,
        event: event.id,
        owner: outcome.order?.sales_owner,
      });
  }
  return status;
}

async function apply(tx: Transaction, workspace: string, event: MerchantEvent): Promise<Outcome> {
  if (event.event === 'registration') {
    const code = await claimAccount(tx, workspace, event);
    return code === 'linked' ? applied : code === 'unclaimed' ? ignored : review(code, undefined, 'account');
  }
  if (event.event === 'catalogue') {
    // One waiting job per business, so a burst of changes reads the list once.
    await enqueue(tx, workspace, 'sales.reconcile', workspace);
    return applied;
  }
  if (event.event === 'checkout') {
    const order = event.ref ? await lockOrder(tx, event.ref) : undefined;
    // The payment may have been reported first. How the customer came is still true then.
    if (order) await noteVisit(tx, workspace, order.conversation_id, event);
    if (order?.status !== 'awaiting') return ignored;
    await tx.query('update orders set opened_at=coalesce(opened_at,$2) where ref=$1', [
      order.ref,
      event.occurredAt,
    ]);
    return applied;
  }
  const occurred = new Date(event.occurredAt);
  if (occurred.getTime() > Date.now() + clockDrift) return review('inFuture', undefined);
  if (event.event === 'payment') return applyPayment(tx, workspace, event, occurred);

  // A renewal has its own order number under the first sale's reference, so the number is the better match.
  const ref = (await orderRefOf(tx, event.orderId)) ?? event.ref;
  const order = ref ? await lockOrder(tx, ref) : undefined;
  if (!order) return event.ref ? review('unknownOrder') : pending;
  if (order.provider_ref?.startsWith(manual)) return review('paidManually', order, 'duplicate');
  // The number may belong to a renewal whose payment is still on its way. The daily check reports it if none comes.
  if (order.provider_ref && order.provider_ref !== event.orderId) return pending;
  if ('currency' in event && event.currency && event.currency !== order.currency)
    return review('currencyDiffers', order);
  if (event.event !== 'refund' && 'amount' in event && event.amount && event.amount !== order.amount)
    return review('amountDiffers', order);
  const at = onOurClock(occurred, order.settled_at ?? order.sent_at ?? order.created_at);
  if (at < order.created_at) return review('tooEarly', order);
  if (order.status === 'awaiting') return pending;
  if (order.settled_at && at < order.settled_at) return review('beforePayment', order);
  if (event.event === 'refund') return applyRefund(tx, workspace, order, event);
  if (event.event === 'dispatch') {
    if (order.status === 'fulfilled' || order.dispatched_at) return ignored;
    await dispatchOrder(tx, workspace, order, { ...event, at, by: 'merchant' });
    return applied;
  }
  if (event.event === 'expiry') {
    await moveEnd(tx, workspace, order.ref, () =>
      tx.query('update orders set access_ended_at=coalesce(access_ended_at,$2) where ref=$1', [
        order.ref,
        event.occurredAt,
      ]),
    );
    await audit(tx, workspace, 'merchant', 'expiry', order.ref);
    return applied;
  }
  if (order.status === 'fulfilled') return ignored;
  await fulfilOrder(tx, workspace, order, { at, by: 'merchant', accessUntil: event.accessUntil });
  return applied;
}

type Payment = Extract<MerchantEvent, { event: 'payment' }>;
async function applyPayment(
  tx: Transaction,
  workspace: string,
  event: Payment,
  occurred: Date,
): Promise<Outcome> {
  const held = await orderRefOf(tx, event.orderId);
  if (held) {
    const order = (await lockOrder(tx, held))!;
    if (event.ref && event.ref !== held && event.ref !== order.parent_ref)
      return review('orderReused', order);
    return order.amount === event.amount && order.currency === event.currency
      ? ignored
      : review('amountDiffers', order);
  }
  const parent = event.parentOrderId && (await orderRefOf(tx, event.parentOrderId));
  const order = event.ref || parent ? await lockOrder(tx, event.ref ?? (parent as string)) : undefined;
  if (!order)
    return (await paidByHand(tx, event))
      ? review('maybeManual', undefined, 'duplicate')
      : review('unknownOrder');
  if (order.status !== 'awaiting') {
    if (event.kind === 'renewal' || event.kind === 'top_up') {
      await noteVisit(tx, workspace, order.conversation_id, event);
      const sale = await addSale(tx, workspace, {
        opportunity: order.opportunity_id,
        parent: order,
        kind: event.kind,
        amount: event.amount,
        currency: event.currency,
        at: occurred,
        items: event.items,
      });
      await settleOrder(tx, workspace, sale, {
        provider: event.orderId,
        at: occurred,
        by: 'merchant',
        accessUntil: event.accessUntil,
      });
      return applied;
    }
    return review(order.provider_ref?.startsWith(manual) ? 'paidManually' : 'paidTwice', order, 'duplicate');
  }
  if (order.currency !== event.currency) return review('currencyDiffers', order);
  if (order.amount !== event.amount) return review('amountDiffers', order);
  const at = onOurClock(occurred, order.sent_at ?? order.created_at);
  if (at < order.created_at) return review('tooEarly', order);
  if (!order.sent_at || at < order.sent_at) return review('neverSent', order);
  if (at > order.expires_at) return review('afterExpiry', order);
  await noteVisit(tx, workspace, order.conversation_id, event);
  await settleOrder(tx, workspace, order, {
    provider: event.orderId,
    at,
    by: 'merchant',
    accessUntil: event.accessUntil,
  });
  return applied;
}

/** The same money may already be on record from a bank slip. A person decides, because amounts repeat. */
async function paidByHand(tx: Transaction, event: Payment) {
  const { rows } = await tx.query(
    `select 1 from manual_payments m join orders o on (o.workspace_id,o.ref)=(m.workspace_id,m.ref)
     join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
     where m.state<>'rejected' and (lower(m.reference)=lower($1) or (q.amount=$2 and q.currency=$3
       and m.paid_at between $4::timestamptz-interval '3 days' and $4::timestamptz+interval '3 days')) limit 1`,
    [event.orderId, event.amount, event.currency, event.occurredAt],
  );
  return rows.length > 0;
}

async function applyRefund(
  tx: Transaction,
  workspace: string,
  order: Order,
  event: Extract<MerchantEvent, { event: 'refund' }>,
): Promise<Outcome> {
  const { rows } = await tx.query<{ amount: number }>(
    'select amount from refunds where ref=$1 and refund_id=$2',
    [order.ref, event.refundId],
  );
  if (rows.length) return rows[0].amount === event.amount ? ignored : review('refundDiffers', order);
  if (order.refunded + event.amount > order.amount) return review('refundTooLarge', order);
  await tx.query(
    'insert into refunds (workspace_id,ref,refund_id,amount,refunded_at) values ($1,$2,$3,$4,$5)',
    [workspace, order.ref, event.refundId, event.amount, event.occurredAt],
  );
  await tx.query('update orders set refunded=refunded+$1 where ref=$2', [event.amount, order.ref]);
  // Nobody waits for something they have been paid back for.
  if (order.refunded + event.amount === order.amount) await closeLateCase(tx, workspace, order.ref);
  await noteRefund(tx, workspace, order.ref);
  await audit(tx, workspace, 'merchant', 'refund', order.ref, {
    before: { refunded: order.refunded },
    after: { refunded: order.refunded + event.amount },
  });
  return applied;
}
