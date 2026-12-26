import { inScope, teamOf } from '../access.ts';
import { isAbout, openDeals, ownerOf, paidUnder } from '../deal-facts.ts';
import { tasksWith } from '../tasks.ts';
import { byMachine, byPerson } from '../trail.ts';
import { answers } from '../waits.ts';

/** A deal that had fewer days than this by the end of the report is marked, because it may yet be paid. */
const youngDays = 30;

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
const sells = (deal: string) => `($8::uuid is null or ${isAbout(deal, '$8')})`;

/** Everything a visit says that can name its campaign. */
export const keysOf = (visit: string) =>
  `(lower(${visit}.ad_campaign_id),lower(${visit}.campaign_ref),lower(${visit}.adset_id),lower(${visit}.ad_id),lower(${visit}.campaign))`;
/** The campaign a visit belongs to. An id settles it, and a matching name is only a likely link. */
export const campaignOf = (visit: string) => `select campaign_id,proof,key from campaign_keys
  where workspace_id=${visit}.workspace_id and family=touch_family(${visit}.source) and key in ${keysOf(visit)}
  order by coalesce(key=lower(${visit}.campaign),false),key limit 1`;
/** An advert that somebody paid for, by what a platform or a link says. What a customer remembers proves no click. */
export const isPaid = (visit: string) => `(${visit}.evidence<>'told' and touch_paid(${visit}.medium))`;
export const kindOf = (visit: string) => `touch_kind(${visit}.source,${visit}.medium,${visit}.evidence)`;
/** What to call a campaign. Without a name, the id that stands closest to the campaign. */
const nameIn = (visit: string) =>
  `coalesce(${visit}.campaign,${visit}.ad_campaign_id,${visit}.campaign_ref,${visit}.adset_id,${visit}.ad_id)`;
const visit = (
  where: string,
  order: string,
) => `select v.id touch_id,v.occurred_at,${kindOf('v')} journey,${isPaid('v')} paid,
    touch_family(v.source) family,${nameIn('v')} campaign_name,k.campaign_id,k.proof,
    ua.id ad_unit,coalesce(ua.parent_id,us.id) set_unit
  from touches v left join lateral (${campaignOf('v')}) k on true
    left join ad_units ua on (ua.workspace_id,ua.family,ua.level,ua.ref)=(v.workspace_id,touch_family(v.source),'ad',lower(v.ad_id))
    left join ad_units us on (us.workspace_id,us.family,us.level,us.ref)=(v.workspace_id,touch_family(v.source),'set',lower(v.adset_id))
  where ${where} order by ${order} limit 1`;
/** Every visit of the customer behind a sale, in whichever chat, that can have led to it. */
export const visitsBefore = (visit: string, contact: string, paidAt: string) => `${visit}.conversation_id in (
    select h.id from conversations h where h.workspace_id=${visit}.workspace_id and h.contact_id=${contact})
  and (${visit}.occurred_at<=${paidAt} or ${visit}.evidence='told')`;
const beforeSale = `v.workspace_id=o.workspace_id and ${visitsBefore('v', 'c.contact_id', 'o.settled_at')}`;
/** A visit that names no source is only used where there is none that does. */
const naming = `${kindOf('v')}='unknown'`;

/**
 * The rows of a table that belong to one row before them, looked up by index. Row security hides from the planner how
 * many rows a business has, so for a plain join it expects a handful and compares everything with everything.
 */
const each = (table: string, name: string, where: string) =>
  `cross join lateral (select * from ${table} ${name} where ${name}.workspace_id=$1 and ${where} offset 0) ${name}`;

/**
 * Every number in a report and every list behind it is read from these rows, so the two cannot disagree.
 * $1 workspace, $2 time zone, $3 and $4 the days, then the filters in the order of `factValues`.
 */
