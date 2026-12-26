import { z } from 'zod';
import { inScope, isColleague, membership } from './access.ts';
import { scoped } from './db.ts';
import { uuid } from './http.ts';
import {
  type DealSource,
  isAbout,
  journeyOf,
  openDeals,
  ownerOf,
  paidUnder,
  sourceOf,
} from './deal-facts.ts';
import type { Exclusion } from './deals.ts';
import { cursor, encodeCursor, inStage, stageFilter, type stages } from './inbox.ts';
import { actOwner, ownerActions } from './order-owner.ts';
import { actPayment, paymentActions } from './payments.ts';
import { reconcileNow } from './reconcile.ts';
import { repairAction, resolveIssue } from './repair.ts';
import { journeys } from './reports/filters.ts';
import { type NextStep, nextStep } from './tasks.ts';
import { seen } from './views.ts';

const day = z.iso.date().refine((value) => value >= '2000-01-01' && value <= '9999-12-30');
export const salesFilters = z
  .object({
    /** A member, or `none` for deals nobody is credited with or working on. */
    owner: z.string().min(1).max(100).optional(),
    stage: stageFilter.optional(),
    product: uuid.optional(),
    /** The kind of visit that brought the customer, or `unknown`. */
    source: z.enum(journeys).optional(),
    /** Only open deals that nobody planned anything for. */
    followup: z.enum(['none']).optional(),
    from: day.optional(),
    through: day.optional(),
    /** Part of a deal or customer name, the start of an order number, or a payment reference. */
    q: z.string().trim().min(1).max(140).optional(),
    view: z.enum(['list', 'board']).default('list'),
    cursor: cursor.optional(),
  })
  .strict()
  .refine(({ from, through }) => !from || !through || from <= through);

export const readSalesFilters = (search: URLSearchParams) =>
  salesFilters.parse(Object.fromEntries([...search].filter(([, value]) => value !== '')));

/** What a paid order is known by, and whose sale it is. */
export type PaidOrder = { ref: string; reference: string | null; owner: string | null };
export type DealRow = {
  id: string;
  name: string;
  /** The kind of stage, which the app works with. */
  stage: (typeof stages)[number];
  /** The stage of the business itself. */
  stageId: string;
  excluded: Exclusion | null;
  conversation: string;
  customer: string | null;
  owner: string | null;
  /** The newest order that was paid. */
  order: PaidOrder | null;
  source: DealSource | null;
  /** The next thing to do. Finance does not see what was written about the customer. */
  followup: NextStep | null;
  at: string;
  offer: string | null;
  amount: number | null;
  currency: string | null;
  paid: { currency: string; amount: number }[];
  late: boolean;
  more: number;
};
export type Money = {
  currency: string;
  pipeline: number;
  pipelineDeals: number;
  pending: number;
  pendingDeals: number;
  gross: number;
  refunds: number;
  orders: number;
  initial: number;
  renewals: number;
  topUps: number;
};
export type SalesOverview = {
  money: Money[];
  stages: Partial<Record<(typeof stages)[number], number>>;
  /** The same deals by the id of their stage. */
  placed: Record<string, number>;
  /** Sales whose access is on, or whose goods have arrived, and that were not fully refunded. */
  confirmed: number;
  /** Paid, with nothing given yet. */
  waiting: number;
  rows: DealRow[];
  next: string | null;
  people: { id: string; name: string }[];
};

const page = 50;
const boardColumn = 30;

/** One set of filters decides the deals, and every total is counted from exactly those deals. */
const chosen = `picked as (
  select p.*,${ownerOf('p', 'c')} person,n.name customer from opportunities p
    join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
    join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id)
  where ${inScope('c')}
    and ($1::text is null or ${ownerOf('p', 'c')}=$1 or ($1='none' and ${ownerOf('p', 'c')} is null))
    and ($2::text is null or ${inStage('p', '$2')})
    and ($3::uuid is null or ${isAbout('p', '$3')})
    and ($4::date is null or p.created_at>=$4::date::timestamp at time zone $6)
    and ($5::date is null or p.created_at<($5::date+1)::timestamp at time zone $6)
    and ($7::text is null or strpos(lower(p.name),lower($7))>0 or (not $8::boolean and strpos(lower(n.name),lower($7))>0)
      or exists (select 1 from quotes q join orders o on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
        where (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id) and ((char_length($7)>=6 and starts_with(o.ref,lower($7)))
          or (o.settled_at is not null and lower(${paidUnder('o')})=lower($7)))))
    and ($9::text is null or ${journeyOf('p')}=$9)
    and ($10::text is null or (p.stage in ${openDeals} and not exists (select 1 from tasks t
      where (t.workspace_id,t.opportunity_id)=(p.workspace_id,p.id) and t.status='scheduled')))
), sales as (
  select q.opportunity_id,q.name,q.amount,q.currency,q.kind,q.created_at,q.expires_at,o.ref,o.status,o.refunded,o.sent_at,
    o.settled_at,o.access_ended_at,o.owner_id,${paidUnder('o')} reference from quotes q join orders o on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
  where q.opportunity_id in (select id from picked)
), offers as (
  select distinct on (opportunity_id) * from sales where kind='initial' order by opportunity_id,settled_at is null,created_at desc,ref
)`;

