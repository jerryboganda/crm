import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { database, scoped, type Transaction } from './db';
import { ClientError, uuid } from './http';

export const checkoutRef = z.string().regex(/^[0-9a-f]{32}$/);
const identifier = z.string().min(1).max(120);
const payment = z
  .object({
    id: identifier,
    ref: checkoutRef,
    occurredAt: z.iso.datetime(),
    event: z.enum(['checkout', 'payment', 'refund', 'fulfilment']),
    amount: z.number().int().positive().max(1_000_000_000),
    currency: z.string().regex(/^[A-Z]{3}$/),
    orderId: identifier,
    refundId: identifier.optional(),
  })
  .refine((data) => data.event !== 'refund' || data.refundId !== undefined);
type Payment = z.infer<typeof payment>;

export async function signMerchant(workspace: string, timestamp: string, raw: string) {
  const { secret } = await database();
  const key = createHmac('sha256', secret).update(`sandbox:merchant:${workspace}`).digest();
  return createHmac('sha256', key).update(`${timestamp}.${raw}`).digest('hex');
}

export async function audit(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: string,
  subject: string,
) {
  await tx.query('insert into tenant_audit (workspace_id,id,actor,action,subject) values ($1,$2,$3,$4,$5)', [
    workspace,
    crypto.randomUUID(),
    actor,
    action,
    subject,
  ]);
}

export async function receiveMerchant(workspace: string, timestamp: string, signature: string, raw: string) {
  uuid.parse(workspace);
  if (
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
    !/^[a-f0-9]{64}$/.test(signature)
  ) {
    throw new ClientError(401, 'unverified');
  }
  if (
    !timingSafeEqual(
      Buffer.from(signature, 'hex'),
      Buffer.from(await signMerchant(workspace, timestamp, raw), 'hex'),
    )
  ) {
    throw new ClientError(401, 'unverified');
  }
  const event = payment.parse(JSON.parse(raw));
  return scoped('', workspace, async (tx) => {
    // shortcut: serialize merchant events within a workspace, switch to a provider-order claim table when event volume requires finer locks.
    await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 6943182))', [workspace]);
    const inserted = await tx.query(
      `insert into merchant_events (workspace_id,event_id,payload) values ($1,$2,$3)
      on conflict do nothing returning event_id`,
      [workspace, event.id, raw],
    );
    if (!inserted.rows.length) return { status: 'duplicate' };
    // Replies lock the opportunity before its order when attaching a checkout.
    await tx.query(
      `select p.id from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
      join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
      where o.ref=$1 for update of p`,
      [event.ref],
    );
    const order = (
      await tx.query<Order>(
        `select o.status,o.provider_ref,o.refunded,o.sent_at,o.settled_at,q.amount,q.currency,q.created_at,q.expires_at,q.opportunity_id
      from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
      where o.ref=$1 for update of o`,
        [event.ref],
      )
    ).rows[0];
    if (!order) {
      await setDisposition(tx, event.id, 'needs_review');
      return { status: 'needs_review' };
    }
    const pending = await tx.query<{ payload: Payment }>(
      `select payload from merchant_events where disposition='pending' and payload->>'ref'=$1
      order by case payload->>'event' when 'payment' then 0 when 'refund' then 1 when 'fulfilment' then 2 else 3 end,
      received_at,event_id`,
      [event.ref],
    );
    let status = 'pending';
    for (const { payload } of pending.rows) {
      const result = await applyEvent(tx, workspace, order, payload);
      if (result !== 'pending') await setDisposition(tx, payload.id, result);
      if (payload.id === event.id) status = result;
    }
    return { status };
  });
}

type Order = {
  opportunity_id: string;
  status: string;
  provider_ref: string | null;
  refunded: number;
  amount: number;
  currency: string;
  created_at: Date;
  expires_at: Date;
  sent_at: Date | null;
  settled_at: Date | null;
};

async function setDisposition(tx: Transaction, id: string, status: string) {
  await tx.query('update merchant_events set disposition=$1 where event_id=$2', [status, id]);
}

async function applyEvent(tx: Transaction, workspace: string, order: Order, event: Payment) {
  if (event.event === 'checkout') return 'ignored';
  if (order.currency !== event.currency || (order.provider_ref && order.provider_ref !== event.orderId))
    return 'needs_review';
  if (event.event !== 'refund' && order.amount !== event.amount) return 'needs_review';
  const occurred = new Date(event.occurredAt);
  if (occurred.getTime() < order.created_at.getTime() || occurred.getTime() > Date.now() + 300_000)
    return 'needs_review';
  if (event.event === 'payment') {
    if (order.status !== 'awaiting') return 'ignored';
    if (!order.sent_at || occurred < order.sent_at || occurred > order.expires_at) return 'needs_review';
    const conflict = await tx.query('select 1 from orders where provider_ref=$1 and ref<>$2', [
      event.orderId,
      event.ref,
    ]);
    if (conflict.rows.length) return 'needs_review';
    await tx.query("update orders set status='paid',settled_at=$1,provider_ref=$2 where ref=$3", [
      occurred,
      event.orderId,
      event.ref,
    ]);
    await tx.query(
      "update opportunities set stage='Paid' where id=$1 and stage not in ('Active','Fulfilled')",
      [order.opportunity_id],
    );
    await tx.query(
      `update opportunity_losses set recovered_order_ref=$1 where workspace_id=$2 and id=(
      select id from opportunity_losses where workspace_id=$2 and opportunity_id=$3 and lost_at<=$4
      order by lost_at desc,id desc limit 1) and recovered_order_ref is null`,
      [event.ref, workspace, order.opportunity_id, occurred],
    );
    await tx.query(
      "update tasks set status='cancelled',reason='Payment confirmed' where opportunity_id=$1 and status='scheduled'",
      [order.opportunity_id],
    );
    order.status = 'paid';
    order.provider_ref = event.orderId;
    order.settled_at = occurred;
  } else if (order.status === 'awaiting') {
    return 'pending';
  } else if (order.settled_at && occurred < order.settled_at) {
    return 'needs_review';
  } else if (event.event === 'refund') {
    const refund = await tx.query<{ amount: number }>(
      'select amount from refunds where ref=$1 and refund_id=$2',
      [event.ref, event.refundId],
    );
    if (refund.rows.length) return refund.rows[0].amount === event.amount ? 'ignored' : 'needs_review';
    if (order.refunded + event.amount > order.amount) return 'needs_review';
    await tx.query('insert into refunds values ($1,$2,$3,$4)', [
      workspace,
      event.ref,
      event.refundId,
      event.amount,
    ]);
    await tx.query('update orders set refunded=refunded+$1 where ref=$2', [event.amount, event.ref]);
    order.refunded += event.amount;
  } else {
    if (order.status === 'fulfilled') return 'ignored';
    await tx.query("update orders set status='fulfilled',fulfilled_at=$1 where ref=$2", [
      occurred,
      event.ref,
    ]);
    await tx.query(
      'update opportunities set stage=(select completion_stage from workspaces where id=$2) where id=$1',
      [order.opportunity_id, workspace],
    );
    order.status = 'fulfilled';
  }
  await audit(tx, workspace, 'sandbox-merchant', event.event, event.ref);
  return 'applied';
}
