import { z } from 'zod';
import { audit, inTurn, isColleague, membership, type Membership, worksInbox } from './access.ts';
import { asEvents, summarize } from './attendance-math.mjs';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { figuresOf, workIn } from './reports/work.ts';
import { freeUp } from './routing.ts';

const policySchema = z
  .object({
    shifts: z.boolean(),
    /** A pause in the use of the app up to this long still counts as active. */
    idleMinutes: z.number().int().min(1).max(60),
    /** Browsers slow down a hidden tab to about one sign of life a minute, so less than three would cry wolf. */
    silenceMinutes: z.number().int().min(3).max(60),
    /** An open shift is flagged after this many hours. */
    longestHours: z.number().int().min(4).max(24),
  })
  .strict();
export type AttendancePolicy = z.infer<typeof policySchema>;

const instant = z.iso.datetime({ offset: true });
const because = z.string().trim().min(1).max(500);
/** Nobody sends the time of a tap: each action happens when the server hears of it. */
export const attendanceActions = [
  z.object({ action: z.literal('start-shift') }).strict(),
  z.object({ action: z.literal('start-break') }).strict(),
  z.object({ action: z.literal('end-break') }).strict(),
  z.object({ action: z.literal('end-shift') }).strict(),
  z
    .object({
      action: z.literal('ask-correction'),
      shift: uuid,
      startedAt: instant,
      endedAt: instant,
      breaks: z.object({ from: instant, until: instant }).strict().array().max(20),
      reason: because,
    })
    .strict(),
  z
    .object({
      action: z.literal('decide-correction'),
      correction: uuid,
      approve: z.boolean(),
      reason: because,
    })
    .strict(),
  z.object({ action: z.literal('attendance-policy'), policy: policySchema }).strict(),
] as const;
type AttendanceAction = z.infer<(typeof attendanceActions)[number]>;
type Asked = Extract<AttendanceAction, { action: 'ask-correction' }>;
const handled = new Set<string>(attendanceActions.map(({ shape }) => shape.action.value));
export const isAttendanceAction = (action: { action: string }): action is AttendanceAction =>
  handled.has(action.action);

type Span = { from: string; until: string };
/** The times of a shift that a correction changes. Only a shift that was left open can hold a break without an end. */
export type ShiftTimes = {
  startedAt: string;
  endedAt: string | null;
  breaks: Span[];
  onBreakSince?: string | null;
};
type Row = {
  id: string;
  user_id: string;
  started_at: Date;
  ended_at: Date | null;
  breaks: Span[];
  on_break_since: Date | null;
  flagged_at: Date | null;
  connected_until: Date;
  disconnected_since: Date | null;
};
const columns =
  's.id,s.user_id,s.started_at,s.ended_at,s.breaks,s.on_break_since,s.flagged_at,s.connected_until,s.disconnected_since';
/** A shift that still runs. One that was left open for too long does not. */
const running = 's.ended_at is null and s.flagged_at is null';

type Kind =
  | 'signed_in'
  | 'signed_out'
  | 'shift_started'
  | 'shift_ended'
  | 'shift_flagged'
  | 'break_started'
  | 'break_ended'
  | 'busy'
  | 'available'
  | 'disconnected'
  | 'connected';

const iso = <T extends Date | null>(at: T) =>
  (at ? at.toISOString() : null) as T extends Date ? string : string | null;
const timesOf = (shift: Row) => ({
  startedAt: iso(shift.started_at),
  endedAt: iso(shift.ended_at),
  breaks: shift.breaks,
  onBreakSince: iso(shift.on_break_since),
});

/** The database's clock, which is the only one that attendance uses. */
const clock = async (tx: Transaction) =>
  iso((await tx.query<{ at: Date }>("select date_trunc('milliseconds',now()) at")).rows[0].at);

async function policyOf(tx: Transaction, workspace: string, hold = false) {
  const { rows } = await tx.query<{ attendance_policy: AttendancePolicy }>(
    `select attendance_policy from workspaces where id=$1 ${hold ? 'for share' : ''}`,
    [workspace],
  );
  return rows[0].attendance_policy;
}

/** Lets in the staff of a business that uses shifts. Support looks after customers, not after the people who work here. */
async function enter(tx: Transaction, workspace: string, actor: string, hold = true) {
  const member = await membership(tx, workspace, actor, hold);
  if (!worksInbox(member.role)) throw new ClientError(403, 'denied');
  const policy = await policyOf(tx, workspace, hold);
  if (!policy.shifts) throw new ClientError(409, 'shiftsOff');
  return { member, policy };
}
const dayMs = 86_400_000;
const leads = ({ role }: Pick<Membership, 'role'>) => role === 'owner' || role === 'manager';

const note = (
  tx: Transaction,
  workspace: string,
  person: string,
  shift: string | null,
  lines: { kind: Kind; at: string }[],
) =>
  tx.query(
    // A clock can give both lines of one tap the same moment, and the log would then turn them round.
    `insert into attendance_events (workspace_id,user_id,shift_id,kind,at,written_at)
     select $1,$2,$3,l.kind,l.at,clock_timestamp()+l.place*interval '1 microsecond'
     from rows from (jsonb_to_recordset($4::jsonb) as (kind text,at timestamptz)) with ordinality l(kind,at,place)`,
    [workspace, person, shift, JSON.stringify(lines)],
  );

