import { z } from 'zod';
import { audit, can, inMoneyScope, inScope, leadsAll, membership, opensFor, worksInbox } from './access.ts';
import { checkoutRef } from './connector.ts';
import type { Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { requireReviewer, settleIssues } from './issues.ts';
import { dispatchOrder, fulfilOrder, lockOrder, type Order, settleOrder } from './orders.ts';
import { commerceOf } from './site.ts';

const words = (longest: number) => z.string().trim().min(1).max(longest);
export const paymentActions = [
  z
    .object({
      action: z.literal('record-payment'),
      ref: checkoutRef,
      method: z.enum(['bank', 'cash', 'card', 'wallet', 'other']),
      reference: z.string().trim().min(3).max(120),
      paidAt: z.iso.datetime({ offset: true }),
      note: words(1000).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('review-payment'),
      payment: uuid,
      approve: z.boolean(),
      reason: words(500).optional(),
      /** Says that a similar online payment was looked at and is a different one. */
      separate: z.boolean().optional(),
    })
    .strict()
    .refine(({ approve, reason }) => approve || reason),
  z
    .object({
      action: z.literal('record-refund'),
      ref: checkoutRef,
      amount: z.number().int().positive().max(1_000_000_000),
      reference: z.string().trim().min(3).max(120),
      reason: words(500),
    })
    .strict(),
  z
    .object({
      action: z.literal('dispatch'),
      ref: checkoutRef,
      carrier: words(80).optional(),
      tracking: words(200).optional(),
    })
    .strict(),
  z.object({ action: z.literal('complete-order'), ref: checkoutRef }).strict(),
  z
    .object({
      action: z.literal('count-stock'),
      product: uuid,
      /** Null stops counting this item. */
      stock: z.number().int().min(0).max(1_000_000_000).nullable(),
    })
    .strict(),
] as const;
type PaymentAction = z.infer<(typeof paymentActions)[number]>;

async function requireOrder(tx: Transaction, ref: string, reach = inScope) {
  const order = await lockOrder(tx, ref);
  const { rows } = await tx.query(`select 1 from conversations c where c.id=$1 and ${reach('c')}`, [
    order?.conversation_id ?? null,
  ]);
  if (!order || !rows.length) throw new ClientError(404, 'missing', { subject: ref });
  return order;
}

/** A second person confirms money that no system reported. A business of one has nobody else, so its owner may. */
async function requireOtherPerson(tx: Transaction, order: Order, actor: string, recordedBy: string) {
  if (actor !== recordedBy) return;
  // The supervisor of another team cannot reach this order, so waiting for them would last forever.
  const { rows } = await tx.query(
    `select 1 from memberships m join conversations c on c.workspace_id=m.workspace_id and c.id=$1
     where m.user_id<>$2 and m.revoked_at is null and (m.role='owner' or ('verify_payments'=any(m.permissions)
       and (m.role<>'manager' or ${opensFor('m', 'c')}))) limit 1`,
    [order.conversation_id, actor],
  );
  if (rows.length) throw new ClientError(409, 'needsOtherReviewer');
}

/** A payment the website reported that could be this same money. */
const onlineTwin = async (
  tx: Transaction,
  about: { reference: string; amount: number; currency: string; paidAt: Date },
) =>
  (
    await tx.query<{ event_id: string }>(
      `select event_id from merchant_events e where payload->>'event'='payment' and disposition<>'ignored'
         and (lower(payload->>'orderId')=lower($1) or (disposition='needs_review' and (payload->>'amount')::int=$2
           and payload->>'currency'=$3 and exists (select 1 from sales_issues i where i.event_id=e.event_id and i.resolved_at is null)
           and (payload->>'occurredAt')::timestamptz between $4::timestamptz-interval '7 days' and $4::timestamptz+interval '7 days'))
       limit 1`,
      [about.reference, about.amount, about.currency, about.paidAt],
    )
  ).rows[0];

const duplicateReference = (error: unknown) => {
  const { constraint } = error as { constraint?: string };
  if (constraint === 'manual_payments_reference') throw new ClientError(409, 'referenceUsed');
  if (constraint === 'manual_payments_order') throw new ClientError(409, 'paymentRecorded');
  throw error;
};

export async function actPayment(tx: Transaction, workspace: string, actor: string, action: PaymentAction) {
  const member = await membership(tx, workspace, actor);
  switch (action.action) {
    case 'record-payment': {
      // Whoever talks to the customer may pass on what they were told. It counts for nothing until it is verified.
      if (!worksInbox(member.role) && !can(member, 'verify_payments')) throw new ClientError(403, 'denied');
      const order = await requireOrder(tx, action.ref);
      if (order.status !== 'awaiting') throw new ClientError(409, 'alreadyPaid');
      if (Date.parse(action.paidAt) > Date.now() + 300_000) throw new ClientError(400, 'inFuture');
      const id = crypto.randomUUID();
      await tx
        .query(
          `insert into manual_payments (workspace_id,id,ref,method,reference,paid_at,note,recorded_by)
           values ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            workspace,
            id,
            action.ref,
            action.method,
            action.reference,
            action.paidAt,
            action.note ?? null,
            actor,
          ],
        )
        .catch(duplicateReference);
      await tx.query('update opportunities set sales_owner=coalesce(sales_owner,$2) where id=$1', [
        order.opportunity_id,
        member.role === 'finance' ? null : actor,
      ]);
      await audit(tx, workspace, actor, 'payment.recorded', action.ref, {
        after: { amount: order.amount, currency: order.currency, method: action.method },
      });
      return { id };
    }
    case 'review-payment': {
      await requireReviewer(tx, workspace, actor);
      const { rows } = await tx.query<{
        ref: string;
        reference: string;
        paid_at: Date;
        recorded_by: string;
      }>(
        "select ref,reference,paid_at,recorded_by from manual_payments where id=$1 and state='waiting' for update",
        [action.payment],
      );
      const [payment] = rows;
      if (!payment) throw new ClientError(409, 'closed');
      const order = await requireOrder(tx, payment.ref, inMoneyScope);
      if (action.approve) {
        await requireOtherPerson(tx, order, actor, payment.recorded_by);
        if (order.status !== 'awaiting') throw new ClientError(409, 'alreadyPaid');
        const twin = await onlineTwin(tx, {
          ...order,
          reference: payment.reference,
          paidAt: payment.paid_at,
        });
        if (twin && !action.separate) throw new ClientError(409, 'matchingOnline');
      }
      await tx.query(
        'update manual_payments set state=$2,reviewed_by=$3,reviewed_at=now(),reason=$4 where id=$1',
        [action.payment, action.approve ? 'approved' : 'rejected', actor, action.reason ?? null],
      );
      await audit(
        tx,
        workspace,
        actor,
        action.approve ? 'payment.approved' : 'payment.rejected',
        payment.ref,
        {
          before: { state: 'waiting' },
          after: { state: action.approve ? 'approved' : 'rejected' },
          reason: action.reason ?? (actor === payment.recorded_by ? 'No other reviewer' : undefined),
        },
      );
      if (action.approve)
        await settleOrder(tx, workspace, order, {
          provider: `manual:${action.payment}`,
          at: new Date(Math.max(payment.paid_at.getTime(), order.created_at.getTime())),
          by: actor,
        });
      return { id: action.payment };
    }
    case 'record-refund': {
      await requireReviewer(tx, workspace, actor);
      const order = await requireOrder(tx, action.ref, inMoneyScope);
      // Money taken online goes back online, and the website reports it. Recording it here too would count it twice.
      if (order.status === 'awaiting' || !order.provider_ref?.startsWith('manual:'))
        throw new ClientError(409, 'refundOnline');
      if (order.refunded + action.amount > order.amount) throw new ClientError(409, 'refundTooLarge');
      const made = await tx.query(
        `insert into refunds (workspace_id,ref,refund_id,amount) values ($1,$2,$3,$4) on conflict do nothing returning ref`,
        [workspace, action.ref, `manual:${action.reference}`, action.amount],
      );
      if (!made.rows.length) throw new ClientError(409, 'referenceUsed');
      await tx.query('update orders set refunded=refunded+$2 where ref=$1', [action.ref, action.amount]);
      if (order.refunded + action.amount === order.amount)
        await settleIssues(tx, 'access', action.ref, 'Refunded');
      await audit(tx, workspace, actor, 'refund', action.ref, {
        before: { refunded: order.refunded },
        after: { refunded: order.refunded + action.amount },
        reason: action.reason,
      });
      return { id: action.ref };
    }
    case 'dispatch':
    case 'complete-order': {
      if (!worksInbox(member.role)) throw new ClientError(403, 'denied');
      const order = await requireOrder(tx, action.ref);
      if (order.status === 'awaiting') throw new ClientError(409, 'notPaid');
      if (order.status === 'fulfilled') throw new ClientError(409, 'closed');
      const { rows } = await tx.query<{ source_id: string | null }>(
        'select source_id from quotes where id=$1',
        [order.quote_id],
      );
      // The website gives access or ships the goods, so only it can say when that has happened.
      if (rows[0].source_id && (await commerceOf(tx, workspace))?.site)
        throw new ClientError(409, 'managedOnSite');
      const now = { at: new Date(), by: actor };
      if (action.action === 'dispatch') await dispatchOrder(tx, workspace, order, { ...action, ...now });
      else await fulfilOrder(tx, workspace, order, now);
      return { id: action.ref };
    }
    case 'count-stock': {
      // Stock is counted once for everyone, so one team's supervisor does not set it.
      if (!leadsAll(member)) throw new ClientError(403, 'denied');
      const { rows } = await tx.query<{ stock: number | null; source_id: string | null }>(
        'select stock,source_id from products where id=$1 for update',
        [action.product],
      );
      const [item] = rows;
      if (!item) throw new ClientError(404, 'missing');
      if (item.source_id) throw new ClientError(409, 'managedOnSite');
      await tx.query('update products set stock=$2,updated_at=now() where id=$1', [
        action.product,
        action.stock,
      ]);
      const change = (action.stock ?? 0) - (item.stock ?? 0);
      if (change)
        await tx.query(
          "insert into stock_moves (workspace_id,product_id,change,reason,actor) values ($1,$2,$3,'counted',$4)",
          [workspace, action.product, change, actor],
        );
      await audit(tx, workspace, actor, 'stock.counted', action.product, {
        before: { stock: item.stock },
        after: { stock: action.stock },
      });
      return { id: action.product };
    }
  }
}
