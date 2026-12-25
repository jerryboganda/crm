import { inScope, teamOf } from '../access.ts';
import { openDeals, ownerOf } from '../deal-facts.ts';
import { tasksWith } from '../tasks.ts';

/** A paid visit counts towards a sale for this many days, and a deal is judged after the same number. */
export const windowDays = 30;

/** How long an open deal has stood in its stage, by the first day of each band. */
export const ages = ['0', '3', '7', '14', '30'] as const;
export type Age = (typeof ages)[number];
const ageOf = (since: string) =>
  `case ${ages
    .slice(1)
    .reverse()
    .map((days) => `when ${since}<=now()-interval '${days} days' then '${days}'`)
    .join(' ')} else '0' end`;
const owner = ownerOf('p', 'c');

/** Is this person the one the reader asked about? `none` finds work nobody is credited with. */
const by = (person: string) => `($7::text is null or ${person}=$7 or ($7='none' and ${person} is null))`;
const about = (journey: string, campaign: string) =>
  `($9::text is null or coalesce(${journey},'unknown')=$9) and ($10::uuid is null or ${campaign}=$10)`;
const sells = (deal: string) => `($8::uuid is null or exists (select 1 from quotes wq join quote_lines wl
  on (wl.workspace_id,wl.quote_id)=(wq.workspace_id,wq.id)
  where (wq.workspace_id,wq.opportunity_id)=(${deal}.workspace_id,${deal}.id) and wl.product_id=$8))`;

/** A visit with the campaign it belongs to. An id settles it, and a matching name is only a likely link. */
const visit = (where: string, order: string) => `select touch_kind(v.source,v.medium,v.evidence) journey,
    touch_family(v.source) family,v.campaign campaign_name,v.campaign_ref,v.evidence,k.campaign_id,k.proof
  from touches v left join lateral (select campaign_id,proof from campaign_keys
      where workspace_id=v.workspace_id and family=touch_family(v.source) and key in (lower(v.campaign_ref),lower(v.campaign))
      order by key=lower(v.campaign_ref) desc nulls last limit 1) k on true
  where ${where} order by ${order} limit 1`;

const human = `m.direction='outgoing' and (m.request_id is not null or m.sent_from is not null) and not m.automated
  and not m.imported and m.state is distinct from 'failed' and m.created_at<=now()`;

/**
 * Every number in a report and every list behind it is read from these rows, so the two cannot disagree.
 * $1 workspace, $2 time zone, $3 and $4 the days, then the filters in the order of `factValues`.
 */