/** Draws the open screens of these people again. `notice` also marks a tab that nobody is looking at. */
const tell = (tx: Transaction, workspace: string, people: string[], kind: 'shift' | 'notice' = 'shift') =>
  tx.query(
    `select pg_notify('crm_live',json_build_object('w',$1::text,'k',$2::text,'u',u)::text) from unnest($3::text[]) u`,
    [workspace, kind, [...new Set(people)]],
  );

/** Whatever changes the hours of one person happens one after the other, whoever does it and from which device. */
const oneByOne = (tx: Transaction, workspace: string, person: string) =>
  inTurn(tx, `shift ${workspace} ${person}`);

const openShift = async (tx: Transaction, workspace: string, person: string) =>
  (
    await tx.query<Row>(
      `select ${columns} from shifts s where s.workspace_id=$1 and s.user_id=$2 and ${running} for update`,
      [workspace, person],
    )
  ).rows[0];

/** The owners, and the managers this person works under. Nobody decides about their own hours or replies if one of these can. */
export const approvers = (
  person: string,
) => `select a.user_id from memberships a where a.user_id<>${person} and a.revoked_at is null
  and (a.role='owner' or (a.role='manager' and (a.scope='workspace' or exists (
    select 1 from team_members mine join team_members theirs on (theirs.workspace_id,theirs.team_id)=(mine.workspace_id,mine.team_id)
      join teams t on (t.workspace_id,t.id)=(mine.workspace_id,mine.team_id)
    where (mine.workspace_id,mine.user_id)=(a.workspace_id,a.user_id) and theirs.user_id=${person} and t.archived_at is null))))`;
const approversOf = async (tx: Transaction, workspace: string, person: string) =>
  (
    await tx.query<{ user_id: string }>(`${approvers('$2')} and a.workspace_id=$1`, [workspace, person])
  ).rows.map(({ user_id }) => user_id);

/** Signs of life closer together than this belong to one stretch of use. The business's idle limit joins the rest. */
const oneStretch = 150;

/** One of this person's screens was heard. A silence before it goes into the log with the moment it began. */
async function heard(
  tx: Transaction,
  workspace: string,
  shift: Row,
  policy: AttendancePolicy,
  at: string,
  used: boolean,
) {
  const last = shift.connected_until;
  const silent = Date.parse(at) - last.getTime() > policy.silenceMinutes * 60_000;
  if (shift.disconnected_since || silent)
    await note(tx, workspace, shift.user_id, shift.id, [
      ...(shift.disconnected_since ? [] : [{ kind: 'disconnected' as const, at: iso(last) }]),
      { kind: 'connected', at },
    ]);
  await tx.query(
    `update shifts set connected_until=greatest(connected_until,$3::timestamptz),disconnected_since=null
     where workspace_id=$1 and id=$2`,
    [workspace, shift.id, at],
  );
  if (!used || shift.on_break_since) return;
  const { rows } = await tx.query(
    `update activity_spans set until_at=greatest(until_at,$3::timestamptz) where workspace_id=$1 and id=(
       select id from activity_spans where workspace_id=$1 and shift_id=$2
         and until_at>=$3::timestamptz-make_interval(secs=>${oneStretch}) order by until_at desc limit 1)
     returning id`,
    [workspace, shift.id, at],
  );
  // A screen reports once a minute, so it speaks for the minute before it.
  if (!rows.length)
    await tx.query(
      `insert into activity_spans (workspace_id,shift_id,from_at,until_at)
       values ($1,$2,greatest($4::timestamptz,$3::timestamptz-interval '1 minute'),$3)`,
      [workspace, shift.id, at, iso(shift.started_at)],
    );
}

type Summary = ReturnType<typeof summarize>;
/** What each shift adds up to: its own times, with the lost connections and the use that were logged for it. */
async function summariesOf(
  tx: Transaction,
  workspace: string,
  shifts: Row[],
  policy: AttendancePolicy,
  now: string,
) {
  const ids = [workspace, shifts.map(({ id }) => id)];
  const { rows: events } = await tx.query<{ shift_id: string; kind: Kind; at: Date }>(
    `select shift_id,kind,at from attendance_events where workspace_id=$1 and shift_id=any($2::uuid[])
       and kind in ('disconnected','connected') order by at,written_at`,
    ids,
  );
  const { rows: use } = await tx.query<{ shift_id: string; from_at: Date; until_at: Date }>(
    `select shift_id,from_at,until_at from activity_spans where workspace_id=$1 and shift_id=any($2::uuid[])
     order by from_at`,
    ids,
  );
  return new Map<string, Summary>(
    shifts.map((shift) => [
      shift.id,
      summarize(
        [
          ...asEvents(timesOf(shift)),
          ...events
            .filter(({ shift_id }) => shift_id === shift.id)
            .map(({ kind, at }) => ({ kind, at: iso(at) })),
        ],
        use
          .filter(({ shift_id }) => shift_id === shift.id)
          .map(({ from_at, until_at }) => ({ from: iso(from_at), until: iso(until_at) })),
        // Nobody knows when a forgotten shift ended, so nothing is counted for it after the last sign of life.
        { idleMinutes: policy.idleMinutes, now: shift.flagged_at ? iso(shift.connected_until) : now },
      ),
    ]),
  );
}

