import { auditOnce, inScope } from '../access.ts';
import { scoped, type Transaction } from '../db.ts';
import { uuid } from '../http.ts';
import { facts } from './facts.ts';
import {
  factValues,
  periodOf,
  previousOf,
  requireReader,
  type Period,
  type ReportFilters,
} from './filters.ts';
import { combine, type Combined, type Pile } from './money.ts';
import { firstReplies, speedOf, waitBands, type FirstReply, type WaitBand } from './replies.ts';

/** `converted` over `qualified` is the conversion. Both leave out the `excluded` deals, which `opportunities` still counts. */
type Conversion = {
  opportunities: number;
  qualified: number;
  converted: number;
  provisional: number;
  excluded: number;
};
/** Working time from the message that needed a person, by the hours that held when the reply left. */
type Latency = { replies: number; meanSeconds: number | null; medianSeconds: number | null };
type Receipts = {
  currency: string;
  orders: number;
  grossMinor: string;
  refundsMinor: string;
  netMinor: string;
};
type StaffCredit = { staffId: string | null; staffName: string | null };
/** `sent` counts replies, `judged` those a person settled, and only `wrong` ones among them count against quality. */
export type Quality = {
  sent: number;
  checked: number;
  partial: number;
  waiting: number;
  judged: number;
  wrong: number;
};
export type Satisfaction = {
  asked: number;
  answered: number;
  positive: number;
  poor: number;
  mean: number | null;
};
/** One person, or everything nobody is credited with. Adding every row gives the totals above. */
export type StaffRow = StaffCredit &
  Latency &
  Conversion & {
    unanswered: number;
    orders: number;
    refundedOrders: number;
    repeatOrders: number;
    receipts: Combined;
    quality: Quality;
    satisfaction: Satisfaction;
  };

export type Overview = {
  timeZone: string;
  currency: string;
  generatedAt: string;
  from: string;
  through: string;
  grain: 'day' | 'week';
  channel: string | null;
  channels: string[];
  buckets: {
    date: string;
    enquiries: number;
    opportunities: number;
    settledOrders: number;
    followupsDue: number;
  }[];
  enquiries: number;
  conversion: Conversion;
  firstReply: Latency & {
    under5Minutes: number;
    under15Minutes: number;
    under60Minutes: number;
    atLeast60Minutes: number;
    /** The same replies by the clock on the wall, from the first thing the customer wrote. */
    wholeMedianSeconds: number | null;
    /** From the moment someone was given the chat, in working time too. Fewer replies have one. */
    handover: { replies: number; medianSeconds: number | null };
  };
  pending: {
    unanswered: number;
    oldestUnansweredAt: string | null;
    overdueTasks: number;
    /** Follow-ups that nobody has, such as those of somebody who left. */
    unownedTasks: number;
  };
  receipts: Receipts[];
  combined: Combined;
  kinds: { initial: number; renewal: number; top_up: number; repeat: number };
  staff: StaffRow[];
  staffReceipts: (StaffCredit & Receipts)[];
  staffConversion: (StaffCredit & Conversion)[];
  staffReplies: (StaffCredit & Latency)[];
  quality: Quality;
  satisfaction: Satisfaction;
  previous?: Headline;
};
export type Headline = {
  from: string;
  through: string;
  enquiries: number;
  conversion: Conversion;
  medianSeconds: number | null;
  combined: Combined;
  orders: number;
  quality: Quality;
  satisfaction: Satisfaction;
};

type Raw = Omit<Overview, 'combined' | 'staff' | 'previous' | 'firstReply' | 'staffReplies' | 'currency'> & {
  piles: (Pile & StaffCredit & { refundedOrders: number; repeatOrders: number })[];
  staffQuality: (StaffCredit & Quality)[];
  staffSatisfaction: (StaffCredit & Satisfaction)[];
  staffWaiting: (StaffCredit & { unanswered: number })[];
};

const named = (rows: string) =>
  `(select r.*,s.name as "staffName" from (${rows}) r left join memberships s on s.workspace_id=$1 and s.user_id=r."staffId")`;
const list = (rows: string, order: string) =>
  `coalesce((select json_agg(x order by ${order}) from ${rows} x),'[]')`;
const conversion = `count(*)::int opportunities,(count(*) filter (where qualified))::int qualified,
  (count(*) filter (where converted))::int converted,(count(*) filter (where provisional))::int provisional,
  count(excluded_as)::int excluded`;
const money = `count(*)::int orders,sum(amount)::text "grossMinor",sum(refunded)::text "refundsMinor",
  sum(amount-refunded)::text "netMinor"`;
