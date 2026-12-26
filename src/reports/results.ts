import { z } from 'zod';
import {
  inScope,
  isColleague,
  leadsAll,
  membership,
  type Membership,
  teamOf,
  worksInbox,
} from '../access.ts';
import { qualityBetween } from '../ai/reviews.ts';
import { shiftsIn, type Worked } from '../attendance.ts';
import { day } from '../commission.ts';
import { scoped, type Transaction } from '../db.ts';
import { answers } from '../handling.ts';
import { ClientError, uuid } from '../http.ts';
import { periodOf } from '../target-periods.ts';
import { businessDay, inForce } from '../targets.ts';
import { tasksWith } from '../tasks.ts';
import { byMachine } from '../trail.ts';
import { seen } from '../views.ts';
import {
  covers,
  everywhere,
  type Figures,
  figuresOf,
  isDeal,
  type Window,
  type Work,
  type WorkDeal,
  workIn,
  type WorkWait,
} from './work.ts';

export const resultPeriods = ['shift', 'day', 'week', 'month', 'own'] as const;
export type ResultPeriod = (typeof resultPeriods)[number];
const longest = 93;
const shape = {
  /** `shift` counts for each person only what fell inside the shifts that they began on `day`. */
  period: z.enum(resultPeriods).default('day'),
  day: day.optional(),
  from: day.optional(),
  through: day.optional(),
  channel: z.string().trim().min(1).max(128).optional(),
};
const person = z.string().min(1).max(100);
const sensible = ({ period, from, through }: { period: string; from?: string; through?: string }) => {
  if (period !== 'own') return !from && !through;
  if (!from || !through) return false;
  const days = (Date.parse(through) - Date.parse(from)) / 86_400_000;
  return days >= 0 && days < longest;
};
export const resultFilters = z.object(shape).strict().refine(sensible);
export const summaryFilters = z
  .object({ ...shape, person: person.optional() })
  .strict()
  .refine(sensible);
type Asked = z.infer<typeof resultFilters>;

/** Everyone who works with customers may read results: their own, those of their teams, or everyone's. */
export async function requireWorker(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor, false);
  if (!worksInbox(member.role)) throw new ClientError(403, 'denied');
  const sight = leadsAll(member) ? 'all' : member.role === 'manager' ? 'teams' : 'own';
  return { member, sight } as { member: Membership; sight: Sight };
}
export type Sight = 'all' | 'teams' | 'own';

export type Person = { id: string; name: string; left: boolean; works: boolean };
/** The people whose figures this reader sees, with those who left. */
export const peopleOf = async (tx: Transaction, workspace: string, actor: string, sight: Sight) =>
  (
    await tx.query<Person>(
      `select m.user_id id,m.name,m.revoked_at is not null "left",m.revoked_at is null and m.role<>'finance' works
       from memberships m where m.workspace_id=$1 and case when $2='own' then m.user_id=$3 else ${isColleague('m')} end
       order by m.name,m.user_id`,
      [workspace, sight, actor],
    )
  ).rows;

/** The first and the last moment of these days on the clock of the business. */
export async function boundsOf(tx: Transaction, zone: string, from: string, through: string) {
  const { rows } = await tx.query<{ from: Date; until: Date }>(
    'select $2::date::timestamp at time zone $1 "from",($3::date+1)::timestamp at time zone $1 "until"',
    [zone, from, through],
  );
  return rows[0];
}

/** Which of these chats the reader can open. The scope of the reader must be in force. */
export async function openableOf(tx: Transaction, workspace: string, chats: string[]) {
  const { rows } = await tx.query<{ id: string; customer: string }>(
    `select c.id,n.name customer from conversations c join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id)
     where c.workspace_id=$1 and c.id=any($2::uuid[]) and ${inScope('c')}`,
    [workspace, [...new Set(chats)]],
  );
  return new Map(rows.map(({ id, customer }) => [id, customer]));
}