export type Worked = Pick<
  Summary,
  'grossSeconds' | 'breakSeconds' | 'netSeconds' | 'disconnectedSeconds' | 'activeSeconds'
> & { shift: string; staff: string };
/** The shifts that began in between, of everyone or of these people, with what each comes to by now. Null without shifts. */
export async function shiftsIn(
  tx: Transaction,
  workspace: string,
  { from, until, people, shifts }: { from?: Date; until?: Date; people?: string[]; shifts?: string[] },
) {
  const policy = await policyOf(tx, workspace);
  const { rows } = await tx.query<Row>(
    `select ${columns} from shifts s where s.workspace_id=$1 and ($2::timestamptz is null or s.started_at>=$2)
       and ($3::timestamptz is null or s.started_at<$3) and ($4::text[] is null or s.user_id=any($4))
       and ($5::uuid[] is null or s.id=any($5)) order by s.started_at,s.id`,
    [workspace, from ?? null, until ?? null, people ?? null, shifts ?? null],
  );
  if (!policy.shifts && !rows.length) return null;
  const now = await clock(tx);
  const summaries = await summariesOf(tx, workspace, rows, policy, now);
  return rows.map((row) => {
    const summary = summaries.get(row.id)!;
    const { grossSeconds, breakSeconds, netSeconds, disconnectedSeconds, activeSeconds } = summary;
    return {
      shift: row.id,
      staff: row.user_id,
      from: row.started_at,
      until: row.ended_at ?? (row.flagged_at ? row.connected_until : new Date(now)),
      ended: !!row.ended_at,
      hours: { grossSeconds, breakSeconds, netSeconds, disconnectedSeconds, activeSeconds },
    };
  });
}

