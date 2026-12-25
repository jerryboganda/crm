import { byMachine } from './trail.ts';

export const priorities = ['high', 'normal', 'low'] as const;
export type Priority = (typeof priorities)[number];
export type LeadReason =
  | 'waiting'
  | 'checkoutOpened'
  | 'linkSent'
  | 'offerSent'
  | 'askedPrice'
  | 'interested'
  | 'wroteToday'
  | 'wroteLately'
  | 'quiet';
export type Lead = {
  priority: Priority;
  /** Why the app put it there, strongest first. */
  reasons: LeadReason[];
  /** Someone's own decision, which stands until they take it back. */
  set_by: string | null;
  set_reason: string | null;
};

const buying =
  'price|cost|how much|pay|buy|purchase|enrol|register|book|subscribe|سعر|أسعار|اسعار|بكام|تكلف|ادفع|أدفع|الدفع|اشتر|أشتر|احجز|أحجز|اشترك|أشترك';

/** What each sign is worth. A half-finished checkout says more than any wording. */
const signs: [LeadReason, number, string][] = [
  ['checkoutOpened', 40, 'f.opened'],
  ['waiting', 30, 'c.waiting_since is not null'],
  ['linkSent', 20, 'f.link and not f.opened'],
  ['wroteToday', 20, "f.wrote>now()-interval '1 day'"],
  ['askedPrice', 15, 'f.asked'],
  ['offerSent', 15, 'f.offer and not f.link'],
  ['interested', 10, 'f.interested'],
  ['wroteLately', 10, "f.wrote<=now()-interval '1 day' and f.wrote>now()-interval '4 days'"],
  ['quiet', -15, "coalesce(f.wrote,'-infinity')<now()-interval '14 days'"],
];

/** Joins `lead` to conversation `c`: a score out of what is on record, with its reasons. No model takes part in it. */
export const leadOf = `cross join lateral (
  select (${signs.map(([, worth, test]) => `case when ${test} then ${worth} else 0 end`).join('+')})::int score,
    array_remove(array[${signs.map(([name, , test]) => `case when ${test} then '${name}' end`).join(',')}],null) reasons
  from (select
    exists (select 1 from opportunities p join quotes q on (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id)
      join orders o on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id) where (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id)
      and p.stage='Awaiting payment' and o.status='awaiting' and o.opened_at is not null) opened,
    exists (select 1 from opportunities p where (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id) and p.stage='Awaiting payment') link,
    exists (select 1 from opportunities p where (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id) and p.stage='Offer sent') offer,
    exists (select 1 from opportunities p where (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id) and p.stage='Interested') interested,
    exists (select 1 from messages m where (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id) and m.direction='incoming'
      and not ${byMachine('m')} and m.created_at>now()-interval '14 days' and m.text ~* '${buying}') asked,
    (select max(m.created_at) from messages m where (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id) and m.direction='incoming'
      and not ${byMachine('m')}) wrote
  ) f) lead`;

/** Chats that could still become a sale. Anyone waiting for an answer is always among them. */
export const isLead = `(c.waiting_since is not null or exists (select 1 from opportunities p
    where (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id) and p.stage in ('New','Interested','Offer sent','Awaiting payment'))
  or (c.resolved_at is null and not exists (select 1 from opportunities p where (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id))
    and c.last_message_at>now()-interval '30 days'))`;

export const priorityOf = `coalesce(c.priority,case when lead.score>=60 then 'high' when lead.score>=25 then 'normal' else 'low' end)`;
/** One number to sort by: the level first, then the score, then who wrote last. It stays exact as a double. */
export const rankOf = `(case ${priorityOf} when 'high' then 2000 when 'normal' then 1000 else 0 end+lead.score+100)::float8*1e10
  +floor(extract(epoch from coalesce(c.last_message_at,c.created_at)))::float8`;
export const leadJson = `json_build_object('priority',${priorityOf},'reasons',lead.reasons,'set_by',(select s.name from memberships s
  where (s.workspace_id,s.user_id)=(c.workspace_id,c.priority_by)),'set_reason',c.priority_reason)`;
