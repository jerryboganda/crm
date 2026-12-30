import { z } from 'zod';
import { origin, type Transaction } from '../../db.ts';
import { stripeSettings } from '../../config.ts';
import { ClientError } from '../../http.ts';
import { enqueue, type Job } from '../../jobs.ts';
import { recordPayment, recordRefund } from '../by-hand.ts';
import { asking, stripeClient } from '../stripe.ts';
import { note } from './audit.ts';
import { asNobody, asOperator, conflict, denied, invalid, iso, missing } from './common.ts';

export type Order = {
  id: string;
  ref: string;
  business: string;
  proposal_id: string;
  version: number;
  action: string;
  approval_id: string;
  approver_id: string;
  plan_id: string | null;
  plan_revision: number | null;
  plan_name: string | null;
  currency: string;
  amount: number;
  discount: number;
  tax: number;
  seats: number;
  channels: number | null;
  numbers: number | null;
  months: number | null;
  starts_on: string;
  ends_before: string;
  payment_method: 'card' | 'bank' | 'cash' | 'online' | 'other' | 'credit' | null;
  credit_days: number | null;
  rules_version: number;
  created_at: Date;
  expires_at: Date;
  cancelled_at: Date | null;
  fulfilled_at: Date | null;
  term_id: string | null;
  /** Money that counts: from the card provider or checked by a second person, less what was given back. */
  settled: number;
  unchecked: number;
  refunded: number;
  disputed: boolean;
  accepted: boolean;
  /** When the balance of an agreed credit has to be in. */
  due_on: string | null;
};

const orderQuery = `select o.id,o.ref,o.business,o.proposal_id,o.version,o.action,o.approval_id,o.approver_id,o.plan_id,
  o.plan_revision,o.plan_name,o.currency::text currency,o.amount,o.discount,o.tax,o.seats,o.channels,o.numbers,o.months,
  o.starts_on::text starts_on,o.ends_before::text ends_before,o.payment_method,o.credit_days,o.rules_version,o.created_at,
  o.expires_at,o.cancelled_at,o.fulfilled_at,o.term_id,
  coalesce((select sum(p.amount-p.refunded) from platform_payments p where p.order_id=o.id and p.rejected_at is null
    and (p.source='stripe' or p.checked_at is not null)),0)::int settled,
  coalesce((select sum(p.amount) from platform_payments p where p.order_id=o.id and p.rejected_at is null
    and p.source='offline' and p.checked_at is null),0)::int unchecked,
  coalesce((select sum(p.refunded) from platform_payments p where p.order_id=o.id),0)::int refunded,
  exists (select 1 from platform_payments p where p.order_id=o.id and p.disputed_at is not null
    and p.dispute_closed_at is null) disputed,
  exists (select 1 from platform_acceptances a where a.order_id=o.id and a.accepted_at is not null and a.revoked_at is null) accepted,
  case when o.payment_method='credit' then (o.starts_on+o.credit_days)::text end due_on
  from platform_orders o`;

export const ordersOf = async (tx: Transaction, business: string | null, most = 50) =>
  (
    await tx.query<Order>(
      `${orderQuery} where ($1::uuid is null or o.business=$1) order by o.created_at desc,o.ref limit $2`,
      [business, most],
    )
  ).rows;

export async function orderNamed(tx: Transaction, ref: string, lock = false) {
  if (lock) await tx.query('select 1 from platform_orders where ref=$1 for update', [ref]);
  const { rows } = await tx.query<Order>(`${orderQuery} where o.ref=$1`, [ref]);
  if (!rows[0]) throw missing();
  return rows[0];
}
export async function orderForApproval(tx: Transaction, approval: string) {
  const { rows } = await tx.query<Order>(`${orderQuery} where o.approval_id=$1`, [approval]);
  return rows[0] ?? null;
}

export type OrderState =
  | 'awaitingAcceptance'
  | 'awaitingPayment'
  | 'settled'
  | 'credit'
  | 'disputed'
  | 'fulfilled'
  | 'cancelled'
  | 'expired';

