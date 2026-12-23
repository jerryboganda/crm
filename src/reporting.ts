import { z } from 'zod';
import { audit, inScope, membership } from './access.ts';
import { scoped } from './db.ts';
import { ClientError, uuid } from './http.ts';

const reportDate = z.iso.date().refine((value) => value >= '2000-01-01' && value <= '9999-12-30');
const filters = z
  .object({
    from: reportDate.optional(),
    through: reportDate.optional(),
    grain: z.enum(['day', 'week']).default('day'),
    channel: z.string().trim().min(1).max(128).optional(),
  })
  .refine(({ from, through }) => {
    if (!from || !through) return !from && !through;
    const days = (Date.parse(through) - Date.parse(from)) / 86_400_000;
    return days >= 0 && days < 93;
  });

export function reportFilters(search: URLSearchParams) {
  return filters.parse(Object.fromEntries(search));
}

type Conversion = { opportunities: number; converted: number; provisional: number };
type Latency = { replies: number; meanSeconds: number | null; medianSeconds: number | null };
type Receipts = {
  currency: string;
  orders: number;
  grossMinor: string;
  refundsMinor: string;
  netMinor: string;
};
type StaffCredit = { staffId: string | null; staffName: string | null };

export type Overview = {
  timeZone: string;
  generatedAt: string;
  from: string;
  through: string;
  grain: 'day' | 'week';
  channel: string | null;
  channels: string[];
  buckets: {
    date: string;
    enquiries: number;
    opportunities: number;
    settledOrders: number;
    followupsDue: number;
  }[];
  conversion: Conversion;
  firstReply: Latency & {
    under5Minutes: number;
    under15Minutes: number;
    under60Minutes: number;
    atLeast60Minutes: number;
  };
  pending: { unanswered: number; oldestUnansweredAt: string | null; overdueTasks: number };
  receipts: Receipts[];
  staffReceipts: (StaffCredit & Receipts)[];
  staffConversion: (StaffCredit & Conversion)[];
  staffReplies: (StaffCredit & Latency)[];
  attribution: null;
  roas: null;
  quality: null;
  satisfaction: null;
};

