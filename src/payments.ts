import { z } from 'zod';
import { audit, can, inMoneyScope, inScope, inTurn, leadsAll, membership, worksInbox } from './access.ts';
import { closeClaim, holdPurchases, openClaim, releasePurchases, verifiers } from './claims.ts';
import { moveEnd } from './outreach-hand.ts';
import { checkoutRef } from './connector.ts';
import type { Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { closeLateCase } from './case-hold.ts';
import { requireReviewer } from './issues.ts';
import { noteRefund } from './conversion-events.ts';
import { dispatchOrder, fulfilOrder, lockOrder, type Order, settleOrder } from './orders.ts';
import { reviewDeal } from './reminder-rules.ts';
import { commerceOf } from './site.ts';

const words = (longest: number) => z.string().trim().min(1).max(longest);
const money = {
  method: z.enum(['bank', 'cash', 'card', 'wallet', 'other']),
  reference: z.string().trim().min(3).max(120),
  paidAt: z.iso.datetime({ offset: true }),
};
/** Says that a similar online payment was looked at and is a different one. */
const separate = z.boolean().optional();
/** Says that the same reference on a payment made another way was looked at and is a different one. */
const repeated = z.boolean().optional();
export const paymentActions = [
  z
    .object({
      action: z.literal('claim-payment'),
      ref: checkoutRef,
      /** A picture or a PDF from the same chat. It proves nothing. */
      attachment: uuid.optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('settle-claim'),
      claim: uuid,
      /** The payment that was found. Without it there has to be a reason why none was. */
      found: z
        .object({ ...money, separate, repeated })
        .strict()
        .optional(),
      reason: words(500).optional(),
    })
    .strict()
    .refine(({ found, reason }) => !found !== !reason),
  z
    .object({
      action: z.literal('record-payment'),
      ref: checkoutRef,
      ...money,
      note: words(1000).optional(),
      repeated,
    })
    .strict(),
  z
    .object({
      action: z.literal('review-payment'),
      payment: uuid,
      approve: z.boolean(),
      reason: words(500).optional(),
      separate,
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
  z
    .object({
      action: z.literal('complete-order'),
      ref: checkoutRef,
      /** The last day the customer has what they paid for. Nothing is said about sales without an end. */
      accessUntil: z.iso.date().optional(),
    })
    .strict(),
  /** Corrects the last day, or takes it away. */
  z
    .object({ action: z.literal('access-end'), ref: checkoutRef, accessUntil: z.iso.date().nullable() })
    .strict(),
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
  if (actor === recordedBy && (await verifiers(tx, order.conversation_id)).some((id) => id !== actor))
    throw new ClientError(409, 'needsOtherReviewer');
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

/** The same money may have been typed in under another method, so whoever types it now hears of it before it is saved. */
async function requireNewReference(
  tx: Transaction,
  workspace: string,
  { method, reference, repeated }: { method: string; reference: string; repeated?: boolean },
) {
  if (repeated) return;
  // Two people could type it at the same moment, and neither would hear of the other.
  await inTurn(tx, `${workspace} reference ${reference.toLowerCase()}`);
  const { rows } = await tx.query<{ method: string }>(
    `select method from manual_payments where lower(reference)=lower($1) and state<>'rejected' and reference<>'[erased]'
     order by method=$2 desc,recorded_at limit 1`,
    [reference, method],
  );
  // With this very method it is refused below, whatever anybody says.
  if (rows[0] && rows[0].method !== method)
    throw new ClientError(409, 'referenceElsewhere', { about: rows[0].method });
}

const requirePast = (paidAt: string) => {
  if (Date.parse(paidAt) > Date.now() + 300_000) throw new ClientError(400, 'inFuture');
};
/** The very end of that day in the zone of the business, whose days staff and customers go by. */
async function endOfDay(tx: Transaction, workspace: string, day: string) {
  const { rows } = await tx.query<{ at: Date; past: boolean }>(
    `select x.at,x.at<=now() past from workspaces w cross join lateral (
       select ($2::date+time '23:59:59') at time zone w.time_zone "at") x where w.id=$1`,
    [workspace, day],
  );
  if (rows[0].past) throw new ClientError(400, 'past');
  return rows[0].at.toISOString();
}

/** The website gives access or ships the goods, so only it can say when that has happened and when it ends. */
async function requireByHand(tx: Transaction, workspace: string, order: Order) {
  const { rows } = await tx.query<{ source_id: string | null }>('select source_id from quotes where id=$1', [
    order.quote_id,
  ]);
  if (rows[0].source_id && (await commerceOf(tx, workspace))?.site)
    throw new ClientError(409, 'managedOnSite');
}

/** An order cannot be paid before it was made, whatever the date on the receipt says. */
const settledAt = (order: Order, paidAt: Date) =>
  new Date(Math.max(paidAt.getTime(), order.created_at.getTime()));

/** A member passes on that the customer says they paid. */
async function claimPayment(
  tx: Transaction,
  workspace: string,
  actor: string,
  { ref, attachment }: Extract<PaymentAction, { action: 'claim-payment' }>,
) {
  const order = await requireOrder(tx, ref);
  const { rows: here } = await tx.query('select 1 from conversations where id=$1 and erased_at is null', [
    order.conversation_id,
  ]);
  if (!here.length) throw new ClientError(404, 'missing', { subject: ref });
  if (order.status !== 'awaiting') throw new ClientError(409, 'alreadyPaid');
  if (attachment) {
    const { rows } = await tx.query<{ media_type: string }>(
      'select media_type from attachments where id=$1 and conversation_id=$2 and ready_at is not null',
      [attachment, order.conversation_id],
    );
    if (!rows[0]) throw new ClientError(404, 'missing', { subject: attachment });
    if (!/^image\/|^application\/pdf$/.test(rows[0].media_type))
      throw new ClientError(415, 'unsupportedFile');
  }
  return { id: await openClaim(tx, workspace, order, { by: actor, attachment }) };
}

/** No payment was found, so reminders go on. */
async function denyClaim(tx: Transaction, workspace: string, actor: string, order: Order, reason: string) {
  await closeClaim(tx, order, { state: 'not_found', reason }, actor);
  await releasePurchases(tx, workspace, order.conversation_id);
}

async function settleClaim(
  tx: Transaction,
  workspace: string,
  actor: string,
  { claim, found, reason }: Extract<PaymentAction, { action: 'settle-claim' }>,
) {
  await requireReviewer(tx, workspace, actor);
  const { rows } = await tx.query<{ ref: string }>('select ref from payment_claims where id=$1', [claim]);
  if (!rows[0]) throw new ClientError(404, 'missing', { subject: claim });
  // The order first, as everything that settles one takes them.
  const order = await requireOrder(tx, rows[0].ref, inMoneyScope);
  const { rows: open } = await tx.query<{ claimed_by: string | null }>(
    "select claimed_by from payment_claims where id=$1 and state='open' for update",
    [claim],
  );
  if (!open[0]) throw new ClientError(409, 'changed');
  if (!found) {
    await denyClaim(tx, workspace, actor, order, reason!);
    await audit(tx, workspace, actor, 'payment.not_found', order.ref, {
      before: { state: 'open' },
      after: { state: 'not_found' },
      reason,
    });
    return { id: claim };
  }
  requirePast(found.paidAt);
  // The customer told the agent, so whoever looks now is the first person to say so.
  const { claimed_by: by } = open[0];
  if (by) await requireOtherPerson(tx, order, actor, by);
  if (order.status !== 'awaiting') throw new ClientError(409, 'alreadyPaid');
  const paidAt = new Date(found.paidAt);
  if (!found.separate && (await onlineTwin(tx, { ...order, reference: found.reference, paidAt })))
    throw new ClientError(409, 'matchingOnline');
  await requireNewReference(tx, workspace, found);
  const id = crypto.randomUUID();
  await tx
    .query(
      `insert into manual_payments (workspace_id,id,ref,method,reference,paid_at,recorded_by,state,reviewed_by,reviewed_at)
       values ($1,$2,$3,$4,$5,$6,$7,'approved',$8,now())`,
      [workspace, id, order.ref, found.method, found.reference, found.paidAt, by ?? actor, actor],
    )
    .catch(duplicateReference);
  await audit(tx, workspace, actor, 'payment.approved', order.ref, {
    before: { state: 'open' },
    after: { state: 'verified', method: found.method },
    reason: actor === by ? 'No other reviewer' : undefined,
  });
  await settleOrder(tx, workspace, order, {
    provider: `manual:${id}`,
    at: settledAt(order, paidAt),
    by: actor,
  });
  return { id: claim };
}

export async function actPayment(tx: Transaction, workspace: string, actor: string, action: PaymentAction) {
  const member = await membership(tx, workspace, actor);
  switch (action.action) {
    case 'claim-payment':
      if (!worksInbox(member.role)) throw new ClientError(403, 'denied');
      return claimPayment(tx, workspace, actor, action);
    case 'settle-claim':
      return settleClaim(tx, workspace, actor, action);
    case 'record-payment': {
      // Whoever talks to the customer may pass on what they were told. It counts for nothing until it is verified.
      if (!worksInbox(member.role) && !can(member, 'verify_payments')) throw new ClientError(403, 'denied');
      const order = await requireOrder(tx, action.ref);
      if (order.status !== 'awaiting') throw new ClientError(409, 'alreadyPaid');
      requirePast(action.paidAt);
      await requireNewReference(tx, workspace, action);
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
      await holdPurchases(tx, order);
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
          at: settledAt(order, payment.paid_at),
          by: actor,
        });
      else await denyClaim(tx, workspace, actor, order, action.reason!);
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
        `insert into refunds (workspace_id,ref,refund_id,amount,reference_key) values ($1,$2,$3,$4,lower($5))
         on conflict do nothing returning ref`,
        [workspace, action.ref, `manual:${action.reference}`, action.amount, action.reference],
      );
      if (!made.rows.length) throw new ClientError(409, 'referenceUsed');
      await tx.query('update orders set refunded=refunded+$2 where ref=$1', [action.ref, action.amount]);
      if (order.refunded + action.amount === order.amount) await closeLateCase(tx, workspace, action.ref);
      await noteRefund(tx, workspace, action.ref);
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
      await requireByHand(tx, workspace, order);
      const now = { at: new Date(), by: actor };
      if (action.action === 'dispatch') await dispatchOrder(tx, workspace, order, { ...action, ...now });
      else {
        const { accessUntil } = action;
        await fulfilOrder(tx, workspace, order, {
          ...now,
          ...(accessUntil && { accessUntil: await endOfDay(tx, workspace, accessUntil) }),
        });
      }
      return { id: action.ref };
    }
    case 'access-end': {
      if (!worksInbox(member.role)) throw new ClientError(403, 'denied');
      const order = await requireOrder(tx, action.ref);
      if (order.status !== 'fulfilled' || order.refunded >= order.amount)
        throw new ClientError(409, 'closed');
      await requireByHand(tx, workspace, order);
      const { rows } = await tx.query<{ was: Date | null }>(
        'select access_until was from orders where ref=$1',
        [action.ref],
      );
      const until = action.accessUntil && (await endOfDay(tx, workspace, action.accessUntil));
      await moveEnd(tx, workspace, action.ref, () =>
        tx.query('update orders set access_until=$2,access_ended_at=null where ref=$1', [action.ref, until]),
      );
      await reviewDeal(tx, workspace, order.conversation_id);
      await audit(tx, workspace, actor, 'fulfilment.end', action.ref, {
        before: { accessUntil: rows[0].was?.toISOString() ?? null },
        after: { accessUntil: until },
      });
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
