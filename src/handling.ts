import { openUntil } from './calendar.mjs';
import type { Transaction } from './db.ts';
import { rulesOf, waitsOf, workingIn, type Reach, type Wait } from './waits.ts';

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
/**
 * The waits of `src/waits.ts`, split by who had the chat while the customer waited. $2 to $4 are the chat, the beginning
 * and the end of each wait, $5 and $6 the period that was asked for.
 */
const stretches = `select i.place::int-1 place,part.* from unnest($2::uuid[],$3::timestamptz[],$4::timestamptz[])
    with ordinality i(id,since,until,place)
  join conversations c on c.workspace_id=$1 and c.id=i.id cross join lateral (
    with log as (
      select l.* from conversation_transfers l where l.workspace_id=$1 and l.conversation_id=c.id
    ), hands as (
      select to_user holder,to_team team,true known,at since,lead(at,1,'infinity'::timestamptz) over (order by at) upto from log
      union all (select from_user,from_team,cause<>'carried_over','-infinity',at from log order by at limit 1)
      union all select c.assignee,c.team_id,true,'-infinity','infinity' where not exists (select 1 from log)
    )
    select h.known,h.holder,(select s.name from memberships s where s.workspace_id=$1 and s.user_id=h.holder) "name",h.team,
      greatest(i.since,h.since,$5) "from",least(i.until,h.upto,$6) "until" from hands h
  ) part where part."from"<part."until" order by i.place,part."from"`;

/** The caller has checked that this reader may see these chats. `waits` saves reading them again. */
export async function stretchesOf(
  tx: Transaction,
  workspace: string,
  reach: Reach,
  waits?: Wait[],
): Promise<Stretch[]> {
  const found = waits ?? (await waitsOf(tx, workspace, { ...reach, overlapping: true }));
  const { rows } = await tx.query<{
    place: number;
    known: boolean;
    holder: string | null;
    name: string | null;
    team: string | null;
    from: Date;
    until: Date;
  }>(stretches, [
    workspace,
    found.map(({ conversation }) => conversation),
    found.map(({ since }) => since),
    found.map(({ until }) => until),
    reach.from ?? null,
    reach.until ?? null,
  ]);
  // A chat that moved in the same millisecond as the wait began or ended was with nobody else.
  const parts = rows.filter(({ from, until }) => from.getTime() < until.getTime());
  const times = await workingIn(
    tx,
    workspace,
    parts.map(({ place, from, until }) => ({
      from: from.getTime(),
      until: until.getTime(),
      ended: Date.parse(found[place].until),
    })),
  );
  return parts.map(({ place, known, from, until, ...row }, index) => ({
    ...row,
    conversation: found[place].conversation,
    wait: found[place].since,
    open: found[place].open,
    kind: !known ? 'unknown' : row.holder ? 'held' : 'queue',
    from: from.toISOString(),
    until: until.toISOString(),
    elapsed: (until.getTime() - from.getTime()) / 1000,
    working: times[index].working,
  }));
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

/** Who has had this chat, and how long its customer waited with each of them. `waits` are those of this chat. */
export async function handlingIn(tx: Transaction, workspace: string, conversation: string, waits: Wait[]) {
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
  const all = await stretchesOf(tx, workspace, { chats: [conversation] }, waits);
  // Once somebody has written the answer, nothing is asked of anybody, though the wait ends only when it has left.
  const { rows: asked } = await tx.query(
    'select 1 from conversations where workspace_id=$1 and id=$2 and waiting_since is not null',
    [workspace, conversation],
  );
  const open = all.filter((one) => one.open && asked.length);
  const last = open.at(-1);
  const today = last && (await rulesOf(tx, workspace)).at(-1);
  return {
    transfers: found.slice(0, shown).map((line) => ({ ...line, at: line.at.toISOString() })),
    earlier: found.length > shown,
    /** How many times the customer has waited, with the present one. */
    waits: new Set(all.map(({ wait }) => wait)).size,
    all: sharesOf(all),
    /** The wait that is going on, or null when nobody waits. */
    now: today
      ? {
          ...sharesOf(open),
          since: last.wait,
          /** Whose time goes on running after this moment. Null is the shared queue. */
          running: last.holder,
          at: last.until,
          /** Until then opening time runs on as well. */
          openUntil: openUntil(last.until, today.zone, today.policy.hours, today.policy.holidays),
        }
      : null,
  };
}
export type Handling = Awaited<ReturnType<typeof handlingIn>>;
