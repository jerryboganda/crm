import { z } from 'zod';
import { type AttendancePolicy, shiftsIn, type Worked } from '../attendance.ts';
import { day } from '../commission.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { businessDay } from '../targets.ts';
import { seen } from '../views.ts';
import {
  type Aims,
  aimsOf,
  boundsOf,
  describe,
  openableOf,
  peopleOf,
  type Person,
  requireWorker,
  type ResultRow,
  rowsOf,
  type Sight,
  visible,
  workItems,
} from './results.ts';
import { type Figures, figuresOf, type Work, type WorkDeal, workIn } from './work.ts';

/** What a saved report counted: the waits, the orders and the shifts, without a name or a word of a customer. */
type Kept = Work & { hours: Worked[] };
type Config = { attendance: AttendancePolicy; replies: object; targets?: Aims };
type Snapshot = {
  id: string;
  kind: 'shift' | 'day';
  user_id: string | null;
  shift_id: string | null;
  day: string;
  time_zone: string;
  starts_at: Date;
  ends_at: Date;
  config: Config;
  rows: ({ kind: string } & Partial<Kept>)[];
  created_at: Date;
};
const columns =
  'r.id,r.kind,r.user_id,r.shift_id,r.local_day::text "day",r.time_zone,r.starts_at,r.ends_at,r.config,r.rows,r.created_at';

/** Reports of shifts that were saved before they counted work hold only the hours. */
const keptIn = ({ rows }: Snapshot) => rows.find(({ kind }) => kind === 'work') as Kept | undefined;

/** Saves the total of one day that is over. A day that has one keeps it. */
export function saveDay(workspace: string, day: string) {
  return scoped(
    '',
    workspace,
    async (tx) => {
      const { zone, today } = await businessDay(tx, workspace);
      if (day >= today) return false;
      const { from, until } = await boundsOf(tx, zone, day, day);
      const work = await workIn(tx, workspace, [{ from, until }]);
      const shifts = await shiftsIn(tx, workspace, { from, until });
      const hours = (shifts ?? []).map(({ shift, staff, hours }): Worked => ({ shift, staff, ...hours }));
      const targets = await aimsOf(tx, 'day', day);
      const people = await peopleOf(tx, workspace, '', 'all');
      const { total } = rowsOf(work, people, targets, shifts && hours, true);
      const { kind, id, name, left, ...totals } = total;
      const { rows } = await tx.query(
        `insert into report_snapshots (workspace_id,kind,local_day,time_zone,starts_at,ends_at,config,rows,totals)
         select $1,'day',$2::date,$3,$4,$5,json_build_object('attendance',w.attendance_policy,'replies',w.escalation_policy,
           'targets',$6::jsonb),$7::jsonb,$8::jsonb from workspaces w where w.id=$1
         on conflict (workspace_id,local_day) where kind='day' do nothing returning id`,
        [
          workspace,
          day,
          zone,
          from,
          until,
          JSON.stringify(targets),
          JSON.stringify([{ kind: 'work', ...work, hours }]),
          JSON.stringify(totals),
        ],
      );
      return rows.length > 0;
    },
    'report.save-day',
  );
}

let nextRound = 0;
/** After midnight on the clock of each business, the day that ended is asked for once, and a day that failed again. */
export async function saveDays(now = Date.now()) {
  if (now < nextRound) return;
  nextRound = now + 60_000;
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ workspace_id: string; day: string }>(
      'select workspace_id,local_day::text "day" from report_days_due()',
    ),
  );
  for (const { workspace_id, day } of rows)
    await scoped('', workspace_id, (tx) =>
      // One that waits or is being tried again keeps its place. One that gave up starts anew after an hour.
      tx.query(
        `insert into jobs (workspace_id,kind,subject) values ($1,'day.save',$2)
         on conflict (workspace_id,kind,subject) do update
           set run_at=excluded.run_at,attempts=0,failed_at=null,last_error=null,id=gen_random_uuid()
           where jobs.failed_at is not null and jobs.run_at<=now()`,
        [workspace_id, day],
      ),
    );
}

