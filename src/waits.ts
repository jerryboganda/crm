import { inScope } from './access.ts';
import { openSeconds, workingMinuteDeadline } from './calendar.mjs';
import type { Transaction } from './db.ts';
import { byMachine } from './trail.ts';
import type { EscalationPolicy } from './workspace.ts';

export type Reach = {
  /** Left out, every chat that this reader may open. */
  chats?: string[];
  from?: Date;
  /** Left out, up to now. */
  until?: Date;
  /** Also the waits that began before `from` and went on into it. */
  overlapping?: boolean;
};

/** What a person wrote to the customer, unless it is known to have failed. */
export const answers = (message: string) => `${message}.direction='outgoing' and not ${message}.automated
  and not ${message}.by_ai and not ${message}.imported and ${message}.state is distinct from 'failed'`;

/**
 * The moments at which somebody closed chat `c`, which end a wait without a reply. One that a colleague opened again,
 * with no reply in between, does not count. `c.subject` is the id as text and $1 the business.
 */
export const closings = `select a.occurred_at at from tenant_audit a
        where a.workspace_id=$1 and a.subject=c.subject and a.action='conversation.resolved'
        and not exists (select 1 from tenant_audit r where r.workspace_id=$1 and r.subject=c.subject
          and r.action='conversation.reopened' and r.detail->>'reason' is null and r.occurred_at>a.occurred_at
          and not exists (select 1 from messages m where m.workspace_id=$1 and m.conversation_id=c.id
            and (${answers('m')} and m.created_at>a.occurred_at and m.created_at<=r.occurred_at
              or m.direction='outgoing' and m.created_at=r.occurred_at)))`;

/** One time that a customer waited for a person. */
export type Wait = {
  conversation: string;
  /** The first message that needed an answer and had none, or the moment a person was asked for. */
  since: string;
  /** When the reply left, or when the chat was closed. The present moment for a wait that goes on. */
  until: string;
  open: boolean;
  /** Null while nobody has answered, and when the chat was closed without a reply. */
  reply: string | null;
  /** Null for a reply from the business phone, which names nobody. */
  by: string | null;
  name: string | null;
  /** No person had answered a wait of this chat before. */
  first: boolean;
  /** The customer had written before anything needed a person. Only `elapsed` holds that time. */
  asked: boolean;
  /**
   * Seconds. The first wait counts from the first thing the customer wrote, also when that needed no person yet.
   * Working seconds always count from `since`.
   */
  elapsed: number;
  working: number;
  /** The working minutes that were allowed when it ended. */
  target: number;
  late: boolean;
};

/**
 * Every wait of these chats. It ends with the first reply by a person that really left. Replies count in the order in
 * which they were written, so a message that crosses a reply on its way begins a wait of its own. The database keeps
 * the waits that go on, in `inbox_escalations`, by the same rule.
 */
const waits = (reach: string) => `with chats as materialized (
    select c.id,c.id::text subject,e.waiting_since from conversations c
      -- Looked up for each chat. As a join it could read every waiting chat of the business again for each one.
      cross join lateral (select (select i.waiting_since from inbox_escalations i
        where (i.workspace_id,i.conversation_id)=(c.workspace_id,c.id)) waiting_since) e
      where c.workspace_id=$1 and ${reach}
      and ($3::timestamptz is null or e.waiting_since is not null or greatest(c.last_message_at,c.resolved_at)>=$3)
  )
  select c.id conversation,part.*,(select s.name from memberships s where (s.workspace_id,s.user_id)=($1,part."by")) "name"
  from chats c cross join lateral (
    -- Worked out chat by chat, as in src/handling.ts.
    with marks as (
      select m.created_at at,m.direction='outgoing' ends,m.direction='incoming' and m.needs_answer asks,
          m.id,m.actor,greatest(m.created_at,m.attempted_at,m.resent_at) gone
        from messages m where m.workspace_id=$1 and m.conversation_id=c.id
        and ((${answers('m')} and has_left(m.state)) or (m.direction='incoming' and not m.imported and not ${byMachine('m')}))
      union all select at,true,false,null,null,at from (${closings}) closed
    ), rounds as (
      select *,count(*) filter (where ends) over (order by at,ends rows unbounded preceding)-ends::int round from marks
    ), found as (
      select min(at) filter (where asks) since,min(at) filter (where not ends) began,max(gone) filter (where ends) until,
          (array_agg(id) filter (where ends))[1] reply,max(actor) filter (where ends) "by",not bool_or(ends) "open"
        from rounds group by round
    ), kept as (
      select since,began,until,reply,"by",false "open" from found where not "open" and since is not null
      union all select c.waiting_since,least(c.waiting_since,(select began from found where "open")),now(),null,null,true
        where c.waiting_since is not null
    )
    select *,coalesce(count(reply) over (order by since,"open" rows between unbounded preceding and 1 preceding),0)=0 "first" from kept
  ) part where ($3::timestamptz is null or part.since>=$3 or $5 and part.until>$3) and ($4::timestamptz is null or part.since<$4)
  order by c.id,part.since,part."open"`;