/**
 * Leaves out what is not this reader's to see. Work that nobody is credited with is there for whoever leads everyone,
 * and for one team's supervisor where the chat lies in the team.
 */
export async function visible(
  tx: Transaction,
  workspace: string,
  sight: Sight,
  people: Person[],
  work: Work,
): Promise<Work> {
  if (sight === 'all') return work;
  const known = new Set(people.map(({ id }) => id));
  const nobodys = [...work.waits, ...work.deals].filter(({ staff }) => !staff).map((one) => one.conversation);
  const { rows } =
    sight === 'teams' && nobodys.length
      ? await tx.query<{ id: string }>(
          `select c.id from conversations c where c.workspace_id=$1 and c.id=any($2::uuid[]) and ${inScope('c')}
             and ${teamOf('c')} is not null`,
          [workspace, nobodys],
        )
      : { rows: [] };
  const ours = new Set(rows.map(({ id }) => id));
  const mine = ({ staff, conversation }: WorkWait | WorkDeal) =>
    staff ? known.has(staff) : ours.has(conversation);
  return { waits: work.waits.filter(mine), deals: work.deals.filter(mine) };
}

export type Aims = { everyone: number | null; people: Record<string, number> };
/** How many deals each person and the business are meant to reach. */
export async function aimsOf(
  tx: Transaction,
  period: 'day' | 'week' | 'month',
  first: string,
): Promise<Aims> {
  const { rows } = await inForce(tx, period, first);
  return {
    everyone: rows.find(({ user_id, team_id }) => !user_id && !team_id)?.deals ?? null,
    people: Object.fromEntries(
      rows.flatMap(({ user_id, deals }) => (user_id && deals ? [[user_id, deals]] : [])),
    ),
  };
}

export type ResultRow = Figures & {
  kind: 'person' | 'nobody' | 'everyone';
  id: string | null;
  name: string | null;
  left: boolean;
  /** Seconds. Null where the business does not use shifts. */
  worked: number | null;
};
type Hours = Pick<Worked, 'staff' | 'netSeconds'>[] | null;

/** One row for each person and the total, which is always the sum of the rows above it. */
export function rowsOf(
  work: Work,
  people: Person[],
  aims: Aims,
  hours: Hours,
  /** Whether the target of the whole business may stand over these rows. */
  whole: boolean,
  only?: (person: Person) => boolean,
) {
  const worked = (of: (staff: string) => boolean) =>
    hours && hours.filter(({ staff }) => of(staff)).reduce((sum, { netSeconds }) => sum + netSeconds, 0);
  const of = (staff: string | null): Work => ({
    waits: work.waits.filter((one) => one.staff === staff),
    deals: work.deals.filter((one) => one.staff === staff),
  });
  const rows: ResultRow[] = people.flatMap((one) => {
    const own = of(one.id);
    const busy = own.waits.length + own.deals.length > 0 || hours?.some(({ staff }) => staff === one.id);
    if (!busy && !(only ? only(one) : one.works)) return [];
    const { id, name, left } = one;
    return [
      {
        kind: 'person' as const,
        id,
        name,
        left,
        worked: worked((staff) => staff === id),
        ...figuresOf(own, aims.people[id] ?? null),
      },
    ];
  });
  const nobody = of(null);
  if (nobody.waits.length + nobody.deals.length)
    rows.push({
      kind: 'nobody',
      id: null,
      name: null,
      left: false,
      worked: null,
      ...figuresOf(nobody, null),
    });
  const summed = rows.reduce((sum, { target }) => sum + (target ?? 0), 0) || null;
  const target = (whole && aims.everyone) || summed;
  const shown = new Set(rows.map(({ id }) => id));
  const mine = <T extends { staff: string | null }>(list: T[]) =>
    list.filter(({ staff }) => shown.has(staff));
  const total: ResultRow = {
    kind: 'everyone',
    id: null,
    name: null,
    left: false,
    worked: worked((staff) => shown.has(staff)),
    ...figuresOf({ waits: mine(work.waits), deals: mine(work.deals) }, target),
  };
  return { rows, total, summed: target !== null && !(whole && aims.everyone) };
}