export const facts = `bounds as (
  select $3::date first_day,$4::date last_day,$3::date::timestamp at time zone $2 start_at,
    ($4::date+1)::timestamp at time zone $2 end_at,now() as_at
), scope as (
  -- A chat that waits for anyone is nobody's performance yet, so one team's supervisor does not answer for it.
  select c.workspace_id,c.id,c.contact_id,c.channel,c.assignee,c.assigned_at,c.waiting_since,c.imported from conversations c
  where c.workspace_id=$1 and ${inScope('c')} and ($5::text is null or c.channel=$5)
    and (current_setting('crm.scope',true)<>'teams' or c.assignee is not null or ${teamOf('c')} is not null)
    and ($6::text is null or c.team_id::text=$6 or ($6='none' and ${teamOf('c')} is null))
), chats as (
  select s.*,f.journey,f.campaign_id,f.campaign_name,f.family,f.ad_unit,f.set_unit,
    case when f.paid then f.occurred_at end ad_at
  from scope s left join lateral (
    ${visit('v.workspace_id=s.workspace_id and v.conversation_id=s.id', `${naming},v.occurred_at,v.id`)}) f on true
  where ${about('f.journey', 'f.campaign_id')}
    and ($8::uuid is null or exists (select 1 from opportunities d where (d.workspace_id,d.conversation_id)=(s.workspace_id,s.id) and ${sells('d')}))
), enquiry as (
  -- A reply from the business phone answers the customer, but nobody can say who wrote it, so it stays unattributed.
  select c.id::text id,c.id conversation_id,a.at,c.journey,c.campaign_id,c.family,c.ad_unit,c.set_unit,
    -- The first message carries the click. An advert that this customer opened later did not start the chat.
    coalesce(c.ad_at<=a.at+interval '1 hour',false) started,
    case when h.id is null then c.assignee else h.actor end staff
  -- Both looked up chat by chat. Joined as a whole, every message would be compared with every chat.
  from chats c cross join bounds b cross join lateral (
    select min(m.created_at) at from messages m where m.workspace_id=$1 and m.conversation_id=c.id
      and m.direction='incoming' and not m.imported and not ${byMachine('m')} and m.created_at<=now()) a
    left join lateral (
    select m.id,m.actor from messages m where m.workspace_id=$1 and m.conversation_id=c.id and ${answers('m')}
      and has_left(m.state) and m.created_at>=a.at order by m.created_at,m.id limit 1) h on true
  where a.at>=b.start_at and a.at<b.end_at
    and ${by('case when h.id is null then c.assignee else h.actor end')}
), waiting as (
  select c.id::text id,c.id conversation_id,c.waiting_since at,c.assignee staff from chats c
  where c.waiting_since is not null and ${by('c.assignee')}
), deal as (
  -- A deal that was given to nobody belongs to whoever holds the chat, or nobody would answer for losing it.
  select p.id::text id,p.conversation_id,p.id deal_id,p.name label,p.created_at at,${owner} staff,
    c.journey,c.campaign_id,c.ad_unit,c.set_unit,
    -- As for a sale: a paid click in any chat of the customer, not too old. One after the deal proved real did not bring it.
    exists (select 1 from touches v where v.workspace_id=p.workspace_id and ${isPaid('v')}
      and ${visitsBefore('v', 'c.contact_id', "p.qualified_at+interval '1 hour'")}
      and v.occurred_at>p.qualified_at-make_interval(days=>w.attribution_days)) by_ad,
    p.excluded_as,p.qualified_at is not null and p.excluded_as is null qualified,
    p.excluded_as is null and p.created_at+interval '${youngDays * 24} hours'>least(b.as_at,b.end_at) provisional,
    p.qualified_at is not null and p.excluded_as is null and exists (select 1 from quotes q join orders o on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
      where (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id) and o.settled_at>=p.created_at
        and o.settled_at<b.end_at and o.settled_at<=b.as_at) converted
  from chats c cross join bounds b join workspaces w on w.id=c.workspace_id
    ${each('opportunities', 'p', 'p.conversation_id=c.id')}
  where p.created_at>=b.start_at and p.created_at<b.end_at and p.created_at<=b.as_at and not c.imported
    and ${by(owner)} and ${sells('p')}
), standing as (
  -- Open deals as they stand now, whatever days were asked for: a deal stalls over weeks that nobody picks.
  select p.id::text id,p.conversation_id,p.id deal_id,p.name label,p.stage_changed_at at,${owner} staff,p.stage,p.stage_id,
    ${ageOf('p.stage_changed_at')} age,not exists (select 1 from tasks t
      where (t.workspace_id,t.opportunity_id)=(p.workspace_id,p.id) and t.status='scheduled') idle
  from chats c ${each('opportunities', 'p', 'p.conversation_id=c.id')}
  where p.stage in ${openDeals} and p.excluded_as is null and ${by(owner)} and ${sells('p')}
), sale as (
  select o.ref id,p.conversation_id,c.contact_id,p.id deal_id,q.name label,o.settled_at at,o.owner_id staff,${paidUnder('o')} reference,q.amount,o.refunded,q.currency,
    q.kind,o.origin,coalesce(o.provider_ref like 'manual:%',false) paid_by_hand,credit.*,credit.verdict='ad' advertised,hand.choice is not null by_hand,
    coalesce(came.journey,'unknown') first_source,coalesce(final.journey,'unknown') last_source,
    came.touch_id first_touch,final.touch_id last_touch,case when hand.choice is null then paid.touch_id end credited_touch,
    exists (select 1 from orders e join quotes eq on (eq.workspace_id,eq.id)=(e.workspace_id,e.quote_id)
      join opportunities ep on (ep.workspace_id,ep.id)=(eq.workspace_id,eq.opportunity_id)
      join conversations ec on (ec.workspace_id,ec.id)=(ep.workspace_id,ep.conversation_id)
      where e.workspace_id=$1 and ec.contact_id=c.contact_id and (e.settled_at,e.ref)<(o.settled_at,o.ref)) repeat,
    r.rate::float8 rate,
    coalesce(credit.campaign_id::text,'name:'||credit.family||':'||lower(coalesce(credit.campaign_name,''))) campaign_key
  from scope c cross join bounds b join workspaces w on w.id=c.workspace_id
    ${each('opportunities', 'p', 'p.conversation_id=c.id')}
    ${each('quotes', 'q', 'q.opportunity_id=p.id')}
    ${each('orders', 'o', 'o.quote_id=q.id')}
    left join lateral (${visit(
      `${beforeSale} and ${isPaid('v')} and v.occurred_at>o.settled_at-make_interval(days=>w.attribution_days)`,
      'v.occurred_at desc,v.id',
    )}) paid on true
    left join lateral (${visit(beforeSale, `${naming},v.occurred_at,v.id`)}) came on true
    left join lateral (${visit(beforeSale, `${naming},v.occurred_at desc,v.id`)}) final on true
    -- What a person decided last stands above what the visits say, until somebody takes it back.
    left join lateral (select * from (select s.choice,s.campaign_id,g.family,g.name from order_sources s
        left join campaigns g on (g.workspace_id,g.id)=(s.workspace_id,s.campaign_id)
        where (s.workspace_id,s.ref)=(o.workspace_id,o.ref) order by s.decided_at desc,s.id limit 1) newest
      where choice<>'automatic') hand on true
    cross join lateral (
      select 'ad' verdict,touch_kind(hand.family,'ad','link') journey,hand.family,hand.campaign_id,hand.name campaign_name,'person' proof,
          null::uuid ad_unit,null::uuid set_unit
        where hand.choice='campaign'
      union all select hand.choice,hand.choice,null,null,null,null,null,null where hand.choice in ('organic','unknown')
      union all select 'ad',paid.journey,paid.family,paid.campaign_id,paid.campaign_name,paid.proof,paid.ad_unit,paid.set_unit
        where hand.choice is null and paid.touch_id is not null
      union all select case when exists (select 1 from touches v where ${beforeSale} and ${isPaid('v')}) then 'late'
          when came.journey='organic' then 'organic'
          -- An address without a tag does not say how somebody found it.
          when coalesce(came.journey,'unknown') in ('unknown','direct') then 'unknown' else 'other' end,
        came.journey,came.family,came.campaign_id,came.campaign_name,came.proof,came.ad_unit,came.set_unit
        where hand.choice is null and paid.touch_id is null
    ) credit
    left join lateral (select case when q.currency=w.currency then 1 else (select x.rate from fx_rates x where x.workspace_id=$1
      and x.home=w.currency and x.currency=q.currency and x.day<=(o.settled_at at time zone $2)::date order by x.day desc limit 1) end rate) r on true
  where o.settled_at>=b.start_at and o.settled_at<b.end_at and o.settled_at<=b.as_at and ${by('o.owner_id')}
    and ${about('credit.journey', 'credit.campaign_id')}
    and ($8::uuid is null or exists (select 1 from quote_lines l where (l.workspace_id,l.quote_id)=(q.workspace_id,q.id) and l.product_id=$8))
), task as (
  select t.id::text id,c.id conversation_id,p.id deal_id,left(t.note,300)||coalesce(' · '||p.name,'') label,t.due_at at,t.owner_id staff,t.status
  from ${tasksWith('p', 'c', 'chats')}
  where t.status<>'cancelled' and ${by('t.owner_id')} and ${sells('p')}
), lost as (
  select l.id::text id,p.conversation_id,p.id deal_id,p.name label,l.lost_at at,l.owner_id staff,l.reason,
    l.reopened_at is not null reopened,l.recovered_order_ref recovered,f.journey,l.stage_id,z.kind stage,
    -- What the last offer was for, or what staff chose. An item only the website knows has a name and no id.
    coalesce(i.items,case when y.id is not null then jsonb_build_array(jsonb_build_object('item',y.id,'product',y.name)) end,'[]') items,
    coalesce(f.campaign_id::text,'name:'||lower(f.campaign_name)) campaign_key,coalesce(g.name,f.campaign_name) campaign
  from scope c cross join bounds b
    ${each('opportunities', 'p', 'p.conversation_id=c.id')}
    ${each('opportunity_losses', 'l', 'l.opportunity_id=p.id')}
    -- The visit that this deal came with. A second deal in the chat can have another one.
    left join lateral (${visit(
      `v.workspace_id=p.workspace_id and v.conversation_id=p.conversation_id and (p.source_touch_id is null or v.id=p.source_touch_id)`,
      `${naming},v.occurred_at,v.id`,
    )}) f on true
    left join sales_stages z on (z.workspace_id,z.id)=(l.workspace_id,l.stage_id)
    left join products y on (y.workspace_id,y.id)=(l.workspace_id,l.product_id)
    left join campaigns g on (g.workspace_id,g.id)=(p.workspace_id,f.campaign_id)
    left join lateral (select jsonb_agg(jsonb_build_object('item',x.item,'product',x.product) order by x.place) items from (
      select coalesce(ln.product_id::text,'name:'||ln.name) item,max(coalesce(pr.name,ln.name)) product,min(ln.position) place
      from quote_lines ln left join products pr on (pr.workspace_id,pr.id)=(ln.workspace_id,ln.product_id)
      where ln.workspace_id=p.workspace_id and ln.quote_id=(select q.id from quotes q
        where (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id)
          and exists (select 1 from quote_lines any_line where (any_line.workspace_id,any_line.quote_id)=(q.workspace_id,q.id))
        order by q.created_at desc,q.id limit 1)
      group by 1) x) i on true
  where l.lost_at>=b.start_at and l.lost_at<b.end_at and ${by('l.owner_id')}
    and ${about('f.journey', 'f.campaign_id')}
    -- Only what it stands under below. An item of an earlier offer would ask for a deal and then not show it.
    and ($8::uuid is null or case when i.items is null then y.id=$8
      else exists (select 1 from jsonb_array_elements(i.items) one where one->>'item'=$8::text) end)
), reply as (
  select m.id::text id,m.conversation_id,m.created_at at,m.actor staff,m.text label,not k.silent and k.state='done' checked,
    not k.silent and k.state='partial' partial,not k.silent and v.open waiting,
    not k.silent and not v.open and (v.wrong or v.dismissed or k.cleared_at is not null) judged,not k.silent and not v.open and v.wrong wrong
  from messages m join chats c on (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id) cross join bounds b
    left join message_checks k on (k.workspace_id,k.message_id)=(m.workspace_id,m.id)
    left join lateral (select coalesce(bool_or(state='open'),false) open,coalesce(bool_or(state in ('accepted','amended')),false) wrong,
      coalesce(bool_or(state='dismissed'),false) dismissed from reviews where workspace_id=$1 and message_id=m.id) v on true
  where m.direction='outgoing' and ${byPerson('m')} and not m.imported and (m.state is null or m.state in ('sent','delivered','read'))
    and m.created_at>=b.start_at and m.created_at<b.end_at and ${by('m.actor')}
), rating as (
  select o.id::text id,o.conversation_id,coalesce(a.answered_at,o.settled_at) at,coalesce(a.staff_id,o.created_by) staff,a.score
  from outreach o join chats c on (o.workspace_id,o.conversation_id)=(c.workspace_id,c.id) cross join bounds b
    left join survey_answers a on (a.workspace_id,a.outreach_id)=(o.workspace_id,o.id)
  where o.workflow='survey' and o.state='sent' and o.settled_at>=b.start_at and o.settled_at<b.end_at
    and ${by('coalesce(a.staff_id,o.created_by)')}
)`;
