import { opensFor } from './access.ts';
import type { Transaction } from './db.ts';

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
