import { auditAll } from './access.ts';
import type { Transaction } from './db.ts';
import { ClientError } from './http.ts';

/** The one rule for whose deal it is: who was given it, or else whoever holds the chat. */
export const ownerOf = (deal: string, chat: string) => `coalesce(${deal}.sales_owner,${chat}.assignee)`;

/** What an order was paid under: the reference that was checked by hand, or the number the website gave. */
export const paidUnder = (order: string) => `coalesce((select m.reference from manual_payments m
  where (m.workspace_id,m.ref)=(${order}.workspace_id,${order}.ref) and m.state='approved'),${order}.provider_ref)`;

/** The visit a deal came with, as the person reading it should know it. */
export type DealSource = {
  source: string;
  campaign: string | null;
  evidence: 'platform' | 'link' | 'told';
};
export const sourceOf = (deal: string) => `(select json_build_object('source',v.source,
    'campaign',coalesce(v.campaign,v.campaign_ref),'evidence',v.evidence)
  from touches v where (v.workspace_id,v.id)=(${deal}.workspace_id,${deal}.source_touch_id))`;
/** The same as one of the names that reports group visits by. */
export const journeyOf = (
  deal: string,
) => `coalesce((select touch_kind(v.source,v.medium,v.evidence) from touches v
  where (v.workspace_id,v.id)=(${deal}.workspace_id,${deal}.source_touch_id)),'unknown')`;

/** Is a deal about this product? An offer says so, or whoever lost the deal before there was one. */
export const isAbout = (deal: string, product: string) => `(exists (select 1 from quotes wq
    join quote_lines wl on (wl.workspace_id,wl.quote_id)=(wq.workspace_id,wq.id)
    where (wq.workspace_id,wq.opportunity_id)=(${deal}.workspace_id,${deal}.id) and wl.product_id=${product})
  or exists (select 1 from opportunity_losses wo
    where (wo.workspace_id,wo.opportunity_id)=(${deal}.workspace_id,${deal}.id) and wo.product_id=${product}))`;

export const openDeals = "('New','Interested','Offer sent','Awaiting payment')";

/** Puts right where the open deals of a chat came from, or only the one that is named. */
export async function correctSource(
  tx: Transaction,
  workspace: string,
  actor: string,
  { conversation, opportunity, touch }: { conversation: string; opportunity?: string; touch: string },
) {
  const { rows: deals } = await tx.query<{ id: string; had: string | null }>(
    `select id,source_touch_id had from opportunities where conversation_id=$1
       and case when $2::uuid is null then stage in ${openDeals} else id=$2 end order by id for update`,
    [conversation, opportunity ?? null],
  );
  if (opportunity && !deals.length) throw new ClientError(404, 'missing');
  const wrong = deals.filter(({ had }) => had !== touch);
  await tx.query('update opportunities set source_touch_id=$2 where id=any($1::uuid[])', [
    wrong.map(({ id }) => id),
    touch,
  ]);
  await auditAll(
    tx,
    workspace,
    actor,
    'opportunity.source',
    wrong.map(({ id, had }) => ({
      subject: id,
      detail: { before: { visit: had }, after: { visit: touch } },
    })),
  );
}

/** Deals without an offer belong to the chat again once the person who opened them is gone. */
export async function releaseDeals(tx: Transaction, workspace: string, actor: string, member: string) {
  const { rows } = await tx.query<{ id: string }>(
    `update opportunities p set sales_owner=null where p.sales_owner=$1 and p.stage in ('New','Interested')
       and not exists (select 1 from quotes q where (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id)) returning p.id`,
    [member],
  );
  await auditAll(
    tx,
    workspace,
    actor,
    'opportunity.owner',
    rows.map(({ id }) => ({ subject: id, detail: { before: { owner: member }, after: { owner: null } } })),
  );
}
