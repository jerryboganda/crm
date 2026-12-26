import { inScope } from './access.ts';
import { openSeconds, openUntil } from './calendar.mjs';
import type { Transaction } from './db.ts';

/** Why a chat moved. The first line of a chat from before this was kept is `carried_over`. */
export type Cause =
  | 'taken'
  | 'replied'
  | 'taken_over'
  | 'assigned'
  | 'handed_over'
  | 'returned'
  | 'routed'
  | 'overdue'
  | 'staff_left'
  /** The business named a team for what the customer writes about. */
  | 'topic'
  | 'team'
  /** The customer waited with somebody who was away for too long. */
  | 'holder_away'
  /** The agent let go of it, or got it back. */
  | 'agent'
  | 'carried_over';

/** Part of one wait during which nothing about who had the chat changed. */
export type Stretch = {
  conversation: string;
  /** When the customer began to wait. It names the wait, because one chat has one wait at a time. */
  wait: string;
  /** The customer is still waiting. */
  open: boolean;
  /** Nobody can say who had the chat before the log began. */
  kind: 'held' | 'queue' | 'unknown';
  holder: string | null;
  name: string | null;
  team: string | null;
  from: string;
  until: string;
  /** Seconds, and those of them inside opening hours. */
  elapsed: number;
  working: number;
};
export type Reach = {
  /** Left out, every chat that this reader may open. */
  chats?: string[];
  from?: Date;
  /** Left out, up to now. */
  until?: Date;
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

/**
 * Every wait, split by who had the chat while the customer waited. A wait begins with the first message that needs an
 * answer. A person's reply ends it, and so does closing the chat, unless a colleague opened it again without a reply in
 * between. That is the rule of `waiting_from()` in the database, which keeps the waits that are still open. A reply to
 * a closed chat also opens it, at the same moment, and brings no earlier wait back even when it fails to arrive.
 */
const stretches = (reach: string) => `with chats as materialized (
    select c.id,c.id::text subject,c.assignee,c.team_id,c.waiting_since from conversations c
      where c.workspace_id=$1 and ${reach}
      and ($3::timestamptz is null or c.waiting_since is not null or greatest(c.last_message_at,c.resolved_at)>=$3)
  )
  select c.id conversation,part.* from chats c cross join lateral (
    -- Worked out chat by chat. Joined for all of them at once, the planner takes the few rows it expects for a reason
    -- to compare every wait with every chat.
    with marks as (
      select m.created_at at,m.direction='outgoing' ends from messages m where m.workspace_id=$1 and m.conversation_id=c.id
        and ((${answers('m')}) or (m.direction='incoming' and not m.imported and m.needs_answer))
      union all select at,true from (${closings}) closed
    ), rounds as (
      select *,count(*) filter (where ends) over (order by at,ends rows unbounded preceding)-ends::int round from marks
    ), waits as (
      select min(at) filter (where not ends) began,least(max(at) filter (where ends),c.waiting_since) ended,false open
        from rounds group by round having bool_or(ends)
      union all select c.waiting_since,now(),true where c.waiting_since is not null
    ), log as (
      select l.* from conversation_transfers l where l.workspace_id=$1 and l.conversation_id=c.id
    ), hands as (
      select to_user holder,to_team team,true known,at since,lead(at,1,'infinity'::timestamptz) over (order by at) upto from log
      union all (select from_user,from_team,cause<>'carried_over','-infinity',at from log order by at limit 1)
      union all select c.assignee,c.team_id,true,'-infinity','infinity' where not exists (select 1 from log)
    )
    select w.began wait,w.open,h.known,h.holder,
      (select s.name from memberships s where s.workspace_id=$1 and s.user_id=h.holder) "name",h.team,
      greatest(w.began,h.since,$3) "from",least(w.ended,h.upto,$4) "until"
    from waits w join hands h on h.since<w.ended and h.upto>w.began
    where greatest(w.began,h.since,$3)<least(w.ended,h.upto,$4)
  ) part order by c.id,part.wait,part."from"`;

/** The caller has checked that this reader may see these chats. */
export async function stretchesOf(
  tx: Transaction,
  workspace: string,
  { chats, from, until }: Reach,
): Promise<Stretch[]> {
  const { rows } = await tx.query<{
    conversation: string;
    wait: Date;
    open: boolean;
    known: boolean;
    holder: string | null;
    name: string | null;
    team: string | null;
    from: Date;
    until: Date;
  }>(stretches(chats ? 'c.id=any($2::uuid[])' : `$2::uuid[] is null and ${inScope('c')}`), [
    workspace,
    chats ?? null,
    from ?? null,
    until ?? null,
  ]);
  const { zone, hours, holidays } = await openingOf(tx, workspace);
  const working = openSeconds(
    rows.map((row) => [row.from.getTime(), row.until.getTime()] as [number, number]),
    zone,
    hours,
    holidays,
  );
  return rows.map(({ known, wait, from: start, until: end, ...row }, place) => ({
    ...row,
    wait: wait.toISOString(),
    kind: !known ? 'unknown' : row.holder ? 'held' : 'queue',
    from: start.toISOString(),
    until: end.toISOString(),
    elapsed: (end.getTime() - start.getTime()) / 1000,
    working: working[place],
  }));
}

async function openingOf(tx: Transaction, workspace: string) {
  const { rows } = await tx.query<{
    zone: string;
    hours: { day: number; opens: string; closes: string }[];
    holidays: string[];
  }>(
    `select time_zone "zone",escalation_policy->'hours' hours,escalation_policy->'holidays' holidays
     from workspaces where id=$1`,
    [workspace],
  );
  return rows[0];
}

export type Time = { elapsed: number; working: number };
export type Shares = {
  queue: Time;
  unknown: Time;
  /** In the order in which each first had the chat. */
  people: ({ id: string; name: string } & Time)[];
};
/** How long the customers waited in the shared queue, and how long with each person. */
export function sharesOf(stretches: Stretch[]): Shares {
  const sum = (part: Stretch[]): Time => ({
    elapsed: part.reduce((total, { elapsed }) => total + elapsed, 0),
    working: part.reduce((total, { working }) => total + working, 0),
  });
  const kind = (wanted: Stretch['kind']) => sum(stretches.filter((one) => one.kind === wanted));
  const names = new Map(stretches.flatMap((one) => (one.holder ? [[one.holder, one.name ?? '']] : [])));
  return {
    queue: kind('queue'),
    unknown: kind('unknown'),
    people: [...names].map(([id, name]) => ({
      id,
      name,
      ...sum(stretches.filter(({ holder }) => holder === id)),
    })),
  };
}

export type Transfer = {
  id: string;
  at: string;
  cause: Cause;
  /** Null is the shared queue, or before the log began when the cause is `carried_over`. */
  from: string | null;
  to: string | null;
  /** Null when the team stayed the same. */
  team: { from: string | null; to: string | null } | null;
  /** Null for what the app decided by itself. */
  by: string | null;
  reason: string | null;
};
/** The newest lines are the ones people look for, so a chat that moved very often shows these. */
const shown = 50;

/** Who has had this chat, and how long its customer waited with each of them. */
export async function handlingIn(tx: Transaction, workspace: string, conversation: string) {
  const person = (column: string) =>
    `(select s.name from memberships s where s.workspace_id=l.workspace_id and s.user_id=l.${column})`;
  const team = (column: string) =>
    `(select t.name from teams t where t.workspace_id=l.workspace_id and t.id=l.${column})`;
  const { rows: found } = await tx.query<Omit<Transfer, 'at'> & { at: Date }>(
    `select l.id,l.at,l.cause,${person('from_user')} "from",${person('to_user')} "to",${person('by_user')} "by",
       case when l.cause<>'carried_over' and l.from_team is distinct from l.to_team
         then json_build_object('from',${team('from_team')},'to',${team('to_team')}) end team,
       (select nullif(m.text,'') from messages m where m.workspace_id=l.workspace_id and m.id=l.note_id) reason
     from conversation_transfers l where l.workspace_id=$1 and l.conversation_id=$2 order by l.at desc limit ${shown + 1}`,
    [workspace, conversation],
  );
  const all = await stretchesOf(tx, workspace, { chats: [conversation] });
  const open = all.filter((one) => one.open);
  const last = open.at(-1);
  const opening = last && (await openingOf(tx, workspace));
  return {
    transfers: found.slice(0, shown).map((line) => ({ ...line, at: line.at.toISOString() })),
    earlier: found.length > shown,
    /** How many times the customer has waited, with the present one. */
    waits: new Set(all.map(({ wait }) => wait)).size,
    all: sharesOf(all),
    /** The wait that is going on, or null when nobody waits. */
    now: opening
      ? {
          ...sharesOf(open),
          since: last.wait,
          /** Whose time goes on running after this moment. Null is the shared queue. */
          running: last.holder,
          at: last.until,
          /** Until then opening time runs on as well. */
          openUntil: openUntil(last.until, opening.zone, opening.hours, opening.holidays),
        }
      : null,
  };
}
export type Handling = Awaited<ReturnType<typeof handlingIn>>;
