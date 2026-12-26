import { audit, opensFor } from './access.ts';
import type { Transaction } from './db.ts';
import { ClientError } from './http.ts';
import type { Order } from './orders.ts';
import { notify } from './routing.ts';

/** Members `m` who may verify payments of the chat `c`. A team's supervisor cannot reach the orders of another team. */
const checks = `m.revoked_at is null and (m.role='owner' or ('verify_payments'=any(m.permissions)
  and (m.role<>'manager' or ${opensFor('m', 'c')})))`;
export const verifiers = async (tx: Transaction, conversation: string) =>
  (
    await tx.query<{ user_id: string }>(
      `select m.user_id from memberships m join conversations c on c.workspace_id=m.workspace_id and c.id=$1
       where ${checks}`,
      [conversation],
    )
  ).rows.map(({ user_id }) => user_id);

/** A file as the screens show it. */
export const fileOf = (
  attachment: string,
) => `(select json_build_object('id',f.id,'name',f.name,'media_type',f.media_type)
  from attachments f where (f.workspace_id,f.id)=${attachment} and f.ready_at is not null)`;
export type ProofFile = { id: string; name: string; media_type: string };

/** Whether an order waits for somebody to look for its payment. */
export const claimed = (ref: string) =>
  `exists (select 1 from payment_claims k where k.ref=${ref} and k.state='open')`;

/** Open claims `k`, with the chat `c` of their order. Once the payment is written down, that is the line to look at. */
export const openClaims = `payment_claims k join orders o on (o.workspace_id,o.ref)=(k.workspace_id,k.ref)
  join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
  join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
  join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id) and k.state='open'
    and not exists (select 1 from manual_payments y where y.ref=k.ref and y.state='waiting')`;

type Said = {
  /** The member who passes it on, or null when the customer told the agent. */
  by: string | null;
  attachment?: string;
  /** The customer's own message, which is what the agent has instead of a member. */
  message?: string;
};
/**
 * Writes down that a customer says they paid, once for each order, and calls the people who can look for the payment.
 * Reminders stop at once and nothing else changes. The caller holds the order.
 */
export async function openClaim(
  tx: Transaction,
  workspace: string,
  order: Order,
  { by, attachment, message }: Said,
) {
  const { rows: known } = await tx.query<{ id: string }>(
    `update payment_claims set attachment_id=coalesce($2,attachment_id) where ref=$1 and state='open' returning id`,
    [order.ref, attachment ?? null],
  );
  if (known[0]) return known[0].id;
  const recorded = await tx.query("select 1 from manual_payments where ref=$1 and state='waiting'", [
    order.ref,
  ]);
  if (recorded.rows.length) throw new ClientError(409, 'paymentRecorded');
  const { rows } = await tx.query<{ id: string }>(
    'insert into payment_claims (workspace_id,ref,claimed_by,attachment_id,message_id) values ($1,$2,$3,$4,$5) returning id',
    [workspace, order.ref, by, attachment ?? null, message ?? null],
  );
  await tx.query(
    "update outreach set reason='paymentInReview' where opportunity_id=$1 and state='scheduled' and workflow<>'broadcast'",
    [order.opportunity_id],
  );
  const people = (await verifiers(tx, order.conversation_id)).filter((id) => id !== by);
  await notify(tx, workspace, people, 'claim', order.conversation_id);
  await audit(tx, workspace, by ?? 'system', 'payment.claimed', order.ref, {
    after: { amount: order.amount, currency: order.currency, screenshot: !!attachment },
  });
  return rows[0].id;
}

/**
 * Ends what a customer said about paying, whatever ended it. Whoever was asked to check has nothing left to do, unless
 * another order of the same chat still waits.
 */
export async function closeClaim(
  tx: Transaction,
  order: { ref: string; conversation_id: string },
  as: { state: 'verified'; reference: string } | { state: 'not_found'; reason: string },
  by: string,
) {
  await tx.query(
    `update payment_claims set state=$2,reference=$3,reason=$4,closed_at=now(),
       closed_by=(select user_id from memberships where user_id=$5) where ref=$1 and state='open'`,
    [
      order.ref,
      as.state,
      'reference' in as ? as.reference.slice(0, 200) : null,
      'reason' in as ? as.reason : null,
      by,
    ],
  );
  await tx.query(
    `update notifications set read_at=now() where conversation_id=$1 and kind='claim' and read_at is null
       and not exists (select 1 from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
         join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
         where p.conversation_id=$1 and ${claimed('o.ref')})`,
    [order.conversation_id],
  );
}
