import type { Transaction } from './db.ts';

/** Who or what sent a reply. A later agent that answers by itself is `ai`. Its drafts are sent by a person. */
export type SenderKind = 'person' | 'automation' | 'ai' | 'phone' | 'external';
/** One answer for every reader. A message planned by hand is its planner's, though it left by itself. */
export const senderKind = (message: string) => `case when ${message}.direction='incoming' then null
  when ${message}.by_ai then 'ai' when ${message}.actor is not null then 'person'
  when ${message}.sent_from='phone' then 'phone' when ${message}.automated then 'automation' else 'external' end`;

/**
 * True for what a person wrote, also when it was planned and left later. A text that a workflow sends by itself is
 * nobody's reply, and what the agent sends (`by_ai`) is the agent's.
 */
export const byPerson = (message: string) =>
  `(not ${message}.by_ai and (${message}.actor is not null or not ${message}.automated))`;

/** True for a message that a program wrote by itself, such as a note of absence. Its sender said nothing yet. */
export const byMachine = (message: string) => `coalesce(${message}.email ? 'auto',false)`;

export type HandedOver = {
  /** Null is the shared queue. */
  from: string | null;
  to: string | null;
  /** Null when the team stayed the same. A name is null when the chat was in no team. */
  team: { from: string | null; to: string | null } | null;
};
const personIn = (side: string) => `(select s.name from memberships s
  where s.workspace_id=a.workspace_id and s.user_id=a.detail->'${side}'->>'assignee')`;
const teamIn = (side: string) => `(select t.name from teams t
  where t.workspace_id=a.workspace_id and t.id::text=a.detail->'${side}'->>'team')`;
/** The names behind a logged change of owner. Null for other entries, and for those written before changes were kept. */
export const handedOver = `case when a.action like 'conversation.%' and a.detail->'after' ? 'assignee' then json_build_object(
  'from',${personIn('before')},'to',${personIn('after')},
  'team',case when a.detail->'after' ? 'team' then json_build_object('from',${teamIn('before')},'to',${teamIn('after')}) end) end`;

export type ThreadEvent = {
  id: string;
  at: string;
  kind:
    | 'taken'
    | 'takenOver'
    | 'given'
    | 'routed'
    | 'returned'
    /** Another team, same person. */
    | 'moved'
    /** Logged before anyone kept who had it. */
    | 'changed'
    | 'closed'
    | 'reopened'
    /** A deal of this chat was given to somebody else. The chat stayed where it was. */
    | 'dealGiven';
  /** Null for work that this service did by itself. */
  by: string | null;
  from: string | null;
  to: string | null;
  team: HandedOver['team'];
  /** Why a chat opened again when nobody here opened it, or why it left somebody who had it. */
  because: 'customerWrote' | 'staffWrote' | 'holderAway' | null;
  deal?: string;
};
type Row = Omit<ThreadEvent, 'kind' | 'from' | 'to' | 'team' | 'deal'> & {
  action: string;
  actor: string;
  had: string | null;
  has: string | null;
  hands: HandedOver | null;
  given: { deal: string; from: string | null; to: string } | null;
  next: string | null;
};
const ownerIn = (side: string) => `(select s.name from memberships s
  where s.workspace_id=a.workspace_id and s.user_id=a.detail->'${side}'->>'owner')`;

function kindOf({ action, actor, had, has, hands }: Row): ThreadEvent['kind'] {
  if (action === 'opportunity.owner') return 'dealGiven';
  if (action === 'conversation.resolved') return 'closed';
  if (action === 'conversation.reopened') return 'reopened';
  if (!hands) return action === 'conversation.taken' ? 'taken' : 'changed';
  if (had === has) return 'moved';
  if (!has) return 'returned';
  if (action === 'conversation.routed') return 'routed';
  return has !== actor ? 'given' : had ? 'takenOver' : 'taken';
}

/**
 * What happened to a chat after one of its messages and up to another, oldest first, under the message that came next.
 * What came after every message is under null.
 */
export async function eventsIn(
  tx: Transaction,
  workspace: string,
  conversation: string,
  after: string | null,
  upTo: string | null,
) {
  const { rows } = await tx.query<Row>(
    `select a.id,a.occurred_at at,a.action,a.actor,a.detail->>'reason' because,
       (select s.name from memberships s where s.workspace_id=a.workspace_id and s.user_id=a.actor) "by",
       a.detail->'before'->>'assignee' had,a.detail->'after'->>'assignee' has,${handedOver} hands,
       case when a.action='opportunity.owner' then (select json_build_object('deal',p.name,'from',${ownerIn('before')},'to',${ownerIn('after')})
         from opportunities p where p.workspace_id=a.workspace_id and p.id::text=a.subject) end given,
       (select m.id from messages m where m.workspace_id=$1 and m.conversation_id=$2::uuid and m.created_at>=a.occurred_at
         order by m.created_at,m.arrival limit 1) next
     from tenant_audit a where a.workspace_id=$1 and a.subject=any(array(select $2::text union all
         select p.id::text from opportunities p where p.workspace_id=$1 and p.conversation_id=$2::uuid))
       and (a.action in ('conversation.taken','conversation.assigned','conversation.routed','conversation.resolved','conversation.reopened')
         or (a.action='opportunity.owner' and a.detail->'after'->>'owner' is not null))
       and ($3::uuid is null or a.occurred_at>(select created_at from messages where workspace_id=$1 and id=$3))
       and ($4::uuid is null or a.occurred_at<=(select created_at from messages where workspace_id=$1 and id=$4))
     order by a.occurred_at desc,a.action desc limit 200`,
    [workspace, conversation, after, upTo],
  );
  const found = new Map<string | null, ThreadEvent[]>();
  for (const row of rows.reverse()) {
    const { id, at, by, because, hands, given, next } = row;
    const { from = null, to = null, team = null } = hands ?? { ...given, team: null };
    const event = {
      id,
      at,
      kind: kindOf(row),
      by,
      from,
      to,
      team,
      because,
      ...(given && { deal: given.deal }),
    };
    found.set(next, [...(found.get(next) ?? []), event]);
  }
  return found;
}

/**
 * Whether two chats are with one address, so that a yes to offers in one also holds in the other. A merged customer may
 * have two numbers on one channel, and a yes from one of them says nothing about the other.
 */
export const oneAddress = (
  one: string,
  other: string,
) => `case when ${one}.person_key is not null and ${other}.person_key is not null
    then ${one}.person_key=${other}.person_key else coalesce(${one}.source_person=${other}.source_person,true) end`;