export const dueOf = (order: Pick<Order, 'amount' | 'tax'>) => order.amount + order.tax;
export const paid = (order: Order) => !order.disputed && order.settled >= dueOf(order);
/** Access may be given: the money is in, or credit was written into what the person approved. */
export const mayActivate = (order: Order) => paid(order) || order.payment_method === 'credit';

export function orderState(order: Order): OrderState {
  if (order.cancelled_at) return 'cancelled';
  if (order.disputed) return 'disputed';
  if (order.fulfilled_at) return 'fulfilled';
  if (order.expires_at.getTime() <= Date.now()) return 'expired';
  if (!order.accepted) return 'awaitingAcceptance';
  if (paid(order)) return 'settled';
  return order.payment_method === 'credit' ? 'credit' : 'awaitingPayment';
}

export const orderView = (order: Order) => ({
  ref: order.ref,
  businessId: order.business,
  proposalId: order.proposal_id,
  version: order.version,
  action: order.action,
  state: orderState(order),
  plan: order.plan_name,
  planRevision: order.plan_revision,
  currency: order.currency,
  amountMinor: order.amount,
  discountMinor: order.discount,
  taxMinor: order.tax,
  dueMinor: dueOf(order),
  settledMinor: order.settled,
  uncheckedMinor: order.unchecked,
  refundedMinor: order.refunded,
  seats: order.seats,
  channels: order.channels,
  whatsappNumbers: order.numbers,
  months: order.months,
  startsOn: order.starts_on,
  endsBefore: order.ends_before,
  paymentMethod: order.payment_method,
  balanceDueOn: order.due_on,
  accepted: order.accepted,
  approver: order.approver_id,
  rulesVersion: order.rules_version,
  createdAt: iso(order.created_at),
  expiresAt: iso(order.expires_at),
});

export const wake = (tx: Transaction, business: string) =>
  tx.query('select wake_platform_operations($1)', [business]);

/**
 * Keeps the agreed period in step with the money, for an order that was carried out before all of it was in (credit)
 * or that money was given back on since. Needs the business's scope and an operator.
 */
export async function settleTerm(tx: Transaction, operator: string, order: Order) {
  if (!order.term_id) return;
  const { rows } = await tx.query<{ paid_on: Date | null; refunded: number; amount: number }>(
    'select paid_on,refunded,amount from subscription_terms where id=$1',
    [order.term_id],
  );
  const term = rows[0];
  if (!term) return;
  if (!term.paid_on && paid(order) && dueOf(order)) {
    const { rows: last } = await tx.query<{
      on: string;
      method: 'bank' | 'cash' | 'card' | 'online' | 'other';
      reference: string;
    }>(
      `select received_on::text "on",method,reference from platform_payments where order_id=$1 and rejected_at is null
         order by received_on desc,recorded_at desc limit 1`,
      [order.id],
    );
    await recordPayment(tx, order.business, order.term_id, {
      ...last[0],
      reference: last[0].reference.slice(0, 120),
    });
  }
  const back = Math.min(order.refunded, term.amount);
  const { rows: now } = await tx.query<{ paid_on: Date | null }>(
    'select paid_on from subscription_terms where id=$1',
    [order.term_id],
  );
  if (now[0].paid_on && back !== term.refunded)
    await recordRefund(tx, order.business, operator, order.term_id, back);
}

export const receiptShape = z
  .object({
    order: z.string().regex(/^ord_[0-9a-f]{16}$/),
    amountMinor: z.number().int().min(1).max(2_000_000_000),
    currency: z.string().regex(/^[A-Z]{3}$/),
    receivedOn: z.iso.date(),
    method: z.enum(['bank', 'cash', 'online', 'card', 'other']),
    /** The bank's or the receipt's own number. One number records one payment. */
    reference: z.string().trim().min(3).max(120),
    invoice: z.string().trim().max(120).default(''),
    /** What was looked at: a statement line, a receipt. A message or a screenshot is not enough. */
    evidence: z.string().trim().min(3).max(500),
  })
  .strict();