const quality = `count(*)::int sent,(count(*) filter (where checked))::int checked,(count(*) filter (where partial))::int partial,
  (count(*) filter (where waiting))::int waiting,(count(*) filter (where judged))::int judged,(count(*) filter (where wrong))::int wrong`;
const satisfaction = `count(*)::int asked,count(score)::int answered,(count(*) filter (where score>=4))::int positive,(count(*) filter (where score<=2))::int poor,
  avg(score)::float8 mean`;

async function read(tx: Transaction, workspace: string, timeZone: string, home: string, period: Period) {
  const values = factValues(workspace, timeZone, period);
  const { rows } = await tx.query<{ report: Raw }>(
    `with ${facts}, periods as (
       select generate_series(date_trunc($11,first_day::timestamp),date_trunc($11,last_day::timestamp),
         case when $11='day' then interval '1 day' else interval '1 week' end) period from bounds
     ), activity as (
       select date_trunc($11,at at time zone $2) period,'enquiry' kind from enquiry
       union all select date_trunc($11,at at time zone $2),'opportunity' from deal
       union all select date_trunc($11,at at time zone $2),'order' from sale
       union all select date_trunc($11,t.at at time zone $2),'task' from task t cross join bounds b where t.at>=b.start_at and t.at<b.end_at
     ), buckets as (
       select p.period::date date,(count(a.kind) filter (where a.kind='enquiry'))::int enquiries,
         (count(a.kind) filter (where a.kind='opportunity'))::int opportunities,
         (count(a.kind) filter (where a.kind='order'))::int "settledOrders",
         (count(a.kind) filter (where a.kind='task'))::int "followupsDue"
       from periods p left join activity a using (period) group by p.period
     ) select json_build_object(
       'timeZone',$2::text,'generatedAt',b.as_at,'from',b.first_day,'through',b.last_day,'grain',$11::text,'channel',$5::text,
       'channels',coalesce((select json_agg(channel order by channel) from (select distinct channel from conversations c
         where workspace_id=$1 and ${inScope('c')}) channels),'[]'),
       'buckets',(select json_agg(buckets order by date) from buckets),
       'enquiries',(select count(*)::int from enquiry),
       'conversion',(select row_to_json(x) from (select ${conversion} from deal) x),
       'pending',(select json_build_object('unanswered',count(*),'oldestUnansweredAt',min(at),
         'overdueTasks',(select count(*) from task where status='scheduled' and at<now()),
         'unownedTasks',(select count(*) from task where status='scheduled' and staff is null)) from waiting),
       'receipts',${list(`(select currency,${money} from sale group by currency)`, 'x.currency')},
       'kinds',(select json_build_object('initial',count(*) filter (where kind='initial'),'renewal',count(*) filter (where kind='renewal'),
         'top_up',count(*) filter (where kind='top_up'),'repeat',count(*) filter (where repeat)) from sale),
       'piles',${list(
         named(`select staff "staffId",currency,rate,count(*)::int orders,sum(amount)::float8 gross,sum(refunded)::float8 refunds,
           (count(*) filter (where refunded>0))::int "refundedOrders",(count(*) filter (where repeat))::int "repeatOrders"
           from sale group by staff,currency,rate`),
         'x.currency,x.rate',
       )},
       'staffReceipts',${list(named(`select staff "staffId",currency,${money} from sale group by staff,currency`), 'x."staffName",x."staffId",x.currency')},
       'staffConversion',${list(named(`select staff "staffId",${conversion} from deal group by staff`), 'x."staffName",x."staffId"')},
       'staffWaiting',${list(named('select staff "staffId",count(*)::int unanswered from waiting group by staff'), 'x."staffName",x."staffId"')},
       'staffQuality',${list(named(`select staff "staffId",${quality} from reply group by staff`), 'x."staffName",x."staffId"')},
       'staffSatisfaction',${list(named(`select staff "staffId",${satisfaction} from rating group by staff`), 'x."staffName",x."staffId"')},
       'quality',(select row_to_json(x) from (select ${quality} from reply) x),
       'satisfaction',(select row_to_json(x) from (select ${satisfaction} from rating) x)
     ) report from bounds b`,
    [...values, period.grain],
  );
  const raw = rows[0].report;
  const replies = await firstReplies(tx, workspace, timeZone, period);
  return {
    raw,
    replies: summed(replies),
    staffReplies: eachPerson(replies),
    combined: combine(raw.piles, home),
  };
}

const latency = (replies: FirstReply[]): Latency => {
  const { count, mean, median } = speedOf(replies.map(({ seconds }) => seconds));
  return { replies: count, meanSeconds: mean, medianSeconds: median };
};

