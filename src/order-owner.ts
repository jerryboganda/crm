import { z } from 'zod';
import {
  audit,
  inScope,
  isColleague,
  membership,
  opensFor,
  requireConversation,
  worksInbox,
} from './access.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { lockOrder } from './orders.ts';
import { notify } from './routing.ts';
import { seen } from './views.ts';

const why = z.string().trim().min(1).max(500);
export const ownerActions = [
  z
    .object({
      action: z.literal('ask-owner'),
      ref: z.string().min(1).max(100),
      to: z.string().min(1).max(100),
      reason: why,
    })
    .strict(),
  z
    .object({
      action: z.literal('decide-owner'),
      request: uuid,
      approve: z.boolean(),
      reason: why.optional(),
    })
    .strict()
    .refine(({ approve, reason }) => approve || reason),
] as const;
type OwnerAction = z.infer<(typeof ownerActions)[number]>;

const nameOf = (side: string) =>
  `(select s.name from memberships s where (s.workspace_id,s.user_id)=(k.workspace_id,k.${side}))`;

/** The requests for one order, newest first, as its card shows them. */
export type OwnerTrace = {
  id: string;
  state: 'waiting' | 'approved' | 'refused';
  from: string | null;
  to: string;
  reason: string;
  by: string;
  at: string;
  /** Null when the customer was removed before anyone decided. */
  decided_by: string | null;
  decided_at: string | null;
  decision_reason: string | null;
};
export const ownerTrace = (
  order: string,
) => `(select coalesce(json_agg(json_build_object('id',k.id,'state',k.state,
    'from',${nameOf('from_user')},'to',${nameOf('to_user')},'reason',k.reason,'by',${nameOf('requested_by')},'at',k.requested_at,
    'decided_by',${nameOf('decided_by')},'decided_at',k.decided_at,'decision_reason',k.decision_reason)
    order by k.requested_at desc,k.id),'[]'::json)
  from owner_changes k where (k.workspace_id,k.ref)=(${order}.workspace_id,${order}.ref))`;

/** Owners, and the managers who may open the chat. */
const decides = (member: string) =>
  `${member}.workspace_id=k.workspace_id and ${member}.revoked_at is null
   and (${member}.role='owner' or (${member}.role='manager' and ${opensFor(member, 'c')}))`;
const rank = (person: string) => `((${person}=k.requested_by)::int*2+(${person}=k.to_user)::int)`;
/**
 * Whether this person decides about the request `k` in the chat `c`: a manager who neither asked for it nor gets the
 * sale. Where there is none, one who gets it, and only a business with one person in charge leaves it to the one who asked.
 */
const mayDecide = (
  person: string,
) => `(exists (select 1 from memberships one where one.user_id=${person} and ${decides('one')})
  and not exists (select 1 from memberships other where ${decides('other')} and ${rank('other.user_id')}<${rank(person)}))`;

const requests = `owner_changes k join orders o on (o.workspace_id,o.ref)=(k.workspace_id,k.ref)
  join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
  join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
  join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)`;

export type OwnerRequest = {
  id: string;
  ref: string;
  name: string;
  amount: number;
  currency: string;
  conversation: string;
  opportunity: string;
  customer: string;
  from: string | null;
  to: string;
  reason: string;
  asked_by: string;
  asked_at: string;
  /** Whether the reader may decide it. Somebody who asked waits for another manager. */
  may: boolean;
  open: true;
};

/** The requests that wait in chats this person supervises, oldest first. */
export const readOwnerRequests = (actor: string, workspace: string) =>
  scoped(
    actor,
    workspace,
    async (tx) => {
      const { role } = await membership(tx, workspace, actor);
      if (role !== 'owner' && role !== 'manager') throw new ClientError(403, 'denied');
      const { rows } = await tx.query<OwnerRequest>(
        `select k.id,k.ref,q.name,q.amount,q.currency,c.id conversation,p.id opportunity,n.name customer,
           ${nameOf('from_user')} "from",${nameOf('to_user')} "to",k.reason,${nameOf('requested_by')} asked_by,
           k.requested_at asked_at,${mayDecide('$1')} may,true "open"
         from ${requests} join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id)
         where k.state='waiting' and ${inScope('c')} order by k.requested_at,k.id limit 100`,
        [actor],
      );
      // The page of sales asks this each time, and an empty answer names nobody.
      if (rows.length) await seen(tx, workspace, actor, 'list', 'owners');
      return rows;
    },
    'sales.owners',
  );

