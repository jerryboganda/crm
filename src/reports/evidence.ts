import { z } from 'zod';
import { audit, auditOnce, inScope, leadsAll } from '../access.ts';
import { checkoutRef } from '../connector.ts';
import { conversionsOf } from '../conversions.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { lockOrder } from '../orders.ts';
import { seen } from '../views.ts';
import { seesCampaign, type Proof } from './campaigns.ts';
import { campaignOf, facts, isPaid, kindOf, visitsBefore } from './facts.ts';
import { factValues, requireReader, type Journey } from './filters.ts';
import { campaignFor, familyOf } from './spend.ts';

const words = (longest: number) => z.string().trim().min(1).max(longest);
const said = {
  ref: checkoutRef,
  reason: words(400),
  /** The newest decision the person was looking at, so nobody decides over one they have not seen. */
  seen: uuid.nullable(),
};
export const matchAction = z.union([
  z
    .object({
      ...said,
      choice: z.literal('campaign'),
      campaign: uuid.optional(),
      /** A campaign that nobody has imported or linked yet. */
      named: z
        .object({ platform: words(60), name: words(200) })
        .strict()
        .optional(),
    })
    .strict()
    .refine(({ campaign, named }) => !campaign !== !named),
  z.object({ ...said, choice: z.enum(['organic', 'unknown', 'automatic']) }).strict(),
]);

export type EvidenceVisit = {
  id: string;
  at: string;
  journey: Journey;
  paid: boolean;
  evidence: 'platform' | 'link' | 'told';
  source: string;
  medium: string | null;
  campaign: string | null;
  /** The campaign of this business that the visit belongs to. */
  joined: string | null;
  joined_by: 'id' | 'name' | 'person' | null;
  campaign_ref: string | null;
  ad_id: string | null;
  adset_id: string | null;
  ad_campaign_id: string | null;
  utm_term: string | null;
  utm_content: string | null;
  headline: string | null;
  source_url: string | null;
  landing: string | null;
  click_kind: string | null;
  click_id: string | null;
  recorded_by: string | null;
  /** The chat it was noted in. Null when it lies with a team this reader does not lead. */
  conversation: string | null;
};
export type SourceDecision = {
  id: string;
  choice: 'campaign' | 'organic' | 'unknown' | 'automatic';
  campaign: string | null;
  family: string | null;
  reason: string;
  by: string;
  at: string;
};
type Sale = {
  verdict: Proof;
  by_hand: boolean;
  journey: Journey | null;
  campaign_name: string | null;
  proof: 'id' | 'name' | 'person' | null;
  first_touch: string | null;
  last_touch: string | null;
  credited_touch: string | null;
  reference: string | null;
  label: string;
  amount: number;
  refunded: number;
  currency: string;
  origin: string;
  paid_by_hand: boolean;
  at: string;
  attribution_days: number;
  quoted_at: string;
  sent_at: string | null;
  opened_at: string | null;
  status: string;
  deal_id: string;
  deal_name: string;
  deal_at: string;
  qualified_at: string | null;
  conversation_id: string;
  channel: string;
  account: string | null;
  started_at: string;
  contact_id: string;
  customer: string;
  approver: string | null;
};

/** The sale as every report reads it, and never a second opinion of its own. */
async function saleOf(tx: Transaction, workspace: string, zone: string, ref: string) {
  const { rows: settled } = await tx.query<{ day: string }>(
    'select (settled_at at time zone $2)::date::text "day" from orders where ref=$1 and settled_at is not null',
    [ref, zone],
  );
  if (!settled[0]) throw new ClientError(404, 'missing');
  const { day } = settled[0];
  const { rows } = await tx.query<Sale>(
    `with ${facts} select s.verdict,s.by_hand,s.journey,s.campaign_name,s.proof,s.first_touch,s.last_touch,s.credited_touch,s.reference,
         s.label,s.amount::float8,s.refunded::float8,s.currency,s.origin,s.paid_by_hand,s.at,w.attribution_days,
         q.created_at quoted_at,o.sent_at,o.opened_at,o.status,s.deal_id,p.name deal_name,p.created_at deal_at,p.qualified_at,
         s.conversation_id,c.channel,case when c.surface='instagram' then '@'||h.linked_name else h.address end account,
         coalesce((select min(m.created_at) from messages m where (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id)
           and m.direction='incoming'),c.created_at) started_at,c.contact_id,n.name customer,
         (select a.name from manual_payments x join memberships a on (a.workspace_id,a.user_id)=(x.workspace_id,x.reviewed_by)
           where (x.workspace_id,x.ref)=(o.workspace_id,o.ref) and x.state='approved' limit 1) approver
       from sale s join orders o on o.workspace_id=$1 and o.ref=s.id join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
         join opportunities p on p.workspace_id=$1 and p.id=s.deal_id join conversations c on c.workspace_id=$1 and c.id=s.conversation_id
         join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id) join workspaces w on w.id=$1
         left join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
       where s.id=$11`,
    [...factValues(workspace, zone, { from: day, through: day, grain: 'day' }), ref],
  );
  if (!rows[0]) throw new ClientError(404, 'missing');
  return rows[0];
}

const decisionsOf = async (tx: Transaction, ref: string) =>
  (
    await tx.query<SourceDecision>(
      `select s.id,s.choice,g.name campaign,g.family,s.reason,m.name "by",s.decided_at at from order_sources s
         join memberships m on (m.workspace_id,m.user_id)=(s.workspace_id,s.decided_by)
         left join campaigns g on (g.workspace_id,g.id)=(s.workspace_id,s.campaign_id)
       where s.ref=$1 order by s.decided_at desc,s.id`,
      [ref],
    )
  ).rows;

