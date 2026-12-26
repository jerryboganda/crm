import { inScope } from './access.ts';
import { openSeconds, workingMinuteDeadline } from './calendar.mjs';
import type { Transaction } from './db.ts';
import { answers, closings, type Reach } from './handling.ts';
import { byMachine } from './trail.ts';
import type { EscalationPolicy } from './workspace.ts';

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
  ) part where ($3::timestamptz is null or part.since>=$3) and ($4::timestamptz is null or part.since<$4)
  order by c.id,part.since,part."open"`;

type Rules = { zone: string; policy: EscalationPolicy };
/** What the business worked with, oldest first. The last one holds today. */
async function rulesOf(tx: Transaction, workspace: string) {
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

/** `from` and `until` pick the waits that began in between. The caller has checked that this reader may see the chats. */
export async function waitsOf(
  tx: Transaction,
  workspace: string,
  { chats, from, until }: Reach,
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
  ]);
  if (!rows.length) return [];
  const rules = await rulesOf(tx, workspace);
  const groups = new Map<Rules, number[]>();
  rows.forEach((row, place) => {
    const rule = rules.find(({ until: ended }) => !ended || row.until < ended)!;
    const places = groups.get(rule);
    if (places) places.push(place);
    else groups.set(rule, [place]);
  });
  const working: number[] = [];
  const target: number[] = [];
  for (const [{ zone, policy }, places] of groups) {
    const spans = places.map((place): [number, number] => [
      rows[place].since.getTime(),
      rows[place].until.getTime(),
    ]);
    openSeconds(spans, zone, policy.hours, policy.holidays).forEach((seconds, index) => {
      working[places[index]] = seconds;
      target[places[index]] = policy.escalationMinutes;
    });
  }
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
    working: working[place],
    target: target[place],
    late: working[place] > target[place] * 60,
  }));
}