/** The days, the people and the work that a question is about. Every figure and every list behind one starts here. */
async function ask(tx: Transaction, actor: string, workspace: string, asked: Asked) {
  const { sight } = await requireWorker(tx, workspace, actor);
  const { zone, today } = await businessDay(tx, workspace);
  const { period, channel } = asked;
  const chosen = asked.day ?? today;
  const { from, through } =
    period === 'own'
      ? { from: asked.from!, through: asked.through! }
      : periodOf(period === 'shift' ? 'day' : period, chosen);
  const bounds = await boundsOf(tx, zone, from, through);
  const people = await peopleOf(tx, workspace, actor, sight);
  const shifts = await shiftsIn(tx, workspace, { ...bounds, people: people.map(({ id }) => id) });
  const windows: Window[] =
    period === 'shift'
      ? (shifts ?? []).map(({ staff, from, until }) => ({ person: staff, from, until }))
      : [bounds];
  const found = await visible(tx, workspace, sight, people, await workIn(tx, workspace, windows));
  const onChannel = (one: { channel: string }) => !channel || one.channel === channel;
  return {
    sight,
    zone,
    today,
    period,
    channel,
    from,
    through,
    people,
    shifts,
    windows,
    work: { waits: found.waits.filter(onChannel), deals: found.deals.filter(onChannel) } satisfies Work,
    // A target is for all channels and for a whole day, week or month, so nothing else is measured against one.
    aims:
      period === 'own' || channel
        ? { everyone: null, people: {} }
        : await aimsOf(tx, period === 'shift' ? 'day' : period, from),
  };
}
type Answer = Awaited<ReturnType<typeof ask>>;

const spansOf = ({ shifts }: Answer, of: string) =>
  (shifts ?? [])
    .filter(({ staff }) => staff === of)
    .map(({ from, until, ended }) => ({
      from: from.toISOString(),
      until: ended ? until.toISOString() : null,
    }));
const headOf = ({ period, from, through, today, zone, channel, shifts, sight }: Answer) => ({
  period,
  from,
  through,
  today,
  timeZone: zone,
  channel: channel ?? null,
  /** Whether this business uses shifts, or did in this period. */
  shifts: !!shifts,
  /** Whether anyone else's figures are here. */
  wide: sight !== 'own',
  generatedAt: new Date().toISOString(),
});
const tableOf = ({ work, people, aims, shifts, period, sight }: Answer) =>
  rowsOf(
    work,
    people,
    aims,
    shifts && shifts.map(({ staff, hours }) => ({ staff, ...hours })),
    // The target of the business is not that of the people who happened to be on a shift.
    sight === 'all' && period !== 'shift',
    period === 'shift' ? () => false : undefined,
  );

/** The team report: who was needed, who answered in time, and the deals against the target. */
export function teamResults(actor: string, workspace: string, filters: Asked) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const answer = await ask(tx, actor, workspace, filters);
      const { rows, total, summed } = tableOf(answer);
      return {
        ...headOf(answer),
        rows: rows.map((row) => ({
          ...row,
          /** The shifts a row covers, where the report is about shifts. */
          spans: answer.period === 'shift' && row.id ? spansOf(answer, row.id) : [],
        })),
        total,
        /** The total is measured against the sum of the people's targets, because the business has none of its own. */
        summed,
      };
    },
    'report.results',
  );
}
export type TeamResults = Awaited<ReturnType<typeof teamResults>>;

type Item = {
  id: string;
  conversation: string;
  at: string;
  staff: string | null;
  seconds?: number;
  sale?: Pick<WorkDeal, 'amount' | 'refunded' | 'currency'>;
};
type Message = Item & { contact: string };
const within = `exists (select 1 from unnest($3::timestamptz[],$4::timestamptz[]) w(since,upto)
  where m.created_at>=w.since and m.created_at<w.upto)`;