export async function overview(actor: string, workspace: string, query: z.infer<typeof filters>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const active = await membership(tx, workspace, actor);
      if (active.role !== 'owner' && active.role !== 'manager') throw new ClientError(403, 'denied');

      // A reply from the business phone answers the customer, but nobody can say who wrote it, so it stays unattributed.
      const { rows } = await tx.query<{ report: Overview }>(
        `with calendar as (
        select coalesce($3::date,(now() at time zone $2)::date - 6) as first_day,
          coalesce($4::date,(now() at time zone $2)::date) as last_day
      ), bounds as (
        select first_day,last_day,first_day::timestamp at time zone $2 as start_at,
          (last_day+1)::timestamp at time zone $2 as end_at, now() as as_at from calendar
      ), inbox as (
        select workspace_id,id from conversations c where workspace_id=$1 and ($6::text is null or channel=$6)
          and ${inScope('c')}
      ), inbound as (
        select m.conversation_id,min(m.created_at) as received_at
        from messages m join inbox c on (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id)
        where m.direction='incoming' and not m.imported and m.created_at<=now() group by m.conversation_id
      ), human as (
        select m.conversation_id,m.actor,m.created_at,m.id
        from messages m join inbox c on (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id)
        where m.direction='outgoing' and (m.request_id is not null or m.sent_from is not null) and not m.automated
          and not m.imported and m.state is distinct from 'failed' and m.created_at<=now()
      ), reply_samples as (
        select i.received_at,h.actor,extract(epoch from (h.created_at-i.received_at))::double precision as seconds
        from inbound i cross join bounds b
        left join lateral (
          select actor,created_at from human
          where conversation_id=i.conversation_id and created_at>=i.received_at order by created_at,id limit 1
        ) h on true
        where i.received_at>=b.start_at and i.received_at<b.end_at
      ), last_responses as (
        select conversation_id,max(created_at) as latest from human group by conversation_id
      ), waiting as (
        select m.conversation_id,min(m.created_at) as oldest
        from messages m join inbox c on (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id)
        left join last_responses h on c.id=h.conversation_id
        where m.direction='incoming' and not m.imported and m.needs_answer and m.created_at<=now()
          and m.arrival>coalesce((select resolved_arrival from conversations r where r.id=c.id),0)
          and m.created_at>coalesce(h.latest,'-infinity'::timestamptz)
        group by m.conversation_id
      ), cohort as (
        select p.workspace_id,p.id,p.created_at,p.sales_owner, p.created_at+interval '720 hours'>b.as_at as provisional,
          exists (select 1 from quotes q join orders o on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
            where (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id)
            and o.settled_at>=p.created_at and o.settled_at<=p.created_at+interval '720 hours' and o.settled_at<=b.as_at) as converted
        from opportunities p join inbox c on (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id)
        cross join bounds b where p.created_at>=b.start_at and p.created_at<b.end_at and p.created_at<=b.as_at
      ), payments as (
        select p.sales_owner,o.settled_at,q.currency,q.amount,o.refunded
        from orders o join quotes q on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
        join opportunities p on (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id)
        join inbox c on (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id)
        cross join bounds b where o.settled_at>=b.start_at and o.settled_at<b.end_at and o.settled_at<=b.as_at
      ), task_scope as (
        select t.status,t.due_at
        from tasks t join opportunities p on (t.workspace_id,t.opportunity_id)=(p.workspace_id,p.id)
        join inbox c on (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id) where t.status<>'cancelled'
      ), periods as (
        select generate_series(date_trunc($5,first_day::timestamp),date_trunc($5,last_day::timestamp),
          case when $5='day' then interval '1 day' else interval '1 week' end) as period from bounds
      ), activity as (
        select date_trunc($5,received_at at time zone $2) period,'enquiry' kind from reply_samples
        union all select date_trunc($5,created_at at time zone $2),'opportunity' from cohort
        union all select date_trunc($5,settled_at at time zone $2),'order' from payments
        union all select date_trunc($5,t.due_at at time zone $2),'task' from task_scope t cross join bounds b
          where t.due_at>=b.start_at and t.due_at<b.end_at
      ), buckets as (
        select p.period::date as date,count(a.kind) filter(where a.kind='enquiry') as enquiries,
          count(a.kind) filter(where a.kind='opportunity') as opportunities,
          count(a.kind) filter(where a.kind='order') as "settledOrders",
          count(a.kind) filter(where a.kind='task') as "followupsDue"
        from periods p left join activity a using (period) group by p.period
      ), receipts as (
        select currency,count(*) as orders,sum(amount)::text as "grossMinor",sum(refunded)::text as "refundsMinor",
          sum(amount-refunded)::text as "netMinor" from payments group by currency
      ), staff_receipts as (
        select p.sales_owner as "staffId",s.name as "staffName",p.currency,count(*) as orders,
          sum(p.amount)::text as "grossMinor",sum(p.refunded)::text as "refundsMinor",
          sum(p.amount-p.refunded)::text as "netMinor"
        from payments p left join memberships s on s.workspace_id=$1 and p.sales_owner=s.user_id
        group by p.sales_owner,s.name,p.currency
      ), staff_conversion as (
        select c.sales_owner as "staffId",s.name as "staffName",count(*) as opportunities,
          count(*) filter(where c.converted) as converted,count(*) filter(where c.provisional) as provisional
        from cohort c left join memberships s on s.workspace_id=$1 and c.sales_owner=s.user_id
        group by c.sales_owner,s.name
      ), staff_replies as (
        select r.actor as "staffId",s.name as "staffName",count(*) as replies,
          avg(r.seconds) as "meanSeconds",percentile_cont(0.5) within group (order by r.seconds) as "medianSeconds"
        from reply_samples r left join memberships s on s.workspace_id=$1 and r.actor=s.user_id
        where r.seconds is not null group by r.actor,s.name
      ) select json_build_object(
        'timeZone',$2::text,'generatedAt',b.as_at,'from',b.first_day,'through',b.last_day,'grain',$5::text,'channel',$6::text,
        'channels',coalesce((select json_agg(channel order by channel) from (select distinct channel from conversations c where workspace_id=$1 and ${inScope('c')}) channels),'[]'),
        'buckets',(select json_agg(buckets order by date) from buckets),
        'conversion',(select json_build_object('opportunities',count(*),'converted',count(*) filter(where converted),
          'provisional',count(*) filter(where provisional)) from cohort),
        'firstReply',(select json_build_object('replies',count(seconds),'meanSeconds',avg(seconds),
          'medianSeconds',percentile_cont(0.5) within group (order by seconds),
          'under5Minutes',count(*) filter(where seconds<300),'under15Minutes',count(*) filter(where seconds>=300 and seconds<900),
          'under60Minutes',count(*) filter(where seconds>=900 and seconds<3600),'atLeast60Minutes',count(*) filter(where seconds>=3600)) from reply_samples),
        'pending',(select json_build_object('unanswered',count(*),'oldestUnansweredAt',min(oldest),
          'overdueTasks',(select count(*) from task_scope where status='scheduled' and due_at<now())) from waiting),
        'receipts',coalesce((select json_agg(receipts order by currency) from receipts),'[]'),
        'staffReceipts',coalesce((select json_agg(staff_receipts order by "staffName","staffId",currency) from staff_receipts),'[]'),
        'staffConversion',coalesce((select json_agg(staff_conversion order by "staffName","staffId") from staff_conversion),'[]'),
        'staffReplies',coalesce((select json_agg(staff_replies order by "staffName","staffId") from staff_replies),'[]'),
        'attribution',null,'roas',null,'quality',null,'satisfaction',null
      ) as report from bounds b`,
        [
          workspace,
          active.time_zone,
          query.from ?? null,
          query.through ?? null,
          query.grain,
          query.channel ?? null,
        ],
      );
      const { report } = rows[0];
      await audit(tx, workspace, actor, 'report.viewed', `${report.from}/${report.through}`);
      return report;
    },
    'report.view',
  );
}