function summed(replies: FirstReply[]): Overview['firstReply'] {
  const inBand = (band: WaitBand) => {
    const [from, upto] = waitBands[band];
    return replies.filter(({ seconds }) => seconds >= from && (upto === null || seconds < upto)).length;
  };
  const handed = speedOf(replies.flatMap(({ held }) => (held === null ? [] : [held])));
  return {
    ...latency(replies),
    under5Minutes: inBand('under5'),
    under15Minutes: inBand('under15'),
    under60Minutes: inBand('under60'),
    atLeast60Minutes: inBand('over60'),
    wholeMedianSeconds: speedOf(replies.map(({ whole }) => whole)).median,
    handover: { replies: handed.count, medianSeconds: handed.median },
  };
}

function eachPerson(replies: FirstReply[]): Overview['staffReplies'] {
  const names = new Map(replies.map(({ staff, name }) => [staff, name]));
  return [...names].map(([staffId, staffName]) => ({
    staffId,
    staffName,
    ...latency(replies.filter(({ staff }) => staff === staffId)),
  }));
}

const noConversion: Conversion = {
  opportunities: 0,
  qualified: 0,
  converted: 0,
  provisional: 0,
  excluded: 0,
};
const noLatency: Latency = { replies: 0, meanSeconds: null, medianSeconds: null };
const noQuality: Quality = { sent: 0, checked: 0, partial: 0, waiting: 0, judged: 0, wrong: 0 };
const noSatisfaction: Satisfaction = { asked: 0, answered: 0, positive: 0, poor: 0, mean: null };

/** Work that nobody is credited with stands last. */
const byName = (left: StaffCredit, right: StaffCredit) =>
  left.staffId === null
    ? 1
    : right.staffId === null
      ? -1
      : (left.staffName ?? '').localeCompare(right.staffName ?? '');

function people(raw: Raw, staffReplies: Overview['staffReplies'], home: string): StaffRow[] {
  const all = [
    staffReplies,
    raw.staffConversion,
    raw.staffWaiting,
    raw.piles,
    raw.staffQuality,
    raw.staffSatisfaction,
  ].flat();
  const ids = new Map(all.map(({ staffId, staffName }) => [staffId, staffName]));
  const of = <T extends StaffCredit>(rows: T[], id: string | null) => rows.find((row) => row.staffId === id);
  return [...ids]
    .map(([staffId, staffName]) => {
      const piles = raw.piles.filter((pile) => pile.staffId === staffId);
      const count = (field: 'orders' | 'refundedOrders' | 'repeatOrders') =>
        piles.reduce((total, pile) => total + pile[field], 0);
      return {
        ...noLatency,
        ...of(staffReplies, staffId),
        ...noConversion,
        ...of(raw.staffConversion, staffId),
        staffId,
        staffName,
        unanswered: of(raw.staffWaiting, staffId)?.unanswered ?? 0,
        orders: count('orders'),
        refundedOrders: count('refundedOrders'),
        repeatOrders: count('repeatOrders'),
        receipts: combine(piles, home),
        quality: of(raw.staffQuality, staffId) ?? noQuality,
        satisfaction: of(raw.staffSatisfaction, staffId) ?? noSatisfaction,
      };
    })
    .sort(byName);
}

export async function overview(actor: string, workspace: string, { compare, ...filters }: ReportFilters) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<Overview> => {
      const { time_zone: zone, currency } = await requireReader(tx, workspace, actor);
      const period = periodOf(filters, zone);
      const { raw, replies, staffReplies, combined } = await read(tx, workspace, zone, currency, period);
      const earlier = previousOf(period);
      const before = compare && (await read(tx, workspace, zone, currency, earlier));
      await auditOnce(tx, workspace, actor, 'report.viewed', `${period.from}/${period.through}`);
      const { piles, staffQuality, staffSatisfaction, staffWaiting, ...shown } = raw;
      return {
        ...shown,
        currency,
        firstReply: replies,
        staffReplies: staffReplies.sort(byName),
        combined,
        staff: people(raw, staffReplies, currency),
        ...(before && {
          previous: {
            from: earlier.from,
            through: earlier.through,
            enquiries: before.raw.enquiries,
            conversion: before.raw.conversion,
            medianSeconds: before.replies.medianSeconds,
            combined: before.combined,
            orders: before.raw.piles.reduce((total, pile) => total + pile.orders, 0),
            quality: before.raw.quality,
            satisfaction: before.raw.satisfaction,
          },
        }),
      };
    },
    'report.view',
  );
}
