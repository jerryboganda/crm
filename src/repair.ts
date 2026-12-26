import { z } from 'zod';
import { inMoneyScope, inScope, readsInbox } from './access.ts';
import { fileOf, openClaims, type ProofFile } from './claims.ts';
import type { MerchantEvent } from './connector.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { closeIssue, type Issue, issueInScope, requireIssue, requireReviewer } from './issues.ts';
import { applyWaiting } from './merchant.ts';
import { addSale, lockOrder, settleOrder } from './orders.ts';
import { seen } from './views.ts';

export const repairAction = z
  .object({
    action: z.literal('resolve'),
    issue: uuid,
    /** `count` books the payment as a sale, `same` ties it to money already on record, `close` ends it with a reason. */
    as: z.enum(['count', 'same', 'close']),
    opportunity: uuid.optional(),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .refine(({ as, reason }) => as !== 'close' || reason);

export type RepairItem = Issue & {
  event: {
    kind: string;
    order: string | null;
    amount: number | null;
    currency: string | null;
    at: string;
  } | null;
  deal: {
    opportunity: string;
    conversation: string;
    name: string;
    customer: string | null;
    open: boolean;
  } | null;
  owner: string | null;
  can: ('count' | 'same' | 'close')[];
};
export type WaitingPayment = {
  id: string;
  ref: string;
  method: string;
  reference: string;
  paid_at: string;
  note: string | null;
  recorded_by: string;
  recorder: string;
  recorded_at: string;
  name: string;
  amount: number;
  currency: string;
  settled: boolean;
  conversation: string;
  opportunity: string;
  /** The method of another payment that carries the same reference. */
  elsewhere: string | null;
  /** What the customer sent to show it. */
  file: ProofFile | null;
  /** Whether this person may open the chat. Finance and an agent who only confirms the money may not. */
  open: boolean;
};

/** The customer says they paid, and nobody has found the payment yet. */
export type PaymentClaim = {
  id: string;
  ref: string;
  claimed_at: string;
  /** Null when the customer told the agent. */
  claimed_by: string | null;
  /** Whether the reader passed it on, and so cannot be the one who confirms it. */
  mine: boolean;
  file: ProofFile | null;
  name: string;
  amount: number;
  currency: string;
  settled: boolean;
  conversation: string;
  customer: string | null;
  open: boolean;
};

const countable = (issue: Issue, type?: string) =>
  type === 'payment' && (issue.kind === 'payment' || issue.kind === 'duplicate');

/** Everything about money that needs a decision, oldest first, because the oldest has waited longest. */
export const readRepairs = (actor: string, workspace: string) =>
  scoped(
    actor,
    workspace,
    async (tx) => {
      const { role } = await requireReviewer(tx, workspace, actor);
      const opens = `($1::boolean and ${inScope('c')})`;
      const { rows: issues } = await tx.query<Omit<RepairItem, 'can'>>(
        `select i.id,i.kind,i.subject,i.code,i.ref,i.event_id,i.owner_id,i.opened_at,m.name "owner",
           case when e.event_id is not null then json_build_object('kind',e.payload->>'event','order',e.payload->>'orderId',
             'amount',(e.payload->>'amount')::int,'currency',e.payload->>'currency','at',e.payload->>'occurredAt') end "event",
           (select json_build_object('opportunity',p.id,'conversation',p.conversation_id,'name',q.name,
              'customer',case when ${opens} then n.name end,'open',${opens}) from orders o
              join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
              join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
              join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
              join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id) where o.ref=i.ref) deal
         from sales_issues i left join merchant_events e on (e.workspace_id,e.event_id)=(i.workspace_id,i.event_id)
           left join memberships m on (m.workspace_id,m.user_id)=(i.workspace_id,i.owner_id)
         where i.resolved_at is null and ${issueInScope} order by i.opened_at,i.id limit 100`,
        [readsInbox(role)],
      );
      const { rows: payments } = await tx.query<WaitingPayment>(
        `select y.id,y.ref,y.method,y.reference,y.paid_at,y.note,y.recorded_by,m.name recorder,y.recorded_at,q.name,
           q.amount,q.currency,o.status<>'awaiting' settled,p.conversation_id conversation,p.id opportunity,${opens} open,
           (select e.method from manual_payments e where lower(e.reference)=lower(y.reference) and e.method<>y.method
             and e.state<>'rejected' and e.reference<>'[erased]' order by e.recorded_at limit 1) elsewhere,
           (select ${fileOf('(k.workspace_id,k.attachment_id)')} from payment_claims k where k.ref=y.ref and k.state='open') file
         from manual_payments y join orders o on (o.workspace_id,o.ref)=(y.workspace_id,y.ref)
           join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
           join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
           join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
           join memberships m on (m.workspace_id,m.user_id)=(y.workspace_id,y.recorded_by)
         where y.state='waiting' and ${inMoneyScope('c')} order by y.recorded_at,y.id limit 100`,
        [readsInbox(role)],
      );
      const { rows: claims } = await tx.query<PaymentClaim>(
        `select k.id,k.ref,k.claimed_at,m.name claimed_by,coalesce(k.claimed_by=$2,false) mine,${fileOf('(k.workspace_id,k.attachment_id)')} file,
           q.name,q.amount,q.currency,o.status<>'awaiting' settled,c.id conversation,${opens} open,
           case when ${opens} then n.name end customer
         from ${openClaims} join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id)
           left join memberships m on (m.workspace_id,m.user_id)=(k.workspace_id,k.claimed_by)
         where ${inMoneyScope('c')} order by k.claimed_at,k.id limit 100`,
        [readsInbox(role), actor],
      );
      // The page of sales asks this each time, and an empty answer names nobody.
      if (claims.length || payments.length || issues.some(({ deal }) => deal?.customer))
        await seen(tx, workspace, actor, 'list', 'payments');
      const { rows: sites } = await tx.query<{ synced_at: string | null; sync_failure: string | null }>(
        "select synced_at,sync_failure from integrations where kind='commerce' and status='active' and endpoint is not null",
      );
      return {
        /** Absent when no website is connected, so there is nothing to compare with. */
        site: sites[0] ?? null,
        claims,
        payments,
        issues: issues.map((issue): RepairItem => ({
          ...issue,
          can: [
            ...(countable(issue, issue.event?.kind) ? (['count'] as const) : []),
            ...(issue.code === 'paidManually' ? (['same'] as const) : []),
            'close',
          ],
        })),
      };
    },
    'sales.repairs',
  );
export type Repairs = Awaited<ReturnType<typeof readRepairs>>;

export async function resolveIssue(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: z.infer<typeof repairAction>,
) {
  await requireReviewer(tx, workspace, actor);
  // Shares the lock of incoming events, so a payment cannot be counted here and there at the same moment.
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 6943182))', [workspace]);
  const issue = await requireIssue(tx, action.issue);
  if (action.as === 'close') {
    await closeIssue(tx, workspace, actor, issue, action.reason!);
    return { id: issue.id };
  }
  const { rows } = await tx.query<{ payload: MerchantEvent }>(
    'select payload from merchant_events where event_id=$1 for update',
    [issue.event_id],
  );
  const event = rows[0]?.payload;
  if (event?.event !== 'payment' || !countable(issue, event.event)) throw new ClientError(409, 'closed');
  const order = issue.ref ? await lockOrder(tx, issue.ref) : undefined;
  const done = (disposition: string) =>
    tx.query('update merchant_events set disposition=$2 where event_id=$1', [event.id, disposition]);
  const taken = await tx.query('select 1 from orders where provider_ref=$1', [event.orderId]);
  if (taken.rows.length) throw new ClientError(409, 'alreadyPaid');
  if (action.as === 'same') {
    if (issue.code !== 'paidManually' || !order) throw new ClientError(409, 'closed');
    await tx.query('update orders set provider_ref=$2 where ref=$1', [order.ref, event.orderId]);
    await done('ignored');
    await closeIssue(tx, workspace, actor, issue, 'Same payment');
  } else {
    const opportunity = action.opportunity ?? order?.opportunity_id;
    if (!opportunity) throw new ClientError(400, 'chooseDeal');
    const { rows: deals } = await tx.query<{ settled: boolean }>(
      `select exists (select 1 from quotes q join orders o on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
         where (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id) and o.settled_at is not null) settled
       from opportunities p join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
       where p.id=$1 and ${inMoneyScope('c')} for update of p`,
      [opportunity],
    );
    if (!deals[0]) throw new ClientError(404, 'missing', { subject: opportunity });
    const at = new Date(event.occurredAt);
    const sale = await addSale(tx, workspace, {
      opportunity,
      parent: order?.opportunity_id === opportunity ? order : undefined,
      kind: event.kind ?? (deals[0].settled ? 'top_up' : 'initial'),
      amount: event.amount,
      currency: event.currency,
      at,
      items: event.items,
    });
    await settleOrder(tx, workspace, sale, {
      provider: event.orderId,
      at,
      by: actor,
      accessUntil: event.accessUntil,
    });
    await done('applied');
    await closeIssue(tx, workspace, actor, issue, 'Counted as a sale');
  }
  await applyWaiting(tx, workspace, { orderId: event.orderId });
  return { id: issue.id };
}