export const facts = `bounds as (
  select $3::date first_day,$4::date last_day,$3::date::timestamp at time zone $2 start_at,
    ($4::date+1)::timestamp at time zone $2 end_at,now() as_at
), scope as (
  -- A chat that waits for anyone is nobody's performance yet, so one team's supervisor does not answer for it.
  select c.workspace_id,c.id,c.contact_id,c.channel,c.assignee,c.assigned_at,c.imported from conversations c
  where c.workspace_id=$1 and ${inScope('c')} and ($5::text is null or c.channel=$5)
    and (current_setting('crm.scope',true)<>'teams' or c.assignee is not null or ${teamOf('c')} is not null)
    and ($6::text is null or c.team_id::text=$6 or ($6='none' and ${teamOf('c')} is null))
), chats as (
  select s.*,f.journey,f.campaign_id,coalesce(f.campaign_name,f.campaign_ref) campaign_name from scope s left join lateral (
    ${visit('v.workspace_id=s.workspace_id and v.conversation_id=s.id', 'v.occurred_at,v.id')}) f on true
  where ${about('f.journey', 'f.campaign_id')}
    and ($8::uuid is null or exists (select 1 from opportunities d where (d.workspace_id,d.conversation_id)=(s.workspace_id,s.id) and ${sells('d')}))
), arrivals as (
  select m.conversation_id,min(m.created_at) at from messages m join chats c on (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id)
  where m.direction='incoming' and not m.imported and m.created_at<=now() group by m.conversation_id
), enquiry as (
  -- A reply from the business phone answers the customer, but nobody can say who wrote it, so it stays unattributed.
  select a.conversation_id::text id,a.conversation_id,a.at,h.created_at answered_at,h.actor,c.journey,c.campaign_id,
    case when h.created_at is null then c.assignee else h.actor end staff,
    case when c.assigned_at between a.at and h.created_at then c.assigned_at end given_at
  from arrivals a join chats c on c.id=a.conversation_id cross join bounds b left join lateral (
    select m.actor,m.created_at from messages m where m.workspace_id=$1 and m.conversation_id=a.conversation_id and ${human}
      and m.created_at>=a.at order by m.created_at,m.id limit 1) h on true
  where a.at>=b.start_at and a.at<b.end_at
    and ${by('case when h.created_at is null then c.assignee else h.actor end')}
), waiting as (
  select m.conversation_id::text id,m.conversation_id,min(m.created_at) at,c.assignee staff
  from messages m join chats c on (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id)
  where m.direction='incoming' and not m.imported and m.needs_answer and m.created_at<=now() and ${by('c.assignee')}
    and m.arrival>coalesce((select resolved_arrival from conversations r where r.workspace_id=$1 and r.id=c.id),0)
    and m.created_at>coalesce((select max(h.created_at) from messages h where h.workspace_id=$1 and h.conversation_id=c.id
      and ${human.replaceAll('m.', 'h.')}),'-infinity'::timestamptz)
  group by m.conversation_id,c.assignee
), deal as (
  -- A deal that was given to nobody belongs to whoever holds the chat, or nobody would answer for losing it.
  select p.id::text id,p.conversation_id,p.id deal_id,p.name label,p.created_at at,${owner} staff,
    c.journey,c.campaign_id,p.excluded_as,p.qualified_at is not null and p.excluded_as is null qualified,
    p.excluded_as is null and p.created_at+interval '${windowDays * 24} hours'>b.as_at provisional,
    p.qualified_at is not null and p.excluded_as is null and exists (select 1 from quotes q join orders o on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
      where (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id) and o.settled_at>=p.created_at
        and o.settled_at<=p.created_at+interval '${windowDays * 24} hours' and o.settled_at<=b.as_at) converted
  from opportunities p join chats c on (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id) cross join bounds b
  where p.created_at>=b.start_at and p.created_at<b.end_at and p.created_at<=b.as_at and not c.imported
    and ${by(owner)} and ${sells('p')}
), standing as (
  -- Open deals as they stand now, whatever days were asked for: a deal stalls over weeks that nobody picks.
  select p.id::text id,p.conversation_id,p.id deal_id,p.name label,p.stage_changed_at at,${owner} staff,p.stage,p.stage_id,
    ${ageOf('p.stage_changed_at')} age,not exists (select 1 from tasks t
      where (t.workspace_id,t.opportunity_id)=(p.workspace_id,p.id) and t.status='scheduled') idle
  from opportunities p join chats c on (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id)
  where p.stage in ${openDeals} and p.excluded_as is null and ${by(owner)} and ${sells('p')}
), sale as (
  select o.ref id,p.conversation_id,p.id deal_id,q.name label,o.settled_at at,${owner} staff,q.amount,o.refunded,q.currency,
    q.kind,o.origin,coalesce(paid.journey,came.journey) journey,paid.journey is not null advertised,
    coalesce(paid.family,came.family) family,
    case when paid.journey is null then came.campaign_id else paid.campaign_id end campaign_id,
    case when paid.journey is null then came.campaign_name else coalesce(paid.campaign_name,paid.campaign_ref) end campaign_name,
    case when paid.journey is null then came.proof else paid.proof end proof,
    exists (select 1 from orders e join quotes eq on (eq.workspace_id,eq.id)=(e.workspace_id,e.quote_id)
      join opportunities ep on (ep.workspace_id,ep.id)=(eq.workspace_id,eq.opportunity_id)
      join conversations ec on (ec.workspace_id,ec.id)=(ep.workspace_id,ep.conversation_id)
      where e.workspace_id=$1 and ec.contact_id=c.contact_id and (e.settled_at,e.ref)<(o.settled_at,o.ref)) repeat,
    r.rate::float8 rate
  from orders o join quotes q on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
    join opportunities p on (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id)
    join scope c on (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id) cross join bounds b
    join workspaces w on w.id=o.workspace_id
    left join lateral (${visit(
      `v.workspace_id=o.workspace_id and v.conversation_id=c.id and v.evidence<>'told' and touch_paid(v.medium)
        and v.occurred_at<=o.settled_at and v.occurred_at>o.settled_at-interval '${windowDays} days'`,
      'v.occurred_at desc,v.id',
    )}) paid on true
    left join lateral (${visit('v.workspace_id=o.workspace_id and v.conversation_id=c.id', 'v.occurred_at,v.id')}) came on true
    left join lateral (select case when q.currency=w.currency then 1 else (select x.rate from fx_rates x where x.workspace_id=$1
      and x.home=w.currency and x.currency=q.currency and x.day<=(o.settled_at at time zone $2)::date order by x.day desc limit 1) end rate) r on true
  where o.settled_at>=b.start_at and o.settled_at<b.end_at and o.settled_at<=b.as_at and ${by(owner)}
    and ${about('coalesce(paid.journey,came.journey)', 'case when paid.journey is null then came.campaign_id else paid.campaign_id end')}
    and ($8::uuid is null or exists (select 1 from quote_lines l where (l.workspace_id,l.quote_id)=(q.workspace_id,q.id) and l.product_id=$8))
), task as (
  select t.id::text id,c.id conversation_id,p.id deal_id,left(t.note,300)||coalesce(' · '||p.name,'') label,t.due_at at,t.owner_id staff,t.status
  from ${tasksWith('p', 'c', 'chats')}
  where t.status<>'cancelled' and ${by('t.owner_id')} and ${sells('p')}
), lost as (
  select l.id::text id,p.conversation_id,p.id deal_id,p.name label,l.lost_at at,${owner} staff,l.reason,
    l.reopened_at is not null reopened,l.recovered_order_ref recovered,c.journey,l.stage_id,f.kind stage,
    -- What the last offer was for, or what staff chose. An item only the website knows has a name and no id.
    coalesce(i.item,y.id::text) item,coalesce(i.product,y.name) product,
    coalesce(c.campaign_id::text,'name:'||lower(c.campaign_name)) campaign_key,coalesce(g.name,c.campaign_name) campaign
  from opportunity_losses l join opportunities p on (l.workspace_id,l.opportunity_id)=(p.workspace_id,p.id)
    join chats c on (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id) cross join bounds b
    left join sales_stages f on (f.workspace_id,f.id)=(l.workspace_id,l.stage_id)
    left join products y on (y.workspace_id,y.id)=(l.workspace_id,l.product_id)
    left join campaigns g on (g.workspace_id,g.id)=(c.workspace_id,c.campaign_id)
    left join lateral (select coalesce(ln.product_id::text,'name:'||ln.name) item,coalesce(pr.name,ln.name) product from quotes q join quote_lines ln on (ln.workspace_id,ln.quote_id)=(q.workspace_id,q.id)
      left join products pr on (pr.workspace_id,pr.id)=(ln.workspace_id,ln.product_id)
      where (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id) order by q.created_at desc,ln.position limit 1) i on true
  where l.lost_at>=b.start_at and l.lost_at<b.end_at and ${by(owner)}
    and ($8::uuid is null or l.product_id=$8 or ${sells('p')})
), reply as (
  select m.id::text id,m.conversation_id,m.created_at at,m.actor staff,m.text label,not k.silent and k.state='done' checked,
    not k.silent and k.state='partial' partial,not k.silent and v.open waiting,
    not k.silent and not v.open and (v.wrong or v.dismissed or k.cleared_at is not null) judged,not k.silent and not v.open and v.wrong wrong
  from messages m join chats c on (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id) cross join bounds b
    left join message_checks k on (k.workspace_id,k.message_id)=(m.workspace_id,m.id)
    left join lateral (select coalesce(bool_or(state='open'),false) open,coalesce(bool_or(state in ('accepted','amended')),false) wrong,
      coalesce(bool_or(state='dismissed'),false) dismissed from reviews where workspace_id=$1 and message_id=m.id) v on true
  where m.direction='outgoing' and not m.automated and not m.imported and (m.state is null or m.state in ('sent','delivered','read'))
    and m.created_at>=b.start_at and m.created_at<b.end_at and ${by('m.actor')}
), rating as (
  select o.id::text id,o.conversation_id,coalesce(a.answered_at,o.settled_at) at,coalesce(a.staff_id,o.created_by) staff,a.score
  from outreach o join chats c on (o.workspace_id,o.conversation_id)=(c.workspace_id,c.id) cross join bounds b
    left join survey_answers a on (a.workspace_id,a.outreach_id)=(o.workspace_id,o.id)
  where o.workflow='survey' and o.state='sent' and o.settled_at>=b.start_at and o.settled_at<b.end_at
    and ${by('coalesce(a.staff_id,o.created_by)')}
)`;