type Rules = { zone: string; policy: EscalationPolicy };
/** What the business worked with, oldest first. The last one holds today. */
export async function rulesOf(tx: Transaction, workspace: string) {
  const { rows } = await tx.query<Rules & { until: Date | null }>(
    `select until,time_zone "zone",policy from reply_policies where workspace_id=$1
     union all select null,time_zone,escalation_policy from workspaces where id=$1 order by until nulls last`,
    [workspace],
  );
  return rows;
}

/** By when a wait that goes on needs its answer, with the settings of today. */
export async function dueFor(tx: Transaction, workspace: string, since: string) {
  const { zone, policy } = (await rulesOf(tx, workspace)).at(-1)!;
  return workingMinuteDeadline(since, zone, policy.hours, policy.holidays, policy.escalationMinutes);
}

/** A piece of a wait, in milliseconds, and the moment at which the whole wait ended. */
type Piece = { from: number; until: number; ended: number };
/**
 * The working seconds of each piece, and the target in minutes. The settings that held when the whole wait ended judge
 * every piece of it, so the pieces of one wait add up to the wait.
 */
export async function workingIn(tx: Transaction, workspace: string, pieces: Piece[]) {
  const times: { working: number; target: number }[] = [];
  if (!pieces.length) return times;
  const rules = await rulesOf(tx, workspace);
  const groups = new Map<(typeof rules)[number], number[]>();
  pieces.forEach(({ ended }, place) => {
    const rule = rules.find(({ until }) => !until || ended < until.getTime())!;
    const places = groups.get(rule);
    if (places) places.push(place);
    else groups.set(rule, [place]);
  });
  for (const [{ zone, policy }, places] of groups) {
    const spans = places.map((place): [number, number] => [pieces[place].from, pieces[place].until]);
    openSeconds(spans, zone, policy.hours, policy.holidays).forEach((working, index) => {
      times[places[index]] = { working, target: policy.escalationMinutes };
    });
  }
  return times;
}

/** `from` and `until` pick the waits that began in between. The caller has checked that this reader may see the chats. */
export async function waitsOf(
  tx: Transaction,
  workspace: string,
  { chats, from, until, overlapping = false }: Reach,
): Promise<Wait[]> {
  const { rows } = await tx.query<{
    conversation: string;
    since: Date;
    began: Date;
    until: Date;
    open: boolean;
    reply: string | null;
    by: string | null;
    name: string | null;
    first: boolean;
  }>(waits(chats ? 'c.id=any($2::uuid[])' : `$2::uuid[] is null and ${inScope('c')}`), [
    workspace,
    chats ?? null,
    from ?? null,
    until ?? null,
    overlapping,
  ]);
  const times = await workingIn(
    tx,
    workspace,
    rows.map(({ since, until }) => ({
      from: since.getTime(),
      until: until.getTime(),
      ended: until.getTime(),
    })),
  );
  return rows.map(({ began, since, until: ended, ...row }, place) => ({
    conversation: row.conversation,
    since: since.toISOString(),
    until: ended.toISOString(),
    open: row.open,
    reply: row.reply,
    by: row.by,
    name: row.name,
    first: row.first,
    asked: row.first && began < since,
    elapsed: (ended.getTime() - (row.first ? began : since).getTime()) / 1000,
    ...times[place],
    late: times[place].working > times[place].target * 60,
  }));
}