export function readSales(
  actor: string,
  workspace: string,
  filters: z.infer<typeof salesFilters>,
  most = page,
) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<SalesOverview> => {
      const member = await membership(tx, workspace, actor);
      await seen(tx, workspace, actor, 'list', 'sales');
      const values = [
        filters.owner ?? null,
        filters.stage ?? null,
        filters.product ?? null,
        filters.from ?? null,
        filters.through ?? null,
        member.time_zone,
        filters.q ?? null,
        // Searching by a name that finance cannot see would tell them it exists.
        member.role === 'finance',
        filters.source ?? null,
        filters.followup ?? null,
      ];
      const { rows: totals } = await tx.query<
        Pick<SalesOverview, 'money' | 'stages' | 'placed' | 'confirmed' | 'waiting'>
      >(
        `with ${chosen}, live as (
           select f.*,p.stage from offers f join picked p on p.id=f.opportunity_id
           where p.stage in ${openDeals}
         ), sums as (
           select currency,sum(amount)::float8 pipeline,count(*)::int "pipelineDeals",
             coalesce(sum(amount) filter(where stage='Awaiting payment' and sent_at is not null and expires_at>now()),0)::float8 pending,
             count(*) filter(where stage='Awaiting payment' and sent_at is not null and expires_at>now())::int "pendingDeals",
             0::float8 gross,0::float8 refunds,0 orders,0 initial,0 renewals,0 "topUps" from live group by currency
           union all
           select currency,0,0,0,0,sum(amount)::float8,sum(refunded)::float8,count(*)::int,
             count(*) filter(where kind='initial')::int,count(*) filter(where kind='renewal')::int,
             count(*) filter(where kind='top_up')::int from sales where settled_at is not null group by currency
         ) select
           coalesce((select json_agg(m order by m.currency) from (select currency,sum(pipeline) pipeline,
             sum("pipelineDeals")::int "pipelineDeals",sum(pending) pending,sum("pendingDeals")::int "pendingDeals",
             sum(gross) gross,sum(refunds) refunds,sum(orders)::int orders,sum(initial)::int initial,
             sum(renewals)::int renewals,sum("topUps")::int "topUps" from sums group by currency) m),'[]'::json) money,
           coalesce((select json_object_agg(stage,total) from (select stage,count(*)::int total from picked group by stage) s),'{}'::json) stages,
           coalesce((select json_object_agg(stage_id,total) from (select stage_id,count(*)::int total from picked group by stage_id) s),'{}'::json) placed,
           (select count(*)::int from sales where status='fulfilled' and access_ended_at is null and refunded<amount) confirmed,
           (select count(*)::int from sales where status='paid' and refunded<amount) waiting`,
        values,
      );
      const board = filters.view === 'board';
      const { rows } = await tx.query<DealRow>(
        `with ${chosen}, ranked as (
           select p.*,row_number() over (partition by p.stage_id order by p.created_at desc,p.id desc) place,
             count(*) over (partition by p.stage_id)::int total from picked p
         ) select r.id,r.name,r.stage,r.stage_id "stageId",r.excluded_as excluded,r.conversation_id conversation,case when not $8::boolean then r.customer end customer,
           m.name "owner",${sourceOf('r')} source,
           case when r.stage in ${openDeals} then ${nextStep('r', 'not $8::boolean')} end followup,to_char(r.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') at,
           f.name offer,f.amount,f.currency,
           coalesce((select json_agg(json_build_object('currency',s.currency,'amount',s.net) order by s.currency) from
             (select currency,sum(amount-refunded)::float8 net from sales where opportunity_id=r.id and settled_at is not null
              group by currency) s),'[]'::json) paid,
           (select json_build_object('ref',s.ref,'reference',s.reference,'owner',(select u.name from memberships u
               where (u.workspace_id,u.user_id)=(r.workspace_id,s.owner_id))) from sales s
             where s.opportunity_id=r.id and s.settled_at is not null order by s.settled_at desc,s.ref limit 1) "order",
           exists (select 1 from sales s join customer_cases k on k.cause='late' and k.ref=s.ref and k.status<>'closed'
             where s.opportunity_id=r.id and s.status='paid') late,
           greatest(r.total-${boardColumn},0) more
         from ranked r left join offers f on f.opportunity_id=r.id
           left join memberships m on (m.workspace_id,m.user_id)=(r.workspace_id,r.person)
         where (not $11::boolean or r.place<=${boardColumn})
           and ($12::timestamptz is null or (r.created_at,r.id)<($12::timestamptz,$13::uuid))
         order by r.created_at desc,r.id desc limit case when $11::boolean then null else ${most + 1} end`,
        [...values, board, filters.cursor?.[0] ?? null, filters.cursor?.[1] ?? null],
      );
      const shown = board ? rows : rows.slice(0, most);
      const last = shown.at(-1);
      const { rows: people } =
        member.role === 'agent'
          ? { rows: [] }
          : await tx.query<{ id: string; name: string }>(
              `select user_id id,name from memberships m where workspace_id=$1 and role<>'finance'
                 and (revoked_at is null or exists (select 1 from opportunities p where p.sales_owner=user_id))
                 and ${isColleague('m')}
               order by name,user_id`,
              [workspace],
            );
      return {
        ...totals[0],
        rows: shown,
        next: !board && rows.length > most && last ? encodeCursor(last.at, last.id) : null,
        people,
      };
    },
    'sales.view',
  );
}

export const salesAction = z.discriminatedUnion('action', [
  ...paymentActions,
  ...ownerActions,
  repairAction,
  z.object({ action: z.literal('reconcile') }).strict(),
]);

export async function actSales(actor: string, workspace: string, action: z.infer<typeof salesAction>) {
  uuid.parse(workspace);
  if (action.action === 'reconcile') return reconcileNow(actor, workspace);
  return scoped(
    actor,
    workspace,
    (tx) =>
      action.action === 'resolve'
        ? resolveIssue(tx, workspace, actor, action)
        : action.action === 'ask-owner' || action.action === 'decide-owner'
          ? actOwner(tx, workspace, actor, action)
          : actPayment(tx, workspace, actor, action),
    `sales.${action.action}`,
  );
}