async function askOwner(
  tx: Transaction,
  workspace: string,
  actor: string,
  { ref, to, reason }: Extract<OwnerAction, { action: 'ask-owner' }>,
) {
  const { rows: chats } = await tx.query<{ id: string }>(
    `select p.conversation_id id from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
       join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id) where o.ref=$1`,
    [ref],
  );
  if (!chats[0]) throw new ClientError(404, 'missing', { subject: ref });
  await requireConversation(tx, chats[0].id);
  const order = await lockOrder(tx, ref);
  if (!order?.settled_at) throw new ClientError(409, 'ownerNotPaid');
  const { rows: people } = await tx.query(
    `select 1 from memberships m where m.workspace_id=$1 and m.user_id=$2 and m.revoked_at is null
       and m.role<>'finance' and ${isColleague('m')} for share of m`,
    [workspace, to],
  );
  if (!people.length) throw new ClientError(404, 'missing');
  const { rows: held } = await tx.query<{ owner: string | null; erased: boolean; waiting: boolean }>(
    `select o.owner_id "owner",c.erased_at is not null erased,
       exists (select 1 from owner_changes k where k.ref=o.ref and k.state='waiting') waiting
     from orders o join conversations c on c.id=$2 where o.ref=$1`,
    [ref, order.conversation_id],
  );
  const { owner, erased, waiting } = held[0];
  // Nothing about a removed customer may be written down again, and a reason would be.
  if (erased) throw new ClientError(409, 'closed');
  if (owner === to) throw new ClientError(409, 'ownerSame');
  if (waiting) throw new ClientError(409, 'ownerAsked');
  const { rows } = await tx.query<{ id: string; approvers: string[] }>(
    `with k as (insert into owner_changes (workspace_id,ref,from_user,to_user,reason,requested_by)
       values ($1,$2,$3,$4,$5,$6) returning *)
     select k.id,array(select m.user_id from memberships m where m.workspace_id=k.workspace_id and ${mayDecide('m.user_id')}) approvers
     from k join conversations c on c.id=$7`,
    [workspace, ref, owner, to, reason, actor, order.conversation_id],
  );
  const { id, approvers } = rows[0];
  await notify(
    tx,
    workspace,
    approvers.filter((person) => person !== actor),
    'owner-asked',
    order.conversation_id,
  );
  // The reason is a person's words about a customer. It stands with the order and goes with the customer.
  await audit(tx, workspace, actor, 'order.owner_asked', ref, { before: { owner }, after: { owner: to } });
  return { id };
}

async function decideOwner(
  tx: Transaction,
  workspace: string,
  actor: string,
  { request, approve, reason }: Extract<OwnerAction, { action: 'decide-owner' }>,
) {
  const { rows: found } = await tx.query<{ ref: string; conversation: string }>(
    `select k.ref,c.id conversation from ${requests} where k.id=$1`,
    [request],
  );
  if (!found[0]) throw new ClientError(404, 'missing', { subject: request });
  const { ref, conversation } = found[0];
  await requireConversation(tx, conversation);
  const order = await lockOrder(tx, ref);
  const { rows } = await tx.query<{
    state: string;
    from_user: string | null;
    to_user: string;
    requested_by: string;
    works: boolean;
    may: boolean;
  }>(
    `select k.state,k.from_user,k.to_user,k.requested_by,${mayDecide('$2')} may,
       exists (select 1 from memberships w where w.workspace_id=k.workspace_id and w.user_id=k.to_user
         and w.revoked_at is null and w.role<>'finance') works
     from ${requests} where k.id=$1 for update of k`,
    [request, actor],
  );
  const asked = rows[0];
  if (asked.state !== 'waiting' || !order) throw new ClientError(409, 'alreadyDecided');
  if (!asked.may) throw new ClientError(403, 'ownerOther');
  if (approve && !asked.works) throw new ClientError(409, 'ownerGone');
  // First the decision, because the database lets a paid order move only beside one.
  await tx.query(
    'update owner_changes set state=$2,decided_by=$3,decided_at=now(),decision_reason=$4 where id=$1',
    [request, approve ? 'approved' : 'refused', actor, reason ?? null],
  );
  const { from_user: from, to_user: to, requested_by: by } = asked;
  if (approve) {
    await tx.query('update orders set owner_id=$2 where ref=$1', [ref, to]);
    // Conversion is counted by who has the deal, so its first sale takes the deal along.
    if (order.kind === 'initial')
      await tx.query(
        'update opportunities set sales_owner=$2 where id=$1 and sales_owner is not distinct from $3',
        [order.opportunity_id, to, from],
      );
  }
  await tx.query(
    `update notifications set read_at=now() where conversation_id=$1 and kind='owner-asked' and read_at is null
       and not exists (select 1 from ${requests} where c.id=$1 and k.state='waiting')`,
    [conversation],
  );
  const { rows: told } = await tx.query<{ user_id: string }>(
    `select m.user_id from memberships m join conversations c on c.workspace_id=m.workspace_id and c.id=$1
     where m.revoked_at is null and m.user_id=any($2::text[]) and m.user_id<>$3 and ${opensFor('m', 'c')}`,
    [conversation, approve ? [by, from, to] : [by], actor],
  );
  await notify(
    tx,
    workspace,
    told.map(({ user_id }) => user_id),
    'owner-decided',
    conversation,
  );
  await audit(tx, workspace, actor, approve ? 'order.owner_changed' : 'order.owner_refused', ref, {
    before: { owner: from },
    after: {
      owner: approve ? to : from,
      askedBy: by,
      // Only a business with one person in charge gets here with their own request, and the log says so.
      ...(by === actor && { ownDecision: true }),
    },
  });
  return { id: request };
}

export async function actOwner(tx: Transaction, workspace: string, actor: string, action: OwnerAction) {
  const member = await membership(tx, workspace, actor);
  if (!worksInbox(member.role)) throw new ClientError(403, 'denied');
  if (action.action === 'ask-owner') return askOwner(tx, workspace, actor, action);
  if (member.role !== 'owner' && member.role !== 'manager') throw new ClientError(403, 'denied');
  return decideOwner(tx, workspace, actor, action);
}
