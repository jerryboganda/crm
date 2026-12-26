import { inCase } from './case-hold.ts';
import { claimed } from './claims.ts';

export const reasons = ['person', 'claim', 'case', 'new'] as const;
/** Why a chat stands in the inbox: the customer asked for a person, says they paid, has an open case or is new. */
export type Reason = (typeof reasons)[number];

/** Words of a customer who wants a person, not a machine. The spelling follows how people type on a phone. */
const person =
  '(real|actual|live) (person|human|agent)|(speak|talk|chat) (to|with) (a |an |the |your )?(someone|somebody|person|human|agent|manager|representative)|customer service' +
  '|(اكلم|أكلم|اتكلم مع|أتكلم مع|التحدث مع|اتحدث مع|أتحدث مع|التكلم مع|كلمني) ?(حد|شخص|موظف|انسان|إنسان|مدير|احد|أحد|المدير)|خدمة العملاء';

/** The reasons for chat `c`, strongest first. */
export const reasonsOf = `array_remove(array[
  case when c.waiting_since is not null and exists (select 1 from messages m
    where (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id) and m.direction='incoming' and m.needs_answer
      and m.created_at>=c.waiting_since and m.text ~* '${person}') then 'person' end,
  case when exists (select 1 from opportunities p join quotes q on (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id)
    join orders o on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
    where (p.workspace_id,p.conversation_id)=(c.workspace_id,c.id) and ${claimed('o.ref')}) then 'claim' end,
  case when ${inCase('c.contact_id')} then 'case' end,
  case when c.waiting_since is not null and c.first_reply_at is null and not exists (select 1 from conversations other
    where (other.workspace_id,other.contact_id)=(c.workspace_id,c.contact_id) and other.id<>c.id) then 'new' end],null)`;

/**
 * One number to sort chats by, highest first: whoever has waited longest, then the others by who wrote last. The two
 * never mix, because a wait counts down from a number no clock reaches. The index of migration 105 has the same words.
 */
export const urgencyOf = `(case when c.waiting_since is not null
  then 10000000000-extract(epoch from c.waiting_since at time zone 'UTC')
  else extract(epoch from coalesce(c.last_message_at,c.created_at) at time zone 'UTC') end)::float8`;