/** Every step from the first visit to the payment of one order, each with its date and what proves it. */
export function orderEvidence(actor: string, workspace: string, ref: string) {
  uuid.parse(workspace);
  checkoutRef.parse(ref);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await requireReader(tx, workspace, actor);
      const sale = await saleOf(tx, workspace, member.time_zone, ref);
      await seen(tx, workspace, actor, 'customer', sale.contact_id);
      const { rows: visits } = await tx.query<EvidenceVisit>(
        `select * from (select v.id,v.occurred_at at,${kindOf('v')} journey,${isPaid('v')} paid,v.evidence,v.source,v.medium,v.campaign,
           g.name joined,k.proof joined_by,v.campaign_ref,v.ad_id,v.adset_id,v.ad_campaign_id,v.utm_term,v.utm_content,
           v.headline,v.source_url,v.landing,v.click_kind,v.click_id,m.name recorded_by,
           case when ${inScope('c')} then c.id end conversation
         from touches v join conversations c on (c.workspace_id,c.id)=(v.workspace_id,v.conversation_id)
           left join lateral (${campaignOf('v')}) k on true
           left join campaigns g on (g.workspace_id,g.id)=(v.workspace_id,k.campaign_id)
           left join memberships m on (m.workspace_id,m.user_id)=(v.workspace_id,v.recorded_by)
         where v.workspace_id=$1 and ${visitsBefore('v', '$2::uuid', '$3::timestamptz')}
         order by coalesce(v.id=any($4::uuid[]),false) desc,v.occurred_at desc,v.id limit 200) newest order by at,id`,
        [
          workspace,
          sale.contact_id,
          sale.at,
          // However long the list is, it holds the visits that decide.
          [sale.first_touch, sale.last_touch, sale.credited_touch],
        ],
      );
      const { rows: registrations } = await tx.query<{ sentAt: string; usedAt: string | null }>(
        `select created_at "sentAt",used_at "usedAt" from account_requests
         where opportunity_id=$1 and created_at<=$2 order by created_at`,
        [sale.deal_id, sale.at],
      );
      await auditOnce(tx, workspace, actor, 'report.evidence', ref);
      return {
        ref,
        timeZone: member.time_zone,
        verdict: sale.verdict,
        byHand: sale.by_hand,
        journey: sale.journey ?? 'unknown',
        campaign: sale.campaign_name,
        proof: sale.proof,
        window: sale.attribution_days,
        first: sale.first_touch,
        last: sale.last_touch,
        credited: sale.credited_touch,
        visits,
        customer: { id: sale.contact_id, name: sale.customer },
        conversation: {
          id: sale.conversation_id,
          channel: sale.channel,
          account: sale.account,
          startedAt: sale.started_at,
        },
        deal: {
          id: sale.deal_id,
          name: sale.deal_name,
          createdAt: sale.deal_at,
          qualifiedAt: sale.qualified_at,
        },
        registrations,
        offer: { createdAt: sale.quoted_at, sentAt: sale.sent_at, openedAt: sale.opened_at },
        payment: {
          at: sale.at,
          by: sale.paid_by_hand ? ('person' as const) : ('website' as const),
          /** Who confirmed a payment that no website reported. */
          approver: sale.approver,
          reference: sale.reference,
          item: sale.label,
          amount: sale.amount,
          refunded: sale.refunded,
          currency: sale.currency,
        },
        /** What Meta was told about this sale. Empty while the business reports nothing. */
        reported: await conversionsOf(tx, ref),
        decisions: await decisionsOf(tx, ref),
        /** A campaign that is new here concerns the whole business. */
        mayName: leadsAll(member),
      };
    },
    'report.evidence',
  );
}
export type OrderEvidence = Awaited<ReturnType<typeof orderEvidence>>;

export function matchOrder(actor: string, workspace: string, action: z.infer<typeof matchAction>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await requireReader(tx, workspace, actor);
      const { ref, choice, reason, seen } = action;
      // Two people who decide at once take turns, and the second one then has not seen the first decision.
      await lockOrder(tx, ref);
      await saleOf(tx, workspace, member.time_zone, ref);
      const [newest] = await decisionsOf(tx, ref);
      if ((newest?.id ?? null) !== seen) throw new ClientError(409, 'sourceChanged');
      if (choice === 'automatic' && (!newest || newest.choice === 'automatic'))
        throw new ClientError(400, 'invalid');
      let campaign: string | null = null;
      if (action.choice === 'campaign') {
        if (action.named) {
          if (!leadsAll(member)) throw new ClientError(403, 'denied');
          const { platform, name } = action.named;
          campaign = await campaignFor(tx, workspace, {
            source: familyOf(platform),
            campaign: name,
            id: null,
          });
        } else {
          const { rows } = await tx.query<{ id: string }>(
            `select g.id from campaigns g where g.id=$1 and ${seesCampaign('g')}`,
            [action.campaign],
          );
          if (!rows[0]) throw new ClientError(404, 'missing');
          campaign = rows[0].id;
        }
      }
      await tx.query(
        'insert into order_sources (workspace_id,ref,choice,campaign_id,reason,decided_by) values ($1,$2,$3,$4,$5,$6)',
        [workspace, ref, choice, campaign, reason, actor],
      );
      await audit(tx, workspace, actor, 'order.source_matched', ref, {
        before: { choice: newest?.choice ?? null },
        after: { choice, campaign },
      });
      return { ref };
    },
    'order.source',
  );
}