/** What one person wrote to customers, and what those customers wrote in the same time. */
async function messagesOf(tx: Transaction, workspace: string, who: string, answer: Answer) {
  const windows = answer.windows.filter(({ person }) => person === undefined || person === who);
  if (!windows.length) return { sent: [], received: [] };
  const { rows } = await tx.query<Omit<Message, 'at'> & { at: Date; sent: boolean }>(
    `with mine as materialized (
       select distinct m.conversation_id id from messages m where m.workspace_id=$1 and m.actor=$2
         and ${answers('m')} and has_left(m.state) and m.created_at>=$6 and m.created_at<$7 and ${within}
     )
     select m.id,m.conversation_id conversation,c.contact_id contact,m.created_at at,m.direction='outgoing' sent
     from mine join conversations c on (c.workspace_id,c.id)=($1,mine.id) and ($5::text is null or c.channel=$5)
       join messages m on (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id)
     where m.created_at>=$6 and m.created_at<$7 and ${within}
       and ((m.actor=$2 and ${answers('m')} and has_left(m.state))
         or (m.direction='incoming' and not m.imported and not ${byMachine('m')})) order by m.created_at,m.id`,
    [
      workspace,
      who,
      windows.map(({ from }) => from),
      windows.map(({ until }) => until),
      answer.channel ?? null,
      new Date(Math.min(...windows.map(({ from }) => from.getTime()))),
      new Date(Math.max(...windows.map(({ until }) => until.getTime()))),
    ],
  );
  const all = rows.map(({ at, sent, ...row }) => ({
    ...row,
    sent,
    at: at.toISOString(),
    staff: sent ? who : null,
  }));
  return { sent: all.filter(({ sent }) => sent), received: all.filter(({ sent }) => !sent) };
}

export const taskStates = ['done', 'planned', 'overdue', 'cancelled'] as const;
export type TaskState = (typeof taskStates)[number];
/** The follow-ups of one person that fell due in this time, by how they stand now. */
async function tasksOf(tx: Transaction, workspace: string, who: string, answer: Answer) {
  const { rows } = await everywhere(tx, () =>
    tx.query<Omit<Item, 'at'> & { at: Date; state: TaskState }>(
      `select t.id,c.id conversation,t.due_at at,t.owner_id staff,case when t.status='scheduled' then
           case when t.due_at<now() then 'overdue' else 'planned' end else t.status end state
       from ${tasksWith()} where t.workspace_id=$1 and t.owner_id=$2 and t.due_at>=$3 and t.due_at<$4
         and ($5::text is null or c.channel=$5) order by t.due_at,t.id`,
      [
        workspace,
        who,
        new Date(Math.min(...answer.windows.map(({ from }) => from.getTime()))),
        new Date(Math.max(...answer.windows.map(({ until }) => until.getTime()))),
        answer.channel ?? null,
      ],
    ),
  );
  return rows
    .map((row) => ({ ...row, at: row.at.toISOString() }))
    .filter(({ staff, at }) => covers(answer.windows, staff, at));
}

const oneEach = (messages: Message[]) => [
  ...new Map(messages.map((message) => [message.contact, { ...message, id: message.contact }])).values(),
];
const speedOf = (waits: WorkWait[]) => {
  const times = waits.map(({ seconds }) => seconds).sort((a, b) => a - b);
  const count = times.length;
  return {
    count,
    mean: count ? times.reduce((sum, one) => sum + one, 0) / count : null,
    median: count ? (times[Math.ceil(count / 2) - 1] + times[Math.floor(count / 2)]) / 2 : null,
  };
};

const figureNames = [
  'waits',
  'inTime',
  'late',
  'unanswered',
  'deals',
  /** What the money is the sum of: also orders that were paid back in full, which are no deals. */
  'orders',
  /** These are about one person. */
  'customers',
  'sent',
  'received',
  'firstReplies',
  'laterReplies',
  ...taskStates,
] as const;
export type Figure = (typeof figureNames)[number];
const personal = figureNames.slice(6) as readonly Figure[];