export async function recordReceipt(
  tx: Transaction,
  operator: string,
  receipt: z.infer<typeof receiptShape>,
) {
  const order = await orderNamed(tx, receipt.order, true);
  if (order.cancelled_at) throw conflict('orderCancelled');
  if (order.currency !== receipt.currency) throw invalid('currency');
  const { rows: ahead } = await tx.query<{ yes: boolean }>(
    "select $1::date>(now()+interval '1 day')::date yes",
    [receipt.receivedOn],
  );
  if (ahead[0].yes) throw conflict('paidLater');
  if (receipt.amountMinor > dueOf(order) - order.settled - order.unchecked) throw conflict('moreThanDue');
  const { rows } = await tx.query<{ id: string }>(
    `insert into platform_payments (order_id,business,source,reference,invoice,evidence,currency,due,amount,received_on,
       method,recorded_by) values ($1,$2,'offline',$3,$4,$5,$6,$7,$8,$9,$10,$11)
     on conflict (source,reference) where rejected_at is null do nothing returning id`,
    [
      order.id,
      order.business,
      receipt.reference,
      receipt.invoice || null,
      receipt.evidence,
      order.currency,
      dueOf(order),
      receipt.amountMinor,
      receipt.receivedOn,
      receipt.method,
      operator,
    ],
  );
  if (!rows.length) throw conflict('referenceUsed');
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'payment.recorded',
    outcome: 'succeeded',
    business: order.business,
    proposal: order.proposal_id,
    version: order.version,
    after: {
      payment: rows[0].id,
      order: order.ref,
      amountMinor: receipt.amountMinor,
      currency: order.currency,
    },
  });
  return { id: rows[0].id };
}

type Payment = {
  id: string;
  order_id: string;
  business: string;
  source: string;
  recorded_by: string;
  refunded: number;
  checked_at: Date | null;
  rejected_at: Date | null;
  amount: number;
};
const paymentNamed = async (tx: Transaction, id: string) => {
  const { rows } = await tx.query<Payment>(
    'select id,order_id,business,source,recorded_by,checked_at,rejected_at,amount,refunded from platform_payments where id=$1 for update',
    [id],
  );
  if (!rows[0]) throw missing();
  return rows[0];
};

/** The second pair of eyes. Whoever recorded a payment can never be the one who accepts it. */
export async function checkReceipt(operator: string, id: string, accept: boolean, reason: string) {
  const business = await asOperator(operator, async (tx) => (await paymentNamed(tx, id)).business);
  return asOperator(
    operator,
    async (tx) => {
      const payment = await paymentNamed(tx, id);
      if (payment.source !== 'offline' || payment.checked_at || payment.rejected_at)
        throw conflict('changed');
      if (payment.recorded_by === operator) throw denied('secondPerson');
      if (accept)
        await tx.query('update platform_payments set checked_by=$2,checked_at=now() where id=$1', [
          id,
          operator,
        ]);
      else
        await tx.query('update platform_payments set rejected_at=now(),rejected_reason=$2 where id=$1', [
          id,
          reason,
        ]);
      const { rows } = await tx.query<{ ref: string }>('select ref from platform_orders where id=$1', [
        payment.order_id,
      ]);
      const order = await orderNamed(tx, rows[0].ref);
      if (accept) {
        await settleTerm(tx, operator, order);
        await wake(tx, business);
      }
      await note(tx, {
        actor: { id: operator, kind: 'operator' },
        action: accept ? 'payment.checked' : 'payment.rejected',
        outcome: 'succeeded',
        business,
        proposal: order.proposal_id,
        version: order.version,
        reason: reason || null,
        after: { payment: id, order: order.ref, amountMinor: payment.amount, currency: order.currency },
      });
      return { id };
    },
    business,
  );
}

