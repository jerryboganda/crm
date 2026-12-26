import { z } from 'zod';
import { audit, inScope, isColleague, type Membership, opensFor, requireConversation } from './access.ts';
import { addNote } from './conversation-actions.ts';
import type { Transaction } from './db.ts';
import { openDeals } from './deal-facts.ts';
import { ClientError, uuid } from './http.ts';
import { allowOpen, requireOpportunity } from './offers.ts';
import { addTask, dueOf, when } from './tasks.ts';

/** What the customer came for, as whoever answers understands it. */
export const intents = ['buy', 'access', 'question', 'other'] as const;
export type Intent = (typeof intents)[number];
/** Why a deal is not a sale of its own. Conversion leaves these out and says how many there were. */
export const exclusions = ['duplicate', 'support'] as const;
export type Exclusion = (typeof exclusions)[number];

export const intent = z.enum(intents);
export const dealActions = [
  z.object({
    action: z.literal('opportunity'),
    conversation: uuid,
    name: z.string().trim().min(1).max(140),
    intent: intent.optional(),
    /** The first thing to do about it, for whoever opened it. */
    followup: z.object({ due: when, note: z.string().trim().min(1).max(4000) }).optional(),
  }),
  z.object({
    action: z.literal('deal-owner'),
    opportunity: uuid,
    to: z.string().min(1).max(100),
    reason: z.string().trim().min(1).max(400),
  }),
  z.object({ action: z.literal('intent'), opportunity: uuid, intent: intent.nullable() }),
  z.object({
    action: z.literal('exclude'),
    opportunity: uuid,
    as: z.enum(exclusions),
    reason: z.string().trim().min(1).max(140),
  }),
  z.object({ action: z.literal('include'), opportunity: uuid }),
] as const;
type DealAction = z.infer<(typeof dealActions)[number]>;

/** Opens a deal for whoever holds the chat, with the visit that brought the customer this time. */
async function openDeal(
  tx: Transaction,
  { id: workspace, time_zone: zone }: Membership,
  actor: string,
  { conversation, name, intent, followup }: Extract<DealAction, { action: 'opportunity' }>,
) {
  const { assignee } = await requireConversation(tx, conversation);
  const id = crypto.randomUUID();
  await tx.query(
    `insert into opportunities (workspace_id,id,conversation_id,name,intent,sales_owner,source_touch_id)
     values ($1,$2,$3,$4,$5,$6,(select v.id from touches v where (v.workspace_id,v.conversation_id)=($1,$3)
       order by v.occurred_at desc,v.id limit 1))`,
    [workspace, id, conversation, name, intent ?? null, assignee],
  );
  await audit(tx, workspace, actor, 'opportunity', id);
  if (followup) {
    const due = dueOf(followup.due, zone);
    const task = await addTask(tx, workspace, { opportunity_id: id, due, note: followup.note, owner: actor });
    await audit(tx, workspace, actor, 'followup', task);
  }
  return { id };
}

/** Gives an open deal, and the credit for it, to somebody else. The chat stays with whoever holds it. */
async function giveDeal(
  tx: Transaction,
  { id: workspace, role }: Membership,
  actor: string,
  { opportunity: id, to, reason }: Extract<DealAction, { action: 'deal-owner' }>,
) {
  if (role !== 'owner' && role !== 'manager') throw new ClientError(403, 'denied');
  // The chat gets a note, and everyone who works in a chat locks it before its deals.
  const { rows: held } = await tx.query<{ conversation_id: string }>(
    'select conversation_id from opportunities where id=$1',
    [id],
  );
  if (!held[0]) throw new ClientError(404, 'missing');
  await requireConversation(tx, held[0].conversation_id);
  const deal = await requireOpportunity(tx, id);
  allowOpen(deal.stage);
  const { rows } = await tx.query<{ opens: boolean }>(
    `select ${opensFor('m', 'c')} opens from memberships m join conversations c on c.workspace_id=m.workspace_id and c.id=$3
     where m.workspace_id=$1 and m.user_id=$2 and m.role<>'finance' and m.revoked_at is null and ${isColleague('m')}
     for share of m`,
    [workspace, to, deal.conversation_id],
  );
  if (!rows[0]) throw new ClientError(404, 'missing');
  if (!rows[0].opens) throw new ClientError(409, 'cannotOpen');
  const had = deal.sales_owner ?? deal.assignee;
  if (had === to && deal.sales_owner) return { id };
  // The reason stands in the chat, where the next person looks, and goes when the customer is erased.
  const note = await addNote(tx, workspace, deal.conversation_id, actor, reason, to !== actor ? [to] : []);
  await tx.query('update opportunities set sales_owner=$2 where id=$1', [id, to]);
  await audit(tx, workspace, actor, 'opportunity.owner', id, {
    before: { owner: had },
    after: { owner: to },
    note,
  });
  return { id };
}