const workItems = ({ waits, deals }: Work, figure: Figure): Item[] => {
  const wait = ({ conversation, since, staff, seconds }: WorkWait): Item => ({
    id: `${conversation} ${since}`,
    conversation,
    at: since,
    staff,
    seconds,
  });
  if (figure === 'deals' || figure === 'orders')
    return deals
      .filter((deal) => figure === 'orders' || isDeal(deal))
      .map(({ ref, conversation, at, staff, ...sale }) => ({ id: ref, conversation, at, staff, sale }));
  if (figure === 'firstReplies' || figure === 'laterReplies')
    return waits
      .filter(({ kind, first }) => kind !== 'unanswered' && first === (figure === 'firstReplies'))
      .map(wait);
  return waits.filter(({ kind }) => figure === 'waits' || kind === figure).map(wait);
};

/** What a manager decided about this person's replies, in thousandths without an error. Null until the first decision. */
async function scoreOf(tx: Transaction, workspace: string, who: string, { windows, channel }: Answer) {
  let approved = 0;
  let wrong = 0;
  for (const { from, until, person } of windows)
    if (person === undefined || person === who) {
      const found = await qualityBetween(
        tx,
        workspace,
        from.toISOString(),
        until.toISOString(),
        { person: who },
        channel ?? null,
      );
      approved += found.judged;
      wrong += found.wrong;
    }
  return approved ? { approved, score: Math.floor(((approved - wrong) * 1000) / approved) } : null;
}

/** One person's work over some days. Staff read their own, and whoever leads them reads it too. */
export function personSummary(
  actor: string,
  workspace: string,
  { person: who = actor, ...filters }: z.infer<typeof summaryFilters>,
) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const answer = await ask(tx, actor, workspace, filters);
      const found = answer.people.find(({ id }) => id === who);
      if (!found) throw new ClientError(404, 'missing');
      const { rows } = tableOf({ ...answer, people: [found] });
      const row =
        rows.find(({ id }) => id === who) ??
        ({
          kind: 'person',
          ...found,
          worked: null,
          ...figuresOf({ waits: [], deals: [] }, null),
        } as ResultRow);
      const own = answer.work.waits.filter(({ staff }) => staff === who);
      const answered = own.filter(({ kind }) => kind !== 'unanswered');
      const { sent, received } = await messagesOf(tx, workspace, who, answer);
      const tasks = answer.windows.length ? await tasksOf(tx, workspace, who, answer) : [];
      const shifts = answer.shifts?.filter(({ staff }) => staff === who);
      const hours = (part: keyof Omit<Worked, 'shift' | 'staff'>) =>
        shifts!.reduce((sum, shift) => sum + shift.hours[part], 0);
      return {
        ...headOf(answer),
        person: { id: found.id, name: found.name, left: found.left },
        row,
        attendance: shifts
          ? {
              shifts: shifts.length,
              spans: spansOf(answer, who),
              worked: hours('netSeconds'),
              breaks: hours('breakSeconds'),
              active: hours('activeSeconds'),
              disconnected: hours('disconnectedSeconds'),
            }
          : null,
        customers: oneEach(sent).length,
        sent: sent.length,
        received: received.length,
        first: speedOf(answered.filter(({ first }) => first)),
        later: speedOf(answered.filter(({ first }) => !first)),
        tasks: Object.fromEntries(
          taskStates.map((state) => [state, tasks.filter((task) => task.state === state).length]),
        ) as Record<TaskState, number>,
        quality: await scoreOf(tx, workspace, who, answer),
      };
    },
    'report.summary',
  );
}
export type PersonSummary = Awaited<ReturnType<typeof personSummary>>;