/** Money given back outside the card provider. It is done by hand, by a person, never by a program. */
export async function refundReceipt(operator: string, id: string, amount: number) {
  const business = await asOperator(operator, async (tx) => (await paymentNamed(tx, id)).business);
  return asOperator(
    operator,
    async (tx) => {
      const payment = await paymentNamed(tx, id);
      if (!payment.checked_at && payment.source === 'offline') throw conflict('changed');
      if (amount > payment.amount) throw conflict('refundTooLarge');
      if (payment.source === 'stripe' && amount < payment.refunded) throw conflict('providerRefund');
      await tx.query('update platform_payments set refunded=$2 where id=$1', [id, amount]);
      const { rows } = await tx.query<{ ref: string }>('select ref from platform_orders where id=$1', [
        payment.order_id,
      ]);
      const order = await orderNamed(tx, rows[0].ref);
      await settleTerm(tx, operator, order);
      await note(tx, {
        actor: { id: operator, kind: 'operator' },
        action: 'payment.refunded',
        outcome: 'succeeded',
        business,
        after: { payment: id, order: order.ref, refundedMinor: amount, currency: order.currency },
      });
      return { id };
    },
    business,
  );
}

export async function cancelOrder(tx: Transaction, operator: string, ref: string) {
  const order = await orderNamed(tx, ref, true);
  if (order.fulfilled_at) throw conflict('orderFulfilled');
  if (order.cancelled_at) return;
  await tx.query('update platform_orders set cancelled_at=now() where ref=$1', [ref]);
  await tx.query(
    `update platform_operations set status='failed',reason='orderCancelled',finished_at=now(),updated_at=now()
     where approval_id=$1 and status in ('queued','running','blocked')`,
    [order.approval_id],
  );
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'order.cancelled',
    outcome: 'succeeded',
    business: order.business,
    proposal: order.proposal_id,
    version: order.version,
  });
}

/** A page at the card provider for exactly this order. Only the signed event it sends later counts as payment. */
export async function paymentLink(operator: string, ref: string) {
  const order = await asOperator(operator, (tx) => orderNamed(tx, ref));
  if (order.cancelled_at) throw conflict('orderCancelled');
  if (order.payment_method === null) throw conflict('nothingDue');
  const outstanding = dueOf(order) - order.settled - order.unchecked;
  if (outstanding !== dueOf(order)) throw conflict('partlyPaid');
  if (!stripeSettings()) throw new ClientError(409, 'billingOff');
  const session = await asking(() =>
    stripeClient().checkout.sessions.create(
      {
        mode: 'payment',
        client_reference_id: order.ref,
        metadata: { crm_order: order.ref },
        payment_intent_data: { metadata: { crm_order: order.ref } },
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: order.currency.toLowerCase(),
              unit_amount: outstanding,
              product_data: { name: `${order.plan_name} (${order.starts_on} to ${order.ends_before})` },
            },
          },
        ],
        success_url: `${origin}/accept?paid=1`,
        cancel_url: `${origin}/accept?paid=0`,
      },
      { idempotencyKey: `order:${order.ref}` },
    ),
  );
  await asOperator(operator, (tx) =>
    note(tx, {
      actor: { id: operator, kind: 'operator' },
      action: 'payment.link',
      outcome: 'succeeded',
      business: order.business,
      after: { order: order.ref, amountMinor: outstanding, currency: order.currency },
    }),
  );
  return { url: session.url! };
}

/** Run by the worker after a card event, under the person who approved the order. */
export async function settleOrderJob({ workspace_id: business, subject: ref }: Job) {
  const { rows } = await asNobody((tx) =>
    tx.query<{ approver_id: string }>('select approver_id from platform_order_named($1)', [ref]),
  );
  if (!rows[0]) return;
  const approver = rows[0].approver_id;
  await asOperator(approver, async (tx) => settleTerm(tx, approver, await orderNamed(tx, ref)), business);
}

export const settleLater = (tx: Transaction, business: string, ref: string) =>
  enqueue(tx, business, 'platform.settle', ref);