const channel = z.string().trim().min(1).max(128).optional();
export const savedFilters = z.object({ day: day.optional(), channel }).strict();
export const savedListFilters = z
  .object({
    snapshot: uuid,
    side: z.enum(['original', 'present']),
    figure: z.enum(['waits', 'inTime', 'late', 'unanswered', 'deals', 'orders']),
    person: z.string().min(1).max(100).optional(),
    channel,
    /** Net receipts have a line for each currency. */
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    cursor: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict();

type Reader = { sight: Sight; people: Person[]; channel?: string };
type Side = { work: Work; hours: Worked[] };

/** What a saved report said, and the same stretch of time counted again now, both as far as this reader may see. */
async function sidesOf(tx: Transaction, workspace: string, snapshot: Snapshot, reader: Reader) {
  const { sight, people, channel } = reader;
  const known = new Set(people.map(({ id }) => id));
  const shown = async ({ work, hours }: Side): Promise<Side> => {
    const { waits, deals } = await visible(tx, workspace, sight, people, work);
    const wanted = (one: { channel: string }) => !channel || one.channel === channel;
    return {
      work: { waits: waits.filter(wanted), deals: deals.filter(wanted) },
      hours: hours.filter(({ staff }) => known.has(staff)),
    };
  };
  const kept = keptIn(snapshot);
  const shifts = await shiftsIn(
    tx,
    workspace,
    snapshot.shift_id
      ? { shifts: [snapshot.shift_id] }
      : { from: snapshot.starts_at, until: snapshot.ends_at },
  );
  const windows = snapshot.shift_id
    ? (shifts ?? []).map(({ staff, from, until }) => ({ person: staff, from, until }))
    : [{ from: snapshot.starts_at, until: snapshot.ends_at }];
  return {
    original: kept && (await shown({ work: kept, hours: kept.hours })),
    present: await shown({
      work: await workIn(tx, workspace, windows),
      hours: (shifts ?? []).map(({ shift, staff, hours }) => ({ shift, staff, ...hours })),
    }),
  };
}

type Compared = Pick<ResultRow, 'kind' | 'id' | 'name' | 'left'> & {
  original: Figures & { worked: number | null };
  present: Figures & { worked: number | null };
};
/** The rows of both sides next to each other. The targets are those that were saved, so only the work can differ. */
function compared(original: Side, present: Side, snapshot: Snapshot, { sight, people, channel }: Reader) {
  const aims = (!channel && snapshot.config.targets) || { everyone: null, people: {} };
  const shifts = snapshot.config.attendance.shifts || original.hours.length + present.hours.length > 0;
  const whole = sight === 'all' && snapshot.kind === 'day';
  const [was, is] = [original, present].map(({ work, hours }) =>
    rowsOf(work, people, aims, shifts ? hours : null, whole, ({ id }) => id in aims.people),
  );
  const nothing = { worked: null, ...figuresOf({ waits: [], deals: [] }, null) };
  const of = ({ kind, id, name, left, ...figures }: ResultRow) => figures;
  const everyone = [...was.rows, ...is.rows];
  const keys = [...new Set(everyone.map(({ id }) => id))];
  const place = (id: string | null) =>
    id === null ? people.length : people.findIndex((one) => one.id === id);
  const rows = keys
    .sort((a, b) => place(a) - place(b))
    .map((key): Compared => {
      const [before, now] = [was, is].map(({ rows }) => rows.find(({ id }) => id === key));
      const { kind, id, name, left } = (before ?? now)!;
      return {
        kind,
        id,
        name,
        left,
        original: before ? of(before) : nothing,
        present: now ? of(now) : nothing,
      };
    });
  const { kind, id, name, left } = was.total;
  return {
    rows,
    total: { kind, id, name, left, original: of(was.total), present: of(is.total) } satisfies Compared,
    summed: was.summed,
  };
}

type Owed = {
  refunded: number;
  staff: string | null;
  /** Credited to somebody whom this reader does not lead. */
  outside: boolean;
};
export type ChangedOrder = {
  ref: string;
  name: string;
  /** Null for a chat that this reader cannot open. */
  conversation: string | null;
  customer: string | null;
  amount: number;
  currency: string;
  /** Null for an order that the saved report does not have. */
  was: Owed | null;
  now: Owed;
};
/** The orders that were refunded, corrected or given to somebody else after the report was saved. */
async function changedOrders(
  tx: Transaction,
  workspace: string,
  original: Work,
  present: Work,
  people: Person[],
): Promise<ChangedOrder[]> {
  const refs = [...new Set([...original.deals, ...present.deals].map(({ ref }) => ref))];
  if (!refs.length) return [];
  const { rows } = await tx.query<
    Pick<WorkDeal, 'ref' | 'conversation' | 'staff' | 'amount' | 'refunded' | 'currency'> & { name: string }
  >(
    `select o.ref,p.conversation_id conversation,o.owner_id staff,q.name,q.amount::float8 amount,o.refunded::float8 refunded,
         q.currency from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
       join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
     where o.workspace_id=$1 and o.ref=any($2::text[]) order by o.settled_at,o.ref`,
    [workspace, refs],
  );
  const names = new Map(people.map(({ id, name }) => [id, name]));
  const changed = rows.flatMap((order) => {
    const before = original.deals.find(({ ref }) => ref === order.ref);
    return before && before.refunded === order.refunded && before.staff === order.staff
      ? []
      : [{ order, before }];
  });
  const open = await openableOf(
    tx,
    workspace,
    changed.map(({ order }) => order.conversation),
  );
  const owed = ({ refunded, staff }: Pick<WorkDeal, 'refunded' | 'staff'>): Owed => ({
    refunded,
    staff: staff && (names.get(staff) ?? null),
    outside: !!staff && !names.has(staff),
  });
  return changed.map(({ order: { ref, name, conversation, amount, currency, ...now }, before }) => ({
    ref,
    name,
    conversation: open.has(conversation) ? conversation : null,
    customer: open.get(conversation) ?? null,
    amount,
    currency,
    was: before ? owed(before) : null,
    now: owed(now),
  }));
}

/** The shifts whose hours are no longer those of the report, with the correction that was approved. */
async function changedHours(tx: Transaction, workspace: string, original: Worked[], people: Person[]) {
  if (!original.length) return [];
  const now = await shiftsIn(tx, workspace, { shifts: original.map(({ shift }) => shift) });
  const { rows } = await tx.query<{ shift_id: string; by: string; at: string; reason: string }>(
    `select distinct on (c.shift_id) c.shift_id,m.name "by",c.decided_at at,c.reason from attendance_corrections c
       join memberships m on (m.workspace_id,m.user_id)=(c.workspace_id,c.decided_by)
     where c.workspace_id=$1 and c.shift_id=any($2::uuid[]) and c.state='approved' order by c.shift_id,c.decided_at desc`,
    [workspace, original.map(({ shift }) => shift)],
  );
  return original.flatMap((was) => {
    const is = now?.find(({ shift }) => shift === was.shift);
    if (!is || is.hours.netSeconds === was.netSeconds) return [];
    const correction = rows.find(({ shift_id }) => shift_id === was.shift);
    return [
      {
        shift: was.shift,
        person: { id: was.staff, name: people.find(({ id }) => id === was.staff)?.name ?? '' },
        was: was.netSeconds,
        now: is.hours.netSeconds,
        correction: correction ? { by: correction.by, at: correction.at, reason: correction.reason } : null,
      },
    ];
  });
}

async function openReport(tx: Transaction, workspace: string, snapshot: Snapshot, reader: Reader) {
  const { original, present } = await sidesOf(tx, workspace, snapshot, reader);
  if (!original) return null;
  const waits = new Map(present.work.waits.map((one) => [`${one.conversation} ${one.since}`, one.kind]));
  return {
    id: snapshot.id,
    /** Whether this is one person's shift and not the whole day. */
    shift: snapshot.kind === 'shift',
    day: snapshot.day,
    timeZone: snapshot.time_zone,
    from: snapshot.starts_at.toISOString(),
    until: snapshot.ends_at.toISOString(),
    savedAt: snapshot.created_at.toISOString(),
    ...compared(original, present, snapshot, reader),
    changes: {
      orders: await changedOrders(tx, workspace, original.work, present.work, reader.people),
      hours: await changedHours(tx, workspace, original.hours, reader.people),
      /** Customers who had no reply when the report was saved, and have one now. */
      answered: original.work.waits.filter(({ kind, conversation, since }) => {
        const now = waits.get(`${conversation} ${since}`);
        return kind === 'unanswered' && now !== undefined && now !== 'unanswered';
      }).length,
    },
  };
}
export type SavedReport = NonNullable<Awaited<ReturnType<typeof openReport>>>;

/** One saved day and the shifts that began on it: as they were saved, as they are now, and what made the difference. */
export function readSaved(actor: string, workspace: string, { day, channel }: z.infer<typeof savedFilters>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { sight } = await requireWorker(tx, workspace, actor);
      const people = await peopleOf(tx, workspace, actor, sight);
      const reader = { sight, people, channel };
      const { zone, today } = await businessDay(tx, workspace);
      // The newest day with something saved: its total, or a shift that this reader may see.
      const { rows: newest } = await tx.query<{ day: string | null }>(
        `select max(local_day)::text "day" from report_snapshots
         where workspace_id=$1 and (kind='day' or user_id=any($2::text[]))`,
        [workspace, people.map(({ id }) => id)],
      );
      const chosen = day ?? newest[0].day;
      const { rows: found } = await tx.query<Snapshot>(
        `select ${columns} from report_snapshots r where r.workspace_id=$1 and r.local_day=$2::date
           and (r.kind='day' or (r.user_id=any($3::text[]) and not exists (select 1 from report_snapshots e
             where e.workspace_id=r.workspace_id and e.shift_id=r.shift_id and (e.created_at,e.id)<(r.created_at,r.id))))
         order by r.starts_at,r.id`,
        [workspace, chosen, people.map(({ id }) => id)],
      );
      const whole = found.find(({ kind }) => kind === 'day');
      const shifts: SavedReport[] = [];
      for (const one of found.filter(({ kind }) => kind === 'shift')) {
        const report = await openReport(tx, workspace, one, reader);
        if (report) shifts.push(report);
      }
      const report = whole ? await openReport(tx, workspace, whole, reader) : null;
      // Only the sales that changed since then name customers. The rest are figures.
      if ([report, ...shifts].some((one) => one?.changes.orders.some(({ customer }) => customer)))
        await seen(tx, workspace, actor, 'list', 'saved');
      return {
        day: chosen,
        today,
        timeZone: zone,
        channel: channel ?? null,
        wide: sight !== 'own',
        report,
        shifts,
        generatedAt: new Date().toISOString(),
      };
    },
    'report.saved',
  );
}
export type Saved = Awaited<ReturnType<typeof readSaved>>;

