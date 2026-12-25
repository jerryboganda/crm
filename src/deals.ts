import { z } from 'zod';
import { audit, inScope } from './access.ts';
import type { Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { requireOpportunity } from './offers.ts';

/** What the customer came for, as whoever answers understands it. */
export const intents = ['buy', 'access', 'question', 'other'] as const;
export type Intent = (typeof intents)[number];
/** Why a deal is not a sale of its own. Conversion leaves these out and says how many there were. */
export const exclusions = ['duplicate', 'support'] as const;
export type Exclusion = (typeof exclusions)[number];

export const intent = z.enum(intents);
export const dealActions = [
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

export async function actDeal(tx: Transaction, workspace: string, actor: string, action: DealAction) {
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
const open = "in ('New','Interested','Offer sent','Awaiting payment')";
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