export const listFilters = z
  .object({
    ...shape,
    figure: z.enum(figureNames),
    /** `none` asks for what nobody is credited with. Left out, it is the row of everyone. */
    person: person.optional(),
    cursor: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict()
  .refine(sensible)
  .refine(({ figure, person }) => !personal.includes(figure) || (person && person !== 'none'));

export type ResultRecord = {
  id: string;
  /** Null for a chat that this reader cannot open. It still counts, because the person did the work. */
  conversation_id: string | null;
  customer: string | null;
  staff: string | null;
  at: string;
  label: string | null;
  seconds: number | null;
  amount: number | null;
  refunded: number | null;
  currency: string | null;
};
const pageSize = 50;

/** Puts names and words to one page of what was counted. */
export async function describe(
  tx: Transaction,
  workspace: string,
  figure: Figure,
  items: Item[],
  people: Person[],
  cursor: number,
  most = pageSize,
) {
  const sorted = items.toSorted((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
  const page = sorted.slice(cursor, cursor + most);
  const open = await openableOf(
    tx,
    workspace,
    page.map(({ conversation }) => conversation),
  );
  const words = new Map<string, string | null>();
  const ids = page.map(({ id }) => id);
  const sold = figure === 'deals' || figure === 'orders';
  const texts = sold
    ? 'select o.ref id,q.name label from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id) where o.workspace_id=$1 and o.ref=any($2)'
    : figure === 'sent' || figure === 'received'
      ? 'select id::text,left(text,300) label from messages where workspace_id=$1 and id::text=any($2)'
      : (taskStates as readonly string[]).includes(figure)
        ? 'select id::text,left(note,300) label from tasks where workspace_id=$1 and id::text=any($2)'
        : null;
  if (texts && ids.length)
    for (const { id, label } of (
      await tx.query<{ id: string; label: string | null }>(texts, [workspace, ids])
    ).rows)
      words.set(id, label);
  const names = new Map(people.map(({ id, name }) => [id, name]));
  return {
    total: items.length,
    rows: page.map(({ id, conversation, at, staff, seconds, sale }): ResultRecord => {
      const opens = open.has(conversation);
      return {
        id,
        conversation_id: opens ? conversation : null,
        customer: open.get(conversation) ?? null,
        staff: staff && (names.get(staff) ?? null),
        at,
        // What was sold is on the person's own list of deals. What a customer wrote is only for who can open the chat.
        label: opens || sold ? (words.get(id) ?? null) : null,
        seconds: seconds ?? null,
        amount: sale?.amount ?? null,
        refunded: sale?.refunded ?? null,
        currency: sale?.currency ?? null,
      };
    }),
    next: sorted.length > cursor + most ? String(cursor + most) : null,
  };
}
export { workItems };

/** Exactly what one figure of the team report or of a person's summary counts. */
export function resultRecords(
  actor: string,
  workspace: string,
  { figure, person: who, cursor, ...filters }: z.infer<typeof listFilters>,
) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const answer = await ask(tx, actor, workspace, filters);
      if (who && who !== 'none' && !answer.people.some(({ id }) => id === who))
        throw new ClientError(404, 'missing');
      await seen(tx, workspace, actor, 'list', 'results');
      let items: Item[];
      if (!personal.includes(figure) || figure === 'firstReplies' || figure === 'laterReplies')
        items = workItems(answer.work, figure).filter(
          ({ staff }) => !who || staff === (who === 'none' ? null : who),
        );
      else if (figure === 'customers' || figure === 'sent' || figure === 'received') {
        const { sent, received } = await messagesOf(tx, workspace, who!, answer);
        items = figure === 'customers' ? oneEach(sent) : figure === 'sent' ? sent : received;
      } else
        items = (answer.windows.length ? await tasksOf(tx, workspace, who!, answer) : []).filter(
          ({ state }) => state === figure,
        );
      return {
        ...headOf(answer),
        figure,
        person: answer.people.find(({ id }) => id === who)?.name ?? null,
        ...(await describe(tx, workspace, figure, items, answer.people, cursor)),
      };
    },
    'report.results-list',
  );
}
export type ResultPage = Awaited<ReturnType<typeof resultRecords>>;