export async function actDeal(tx: Transaction, member: Membership, actor: string, action: DealAction) {
  if (action.action === 'opportunity') return openDeal(tx, member, actor, action);
  if (action.action === 'deal-owner') return giveDeal(tx, member, actor, action);
  const workspace = member.id;
  const id = action.opportunity;
  const deal = await requireOpportunity(tx, id);
  if (action.action === 'intent') {
    await tx.query('update opportunities set intent=$2 where id=$1', [id, action.intent]);
    await audit(tx, workspace, actor, 'opportunity.intent', id, {
      before: { intent: deal.intent },
      after: { intent: action.intent },
    });
    return { id };
  }
  const [as, reason] = action.action === 'exclude' ? [action.as, action.reason] : [null, null];
  if (!as && !deal.excluded_as) throw new ClientError(409, 'notExcluded');
  const { rows } = await tx.query(
    `update opportunities set excluded_as=$2,excluded_reason=$3,excluded_by=case when $2::text is not null then $4 end,
       excluded_at=case when $2::text is not null then now() end
     where id=$1 and (excluded_as,excluded_reason) is distinct from ($2::text,$3::text) returning id`,
    [id, as, reason, actor],
  );
  if (!rows.length) return { id };
  // The reason is a person's words about a customer, so the log keeps only what was decided.
  await audit(tx, workspace, actor, as ? 'opportunity.excluded' : 'opportunity.included', id, {
    before: { counted: deal.excluded_as ?? 'yes' },
    after: { counted: as ?? 'yes' },
  });
  return { id };
}

export type Twin = { id: string; name: string; conversation: string };
const open = `in ${openDeals}`;
const plain = (name: string) => `regexp_replace(lower(btrim(${name})),'\\s+',' ','g')`;
/**
 * An older open deal of the same customer for the same item, by its product or by its name. `p` is the deal and `c` its
 * chat. A chat this person cannot open is not mentioned.
 */
export const twin = `case when p.stage ${open} and p.excluded_as is null then (
  select json_build_object('id',t.id,'name',t.name,'conversation',t.conversation_id) from opportunities t
    join conversations tc on (tc.workspace_id,tc.id)=(t.workspace_id,t.conversation_id)
  where (tc.workspace_id,tc.contact_id)=(c.workspace_id,c.contact_id) and ${inScope('tc')}
    and (t.created_at,t.id)<(p.created_at,p.id) and t.stage ${open} and t.excluded_as is null
    and (${plain('t.name')}=${plain('p.name')} or exists (select 1 from quotes pq
      join quote_lines pl on (pl.workspace_id,pl.quote_id)=(pq.workspace_id,pq.id)
      join quote_lines tl on (tl.workspace_id,tl.product_id)=(pl.workspace_id,pl.product_id)
      join quotes tq on (tq.workspace_id,tq.id)=(tl.workspace_id,tl.quote_id)
      where (pq.workspace_id,pq.opportunity_id)=(p.workspace_id,p.id)
        and (tq.workspace_id,tq.opportunity_id)=(t.workspace_id,t.id)))
  order by t.created_at,t.id limit 1) end`;