/** Exactly what one figure of a saved report counts, then or now. */
export function savedRecords(
  actor: string,
  workspace: string,
  { snapshot: id, side, figure, person, channel, currency, cursor }: z.infer<typeof savedListFilters>,
) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { sight } = await requireWorker(tx, workspace, actor);
      const people = await peopleOf(tx, workspace, actor, sight);
      const { rows } = await tx.query<Snapshot>(
        `select ${columns} from report_snapshots r where r.workspace_id=$1 and r.id=$2
           and (r.kind='day' or r.user_id=any($3::text[]))`,
        [workspace, id, people.map((one) => one.id)],
      );
      if (!rows[0] || (person && person !== 'none' && !people.some((one) => one.id === person)))
        throw new ClientError(404, 'missing');
      const sides = await sidesOf(tx, workspace, rows[0], { sight, people, channel });
      const work = sides[side]?.work;
      if (!work) throw new ClientError(404, 'missing');
      await seen(tx, workspace, actor, 'list', 'saved');
      const items = workItems(work, figure).filter(
        ({ staff, sale }) =>
          (!person || staff === (person === 'none' ? null : person)) &&
          (!currency || sale?.currency === currency),
      );
      return {
        figure,
        side,
        day: rows[0].day,
        savedAt: rows[0].created_at.toISOString(),
        person: people.find((one) => one.id === person)?.name ?? null,
        ...(await describe(tx, workspace, figure, items, people, cursor)),
      };
    },
    'report.saved-list',
  );
}
export type SavedPage = Awaited<ReturnType<typeof savedRecords>>;