/** Keeps what the shift comes to, with the settings of this moment. A correction adds a row beside the first one. */
async function report(
  tx: Transaction,
  workspace: string,
  id: string,
  correction: string | null,
  now: string,
) {
  const { rows } = await tx.query<
    Row & { day: string; time_zone: string; attendance_policy: AttendancePolicy; escalation_policy: object }
  >(
    `select ${columns},(s.started_at at time zone w.time_zone)::date::text "day",w.time_zone,w.attendance_policy,w.escalation_policy
     from shifts s join workspaces w on w.id=s.workspace_id where s.id=$1`,
    [id],
  );
  const [shift] = rows;
  const summary = (await summariesOf(tx, workspace, [shift], shift.attendance_policy, now)).get(id)!;
  const { grossSeconds, breakSeconds, netSeconds, disconnectedSeconds, activeSeconds } = summary;
  const work = await workIn(tx, workspace, [
    { person: shift.user_id, from: new Date(summary.startedAt), until: new Date(summary.endedAt ?? now) },
  ]);
  const { rows: aims } = await tx.query<{ deals: number | null }>(
    `select deals from sales_targets where user_id=$1 and period='day' and starts_on<=$2::date
     order by starts_on desc,set_at desc limit 1`,
    [shift.user_id, shift.day],
  );
  const target = aims[0]?.deals ?? null;
  const hours = { grossSeconds, breakSeconds, netSeconds, disconnectedSeconds, activeSeconds };
  await tx.query(
    `insert into report_snapshots (workspace_id,kind,user_id,shift_id,correction_id,local_day,time_zone,starts_at,ends_at,config,rows,totals)
     values ($1,'shift',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      workspace,
      shift.user_id,
      id,
      correction,
      shift.day,
      shift.time_zone,
      summary.startedAt,
      summary.endedAt,
      {
        attendance: shift.attendance_policy,
        replies: shift.escalation_policy,
        targets: { everyone: null, people: target ? { [shift.user_id]: target } : {} },
      },
      JSON.stringify([
        ...summary.breaks.map((span) => ({ kind: 'break', ...span })),
        ...summary.disconnected.map((span) => ({ kind: 'disconnected', ...span })),
        { kind: 'work', ...work, hours: [{ shift: id, staff: shift.user_id, ...hours }] },
      ]),
      { ...hours, ...figuresOf(work, target) },
    ],
  );
}

async function endShift(tx: Transaction, workspace: string, shift: Row, at: string, by: string) {
  const since = iso(shift.on_break_since);
  await tx.query('update shifts set ended_at=$2,breaks=$3,on_break_since=null where id=$1', [
    shift.id,
    at,
    JSON.stringify(since ? [...shift.breaks, { from: since, until: at }] : shift.breaks),
  ]);
  await note(tx, workspace, shift.user_id, shift.id, [
    ...(since ? [{ kind: 'break_ended' as const, at }] : []),
    { kind: 'shift_ended', at },
  ]);
  await report(tx, workspace, shift.id, null, at);
  await audit(tx, workspace, by, 'shift.ended', shift.user_id);
  await tell(tx, workspace, [shift.user_id]);
}

/** Ends what still runs when somebody leaves the business, or for everyone when it stops using shifts. */
export async function endShifts(
  tx: Transaction,
  workspace: string,
  by: string,
  person: string | null = null,
) {
  const { rows } = await tx.query<Row>(
    `select ${columns} from shifts s where ${running} and ($1::text is null or s.user_id=$1) order by s.id for update`,
    [person],
  );
  if (!rows.length) return;
  const at = await clock(tx);
  for (const shift of rows) await endShift(tx, workspace, shift, at, by);
}

/** No end is invented: the shift stops counting as open, and waits for a correction. */
async function flagForgotten(
  tx: Transaction,
  workspace: string,
  policy: AttendancePolicy,
  person: string | null = null,
) {
  const { rows } = await tx.query<{ id: string; user_id: string }>(
    `update shifts s set flagged_at=now() where ${running} and ($1::text is null or s.user_id=$1)
       and s.started_at<=now()-make_interval(hours=>$2::int) returning s.id,s.user_id`,
    [person, policy.longestHours],
  );
  for (const { id, user_id } of rows) {
    await note(tx, workspace, user_id, id, [{ kind: 'shift_flagged', at: await clock(tx) }]);
    await audit(tx, workspace, 'system', 'shift.flagged', user_id);
    await tell(tx, workspace, [user_id, ...(await approversOf(tx, workspace, user_id))], 'notice');
  }
}

async function press(
  tx: Transaction,
  workspace: string,
  actor: string,
  policy: AttendancePolicy,
  action: 'start-shift' | 'start-break' | 'end-break' | 'end-shift',
): Promise<{ id: string } | null> {
  const at = await clock(tx);
  // Also before a break or an end, or somebody who comes back the next day would end yesterday's shift with today's time.
  await flagForgotten(tx, workspace, policy, actor);
  const shift = await openShift(tx, workspace, actor);
  if (action === 'start-shift') {
    // The second device to press it finds the shift that already runs.
    if (shift) return { id: shift.id };
    const { rows } = await tx.query<{ id: string }>(
      'insert into shifts (workspace_id,user_id,started_at,connected_until) values ($1,$2,$3,$3) returning id',
      [workspace, actor, at],
    );
    const [{ id }] = rows;
    // Somebody who was busy when they last went home would otherwise get no chat all day.
    const { rows: wasBusy } = await tx.query(
      'update memberships set away_since=null where workspace_id=$1 and user_id=$2 and away_since is not null returning 1',
      [workspace, actor],
    );
    await note(tx, workspace, actor, id, [
      { kind: 'shift_started', at },
      ...(wasBusy.length ? [{ kind: 'available' as const, at }] : []),
    ]);
    await audit(tx, workspace, actor, 'shift.started', actor);
    await tell(tx, workspace, [actor]);
    await freeUp(tx, workspace);
    return { id };
  }
  if (!shift) return null;
  await heard(tx, workspace, shift, policy, at, true);
  if (action === 'end-shift') {
    await endShift(tx, workspace, shift, at, actor);
    return { id: shift.id };
  }
  const starts = action === 'start-break';
  if (starts === !!shift.on_break_since) return { id: shift.id };
  await tx.query('update shifts set on_break_since=$2,breaks=$3 where id=$1', [
    shift.id,
    starts ? at : null,
    JSON.stringify(starts ? shift.breaks : [...shift.breaks, { from: iso(shift.on_break_since), until: at }]),
  ]);
  await note(tx, workspace, actor, shift.id, [{ kind: starts ? 'break_started' : 'break_ended', at }]);
  await audit(tx, workspace, actor, starts ? 'shift.break' : 'shift.returned', actor);
  await tell(tx, workspace, [actor]);
  if (!starts) await freeUp(tx, workspace);
  return { id: shift.id };
}

/** Reads the times somebody asked for, in order, and says what is wrong with them. */
function asked({ startedAt, endedAt, breaks }: Asked, now: string): ShiftTimes {
  const exact = (at: string) => new Date(at).toISOString();
  const times = {
    startedAt: exact(startedAt),
    endedAt: exact(endedAt),
    breaks: breaks
      .map(({ from, until }) => ({ from: exact(from), until: exact(until) }))
      .sort((a, b) => a.from.localeCompare(b.from)),
  };
  if (
    times.startedAt >= times.endedAt ||
    times.endedAt > now ||
    Date.parse(times.endedAt) - Date.parse(times.startedAt) > dayMs
  )
    throw new ClientError(400, 'shiftTimes');
  let free = times.startedAt;
  for (const { from, until } of times.breaks) {
    if (from < free || until <= from || until > times.endedAt) throw new ClientError(400, 'breakTimes');
    free = until;
  }
  return times;
}

/** Two shifts of one person at the same moment would count the same hours twice. */
async function requireFreeTime(tx: Transaction, person: string, shift: string, times: ShiftTimes) {
  const { rows } = await tx.query(
    `select 1 from shifts s where s.user_id=$1 and s.id<>$2 and s.started_at<$4::timestamptz
       and (s.ended_at>$3::timestamptz or ${running}) limit 1`,
    [person, shift, times.startedAt, times.endedAt],
  );
  if (rows.length) throw new ClientError(409, 'shiftsOverlap');
}

const logged = ({ startedAt, endedAt, breaks, onBreakSince }: ShiftTimes) => ({
  started: startedAt,
  ended: endedAt,
  breaks: [
    ...breaks.map(({ from, until }) => `${from}/${until}`),
    ...(onBreakSince ? [`${onBreakSince}/`] : []),
  ].join(' '),
});

async function askCorrection(tx: Transaction, workspace: string, actor: string, action: Asked) {
  const { rows } = await tx.query<Row>(
    `select ${columns} from shifts s where s.id=$1 and s.user_id=$2 for update`,
    [action.shift, actor],
  );
  const [shift] = rows;
  if (!shift) throw new ClientError(404, 'missing');
  if (!shift.ended_at && !shift.flagged_at) throw new ClientError(409, 'shiftOpen');
  const times = asked(action, await clock(tx));
  const before: ShiftTimes = timesOf(shift);
  if (JSON.stringify(logged(before)) === JSON.stringify(logged(times)))
    throw new ClientError(400, 'sameTimes');
  await requireFreeTime(tx, actor, shift.id, times);
  const { rows: added } = await tx.query<{ id: string }>(
    `insert into attendance_corrections (workspace_id,shift_id,requested_by,reason,before,after) values ($1,$2,$3,$4,$5,$6)
     on conflict (workspace_id,shift_id) where state='waiting' do nothing returning id`,
    [workspace, shift.id, actor, action.reason, before, times],
  );
  if (!added.length) throw new ClientError(409, 'correctionWaiting');
  await audit(tx, workspace, actor, 'shift.correction_asked', actor, {
    before: logged(before),
    after: logged(times),
    reason: action.reason,
  });
  await tell(tx, workspace, await approversOf(tx, workspace, actor), 'notice');
  return { id: added[0].id };
}

async function decideCorrection(
  tx: Transaction,
  workspace: string,
  member: Membership,
  actor: string,
  { correction, approve, reason }: Extract<AttendanceAction, { action: 'decide-correction' }>,
) {
  if (!leads(member)) throw new ClientError(403, 'denied');
  const { rows: asker } = await tx.query<{ requested_by: string }>(
    'select requested_by from attendance_corrections where workspace_id=$1 and id=$2',
    [workspace, correction],
  );
  if (!asker[0]) throw new ClientError(404, 'missing');
  // Two of one person's shifts could otherwise be corrected to the same hours by two people at once.
  await oneByOne(tx, workspace, asker[0].requested_by);
  const { rows } = await tx.query<{
    shift_id: string;
    user_id: string;
    state: string;
    before: ShiftTimes;
    after: ShiftTimes;
  }>(
    `select c.shift_id,s.user_id,c.state,c.before,c.after from attendance_corrections c
       join shifts s on (s.workspace_id,s.id)=(c.workspace_id,c.shift_id)
       join memberships m on (m.workspace_id,m.user_id)=(s.workspace_id,s.user_id)
     where c.id=$1 and ${isColleague('m')} for update of c,s`,
    [correction],
  );
  const [found] = rows;
  if (!found) throw new ClientError(404, 'missing');
  const own = found.user_id === actor;
  if (own && (await approversOf(tx, workspace, actor)).length) throw new ClientError(403, 'ownCorrection');
  if (found.state !== 'waiting') throw new ClientError(409, 'alreadyDecided');
  if (approve) await requireFreeTime(tx, found.user_id, found.shift_id, found.after);
  await tx.query(
    'update attendance_corrections set state=$2,decided_by=$3,decided_at=now(),decision_reason=$4 where id=$1',
    [correction, approve ? 'approved' : 'refused', actor, reason],
  );
  if (approve) {
    await tx.query('update shifts set started_at=$2,ended_at=$3,breaks=$4,on_break_since=null where id=$1', [
      found.shift_id,
      found.after.startedAt,
      found.after.endedAt,
      JSON.stringify(found.after.breaks),
    ]);
    await report(tx, workspace, found.shift_id, correction, await clock(tx));
  }
  await audit(tx, workspace, actor, approve ? 'shift.corrected' : 'shift.correction_refused', found.user_id, {
    before: logged(found.before),
    // Only a business with one person in charge gets here with their own hours, and the log says so.
    after: { ...logged(approve ? found.after : found.before), ...(own && { ownDecision: true }) },
    reason,
  });
  await tell(tx, workspace, [found.user_id], own ? 'shift' : 'notice');
  return { id: correction };
}

async function savePolicy(
  tx: Transaction,
  workspace: string,
  member: Membership,
  actor: string,
  policy: AttendancePolicy,
) {
  if (member.role !== 'owner') throw new ClientError(403, 'denied');
  const { rows } = await tx.query<{ attendance_policy: AttendancePolicy }>(
    'select attendance_policy from workspaces where id=$1 for no key update',
    [workspace],
  );
  await tx.query('update workspaces set attendance_policy=$2 where id=$1', [workspace, policy]);
  if (!policy.shifts) await endShifts(tx, workspace, actor);
  await freeUp(tx, workspace);
  await audit(tx, workspace, actor, 'workspace.attendance-policy', workspace, {
    before: rows[0].attendance_policy,
    after: policy,
  });
  return { id: workspace };
}

export async function actAttendance(actor: string, workspace: string, action: AttendanceAction) {
  const done = await scoped(
    actor,
    workspace,
    async (tx) => {
      if (action.action === 'attendance-policy')
        return savePolicy(tx, workspace, await membership(tx, workspace, actor), actor, action.policy);
      if (action.action === 'decide-correction') {
        const { member } = await enter(tx, workspace, actor);
        return decideCorrection(tx, workspace, member, actor, action);
      }
      await oneByOne(tx, workspace, actor);
      const { policy } = await enter(tx, workspace, actor);
      if (action.action === 'ask-correction') return askCorrection(tx, workspace, actor, action);
      return press(tx, workspace, actor, policy, action.action);
    },
    action.action,
  );
  // Said after the transaction, which may have flagged a forgotten shift, and that has to stay.
  if (!done) throw new ClientError(409, 'noShift');
  return done;
}

/** `input` says that a key, a pointer or the wheel moved since the last one. What was typed or opened is not sent. */
export const signOfLife = z.object({ input: z.boolean() }).strict();

/** Every open screen calls this once a minute. Outside a shift nothing is kept. */
export function beat(actor: string, workspace: string, { input }: z.infer<typeof signOfLife>) {
  return scoped(actor, workspace, async (tx) => {
    await oneByOne(tx, workspace, actor);
    const { policy } = await enter(tx, workspace, actor, false);
    const shift = await openShift(tx, workspace, actor);
    if (shift) await heard(tx, workspace, shift, policy, await clock(tx), input);
    return {};
  });
}

/** Writes that somebody became busy or available, where shifts are in use. */
export const noteState = (tx: Transaction, workspace: string, person: string, kind: 'busy' | 'available') =>
  tx.query(
    `insert into attendance_events (workspace_id,user_id,shift_id,kind)
     select w.id,$2,(select s.id from shifts s where s.user_id=$2 and ${running}),$3 from workspaces w
     where w.id=$1 and (w.attendance_policy->>'shifts')::boolean`,
    [workspace, person, kind],
  );

export type SignIn = { id: string; createdAt: Date };
const known = new Set<string>();
/** The first page a sign-in opens in a business writes it down, with the moment it happened. */
export async function noteSignIn(actor: string, workspace: string, session: SignIn) {
  // An older one was written down on its day, or belongs to a time before this business used shifts.
  if (Date.now() - session.createdAt.getTime() > dayMs) return;
  const key = `${workspace} ${session.id}`;
  if (known.has(key)) return;
  await scoped(actor, workspace, (tx) =>
    tx.query(
      `insert into attendance_events (workspace_id,user_id,shift_id,kind,at,sign_in)
       values ($1,$2,(select s.id from shifts s where s.user_id=$2 and ${running}),'signed_in',$3,md5($4)::uuid)
       on conflict do nothing`,
      [workspace, actor, session.createdAt, session.id],
    ),
  );
  // The database keeps it to one row. This only saves asking again for each page.
  if (known.size > 20_000) known.clear();
  known.add(key);
}

/** Only a person who presses Sign out signs out. A sign-in that runs out shows as a lost connection. */
export async function noteSignOut(actor: string, session: SignIn) {
  const { rows } = await scoped(actor, '', (tx) =>
    tx.query<{ id: string }>(
      `select w.id from memberships m join workspaces w on w.id=m.workspace_id
       where m.user_id=$1 and m.revoked_at is null and (w.attendance_policy->>'shifts')::boolean`,
      [actor],
    ),
  );
  for (const { id: workspace } of rows)
    await scoped(actor, workspace, async (tx) => {
      await oneByOne(tx, workspace, actor);
      // A sign-in from days ago was not written down, but what the person did here since then was.
      const { rows: used } = await tx.query(
        `select 1 from attendance_events where workspace_id=$1 and user_id=$2 and (sign_in=md5($3)::uuid
           or $4::timestamptz<now()-interval '1 day' and at>=$4) limit 1`,
        [workspace, actor, session.id, session.createdAt],
      );
      if (!used.length) return;
      const shift = await openShift(tx, workspace, actor);
      const at = await clock(tx);
      if (shift) await heard(tx, workspace, shift, await policyOf(tx, workspace), at, false);
      await tx.query(
        `insert into attendance_events (workspace_id,user_id,shift_id,kind,at,sign_in)
         values ($1,$2,$3,'signed_out',$4,md5($5)::uuid) on conflict do nothing`,
        [workspace, actor, shift?.id ?? null, at, session.id],
      );
    });
}

let nextRound = 0;
/** Flags shifts that were left open, and writes down when somebody on a shift went silent. */
export async function watchShifts(now = Date.now()) {
  if (now < nextRound) return;
  nextRound = now + 30_000;
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ workspace_id: string }>('select workspace_id from attendance_due()'),
  );
  for (const { workspace_id: workspace } of rows)
    await scoped('', workspace, async (tx) => {
      const policy = await policyOf(tx, workspace);
      await tx.query(
        `with silent as (update shifts s set disconnected_since=s.connected_until where ${running}
           and s.disconnected_since is null and s.connected_until<now()-make_interval(mins=>$2::int) returning s.id,s.user_id,s.connected_until)
         insert into attendance_events (workspace_id,user_id,shift_id,kind,at)
           select $1,user_id,id,'disconnected',connected_until from silent`,
        [workspace, policy.silenceMinutes],
      );
      await flagForgotten(tx, workspace, policy);
    });
}

/** What every screen needs: the shift of whoever looks, and what waits for them. Null where shifts are not used. */
export async function attendanceFor(tx: Transaction, member: Membership, actor: string) {
  if (!worksInbox(member.role)) return null;
  const policy = await policyOf(tx, member.id);
  if (!policy.shifts) return null;
  const { rows } = await tx.query<Row>(
    `select ${columns} from shifts s
     where s.workspace_id=$1 and s.user_id=$2 and ${running}`,
    [member.id, actor],
  );
  const waits = await tx.query<{ forgotten: string | null; toDecide: number; leftOpen: number }>(
    `select (select min(s.started_at) from shifts s where s.workspace_id=$3 and s.user_id=$1 and ${forgotten}) forgotten,
       (select count(*)::int from ${toDecide} where $2 and ${decidable}) "toDecide",
       (select count(*)::int from shifts s join memberships m on (m.workspace_id,m.user_id)=(s.workspace_id,s.user_id)
         where $2 and s.user_id<>$1 and m.revoked_at is null and ${isColleague('m')} and ${forgotten}) "leftOpen"`,
    [actor, leads(member), member.id],
  );
  return { shift: rows[0] ? { id: rows[0].id, ...timesOf(rows[0]) } : null, ...waits.rows[0] };
}
export type OwnShift = NonNullable<NonNullable<Awaited<ReturnType<typeof attendanceFor>>>['shift']>;

/** Left open, with nobody having said yet when it ended. */
const forgotten = `s.flagged_at is not null and s.ended_at is null and not exists (select 1 from attendance_corrections c
  where c.shift_id=s.id and c.state='waiting')`;
const toDecide = `attendance_corrections c join shifts s on (s.workspace_id,s.id)=(c.workspace_id,c.shift_id)
  join memberships m on (m.workspace_id,m.user_id)=(s.workspace_id,s.user_id)`;
/** Waits for the reader, who is `$1` and leads. Their own waits for them only when nobody else could decide it. */
const decidable = `c.state='waiting' and ${isColleague('m')}
  and (s.user_id<>$1 or not exists (${approvers('$1')} and a.workspace_id=s.workspace_id))`;

export type Correction = {
  id: string;
  shift_id: string;
  user_id: string;
  person: string;
  requested_at: string;
  reason: string;
  before: ShiftTimes;
  after: ShiftTimes;
  state: 'waiting' | 'approved' | 'refused';
  decided_by: string | null;
  decider: string | null;
  decided_at: string | null;
  decision_reason: string | null;
};
const correctionColumns = `c.id,c.shift_id,s.user_id,m.name person,c.requested_at,c.reason,c.before,c.after,c.state,c.decided_by,
  (select d.name from memberships d where (d.workspace_id,d.user_id)=(c.workspace_id,c.decided_by)) decider,c.decided_at,c.decision_reason`;

export type SavedReport = {
  id: string;
  shift_id: string;
  correction_id: string | null;
  starts_at: string;
  ends_at: string;
  time_zone: string;
  totals: Pick<
    Summary,
    'grossSeconds' | 'breakSeconds' | 'netSeconds' | 'disconnectedSeconds' | 'activeSeconds'
  >;
  created_at: string;
};
type ShiftView = {
  id: string;
  flaggedAt: string | null;
  summary: Summary;
  corrections: Correction[];
  /** The first is what clocking out saved. Each approved correction adds one, and none ever changes. */
  reports: SavedReport[];
};
const localDay = (at: string) =>
  `(${at} at time zone (select time_zone from workspaces where id=current_setting('crm.workspace')::uuid))::date::text`;

async function viewsOf(
  tx: Transaction,
  workspace: string,
  shifts: Row[],
  policy: AttendancePolicy,
  now: string,
) {
  const ids = [workspace, shifts.map(({ id }) => id)];
  const summaries = await summariesOf(tx, workspace, shifts, policy, now);
  const { rows: corrections } = await tx.query<Correction>(
    `select ${correctionColumns} from ${toDecide} where c.workspace_id=$1 and c.shift_id=any($2::uuid[]) order by c.requested_at`,
    ids,
  );
  const { rows: reports } = await tx.query<SavedReport>(
    `select id,shift_id,correction_id,starts_at,ends_at,time_zone,totals,created_at from report_snapshots
     where workspace_id=$1 and shift_id=any($2::uuid[]) order by created_at`,
    ids,
  );
  return new Map<string, ShiftView>(
    shifts.map(({ id, flagged_at }) => [
      id,
      {
        id,
        flaggedAt: iso(flagged_at),
        summary: summaries.get(id)!,
        corrections: corrections.filter(({ shift_id }) => shift_id === id),
        reports: reports.filter(({ shift_id }) => shift_id === id),
      },
    ]),
  );
}

export type AttendanceDay = {
  day: string;
  shifts: ShiftView[];
  /** Everything that was logged about this person that day, oldest first. */
  events: { kind: Kind; at: string }[];
};
const daysOnPage = 14;
export const attendanceQuery = z.object({
  person: z.string().min(1).max(100).optional(),
  cursor: z.iso.date().optional(),
});

/** One person's days, newest first. Everybody reads their own, and whoever leads them reads them too. */
export function readAttendance(
  actor: string,
  workspace: string,
  { person = actor, cursor }: z.infer<typeof attendanceQuery>,
) {
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { member, policy } = await enter(tx, workspace, actor, false);
      const { rows: found } = await tx.query<{ user_id: string; name: string }>(
        `select m.user_id,m.name from memberships m where m.workspace_id=$1 and m.user_id=$2
           and (m.user_id=$3 or ($4 and ${isColleague('m')}))`,
        [workspace, person, actor, leads(member)],
      );
      if (!found[0]) throw new ClientError(404, 'missing');
      // A shift belongs to the day it started, and so does all that happened in it.
      const logOf = `attendance_events e left join shifts s on (s.workspace_id,s.id)=(e.workspace_id,e.shift_id)`;
      const dayOf = localDay('coalesce(s.started_at,e.at)');
      const { rows: days } = await tx.query<{ day: string }>(
        `select "day" from (select distinct ${dayOf} "day" from ${logOf} where e.workspace_id=$3 and e.user_id=$1) d
         where $2::text is null or "day"<$2 order by "day" desc limit ${daysOnPage + 1}`,
        [person, cursor ?? null, workspace],
      );
      const shown = days.slice(0, daysOnPage).map(({ day }) => day);
      const { rows: events } = await tx.query<{ day: string; kind: Kind; at: string }>(
        `select ${dayOf} "day",e.kind,e.at from ${logOf}
         where e.workspace_id=$3 and e.user_id=$1 and ${dayOf}=any($2::text[]) order by e.at,e.written_at`,
        [person, shown, workspace],
      );
      const { rows: shifts } = await tx.query<Row & { day: string }>(
        `select ${columns},${localDay('s.started_at')} "day" from shifts s
         where s.workspace_id=$3 and s.user_id=$1 and ${localDay('s.started_at')}=any($2::text[]) order by s.started_at`,
        [person, shown, workspace],
      );
      const views = await viewsOf(tx, workspace, shifts, policy, await clock(tx));
      return {
        person: found[0],
        policy,
        rows: shown.map((day): AttendanceDay => ({
          day,
          shifts: shifts.filter((shift) => shift.day === day).map(({ id }) => views.get(id)!),
          events: events.filter((event) => event.day === day).map(({ kind, at }) => ({ kind, at })),
        })),
        next: days.length > daysOnPage ? shown[daysOnPage - 1] : null,
      };
    },
    'attendance.read',
  );
}
export type Attendance = Awaited<ReturnType<typeof readAttendance>>;

export type TeamMemberDay = {
  user_id: string;
  name: string;
  /** Where they are now, whatever day is shown. */
  state: 'available' | 'busy' | 'break' | 'disconnected' | 'off';
  shifts: ShiftView[];
};
export const teamQuery = z.object({ day: z.iso.date().optional() });

/** One day of everyone the reader leads, and what waits for a decision whatever its day. */
export function readTeamAttendance(
  actor: string,
  workspace: string,
  { day: wanted }: z.infer<typeof teamQuery>,
) {
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { member, policy } = await enter(tx, workspace, actor, false);
      if (!leads(member)) throw new ClientError(403, 'denied');
      const now = await clock(tx);
      const { rows: today } = await tx.query<{ day: string }>(`select ${localDay('now()')} "day"`);
      const day = wanted ?? today[0].day;
      const { rows: shifts } = await tx.query<Row>(
        `select ${columns} from shifts s join memberships m on (m.workspace_id,m.user_id)=(s.workspace_id,s.user_id)
         where ${isColleague('m')} and (${localDay('s.started_at')}=$1 or ($2 and ${running})) order by s.started_at`,
        [day, day === today[0].day],
      );
      const views = await viewsOf(tx, workspace, shifts, policy, now);
      const { rows: people } = await tx.query<Omit<TeamMemberDay, 'shifts'>>(
        `select m.user_id,m.name,case when s.id is null then 'off' when s.on_break_since is not null then 'break'
             when s.disconnected_since is not null or s.connected_until<now()-make_interval(mins=>$2::int) then 'disconnected'
             when m.away_since is not null then 'busy' else 'available' end state
         from memberships m left join shifts s on (s.workspace_id,s.user_id)=(m.workspace_id,m.user_id) and ${running}
         where m.workspace_id=$1 and ${isColleague('m')}
           and ((m.revoked_at is null and m.role<>'finance') or m.user_id=any($3::text[])) order by m.name,m.user_id`,
        [workspace, policy.silenceMinutes, shifts.map(({ user_id }) => user_id)],
      );
      const { rows: corrections } = await tx.query<Correction>(
        `select ${correctionColumns} from ${toDecide} where ${decidable} order by c.requested_at limit 100`,
        [actor],
      );
      const { rows: leftOpen } = await tx.query<{
        id: string;
        user_id: string;
        name: string;
        started_at: string;
      }>(
        `select s.id,s.user_id,m.name,s.started_at from shifts s
           join memberships m on (m.workspace_id,m.user_id)=(s.workspace_id,s.user_id)
         where m.revoked_at is null and ${isColleague('m')} and ${forgotten} order by s.started_at limit 100`,
      );
      return {
        day,
        today: today[0].day,
        policy,
        corrections,
        leftOpen,
        people: people.map((person): TeamMemberDay => ({
          ...person,
          shifts: shifts.filter(({ user_id }) => user_id === person.user_id).map(({ id }) => views.get(id)!),
        })),
      };
    },
    'attendance.read',
  );
}
export type TeamAttendance = Awaited<ReturnType<typeof readTeamAttendance>>;
