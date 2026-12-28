import { z } from 'zod';
import { scoped } from '../db.ts';
import { uuid } from '../http.ts';
import { offShift } from '../next-person.ts';
import { helpersOf } from '../tasks.ts';
import { ages, facts } from './facts.ts';
import {
  factValues,
  filterShape,
  type Journey,
  journeys,
  periodOf,
  requireReader,
  validPeriod,
} from './filters.ts';
import { seen } from '../views.ts';
import { waitsOf } from '../waits.ts';
import { firstReplies, waitBands, type WaitBand } from './replies.ts';

/** Which rows stand behind each number. A name that is not here cannot be asked for. */
const measures = {
  enquiries: ['enquiry', 'true'],
  /** Conversations that an advert started. */
  started: ['enquiry', 'started'],
  replies: ['answer', 'true'],
  handovers: ['answer', 'held is not null'],
  waiting: ['waiting', 'true'],
  opportunities: ['deal', 'true'],
  qualified: ['deal', 'qualified'],
  qualifiedByAd: ['deal', 'qualified and by_ad'],
  converted: ['deal', 'converted'],
  provisional: ['deal', 'provisional'],
  excluded: ['deal', 'excluded_as is not null'],
  /** Open deals as they stand now. */
  standing: ['standing', 'true'],
  idle: ['standing', 'idle'],
  orders: ['sale', 'true'],
  renewals: ['sale', "kind='renewal'"],
  topups: ['sale', "kind='top_up'"],
  repeats: ['sale', 'repeat'],
  refunds: ['sale', 'refunded>0'],
  advertised: ['sale', 'advertised'],
  /** One paid order for each customer of a campaign, or of the ad set or advert that was asked for. */
  payers: [
    'sale',
    `id in (select distinct on (contact_id,campaign_key) id from sale where advertised and amount>refunded
       and ($22::uuid is null or $22 in (set_unit,ad_unit)) order by contact_id,campaign_key,at,id)`,
  ],
  late: ['sale', "verdict='late'"],
  organic: ['sale', "verdict='organic'"],
  otherSource: ['sale', "verdict='other'"],
  unknownSource: ['sale', "verdict='unknown'"],
  matched: ['sale', 'by_hand'],
  paidByHand: ['sale', 'paid_by_hand'],
  followups: ['task', 'at>=(select start_at from bounds) and at<(select end_at from bounds)'],
  overdue: ['task', "status='scheduled' and at<now()"],
  planned: ['task', "status='scheduled'"],
  unowned: ['task', "status='scheduled' and staff is null"],
  lost: ['lost', 'true'],
  reopened: ['lost', 'reopened'],
  recovered: ['lost', 'recovered is not null'],
  sent: ['reply', 'true'],
  judged: ['reply', 'judged'],
  wrong: ['reply', 'wrong'],
  asked: ['rating', 'true'],
  answered: ['rating', 'score is not null'],
  positive: ['rating', 'score>=4'],
  poor: ['rating', 'score<=2'],
} as const;
export type Measure = keyof typeof measures;
export const measureNames = Object.keys(measures) as [Measure, ...Measure[]];

const extra: Record<(typeof measures)[Measure][0], string> = {
  enquiry:
    'null::uuid deal_id,null::text label,null::float8 amount,null::float8 refunded,null::text currency,null::float8 seconds,null::int score,null::text reason',
  answer: 'null::uuid,null::text,null::float8,null::float8,null::text,seconds,null::int,null::text',
  waiting: 'null,null,null,null,null,extract(epoch from now()-at)::float8,null,null',
  deal: 'deal_id,label,null,null,null,null,null,excluded_as',
  standing: 'deal_id,label,null,null,null,extract(epoch from now()-at)::float8,null,null',
  sale: 'deal_id,label,amount::float8,refunded::float8,currency,null,null,kind',
  task: 'deal_id,label,null,null,null,null,null,status',
  lost: 'deal_id,label,null,null,null,null,null,reason',
  reply: 'null,left(label,300),null,null,null,null,null,null',
  rating: 'null,null,null,null,null,null,score,null',
};

/** What else a cell of a report can be about: the item, the campaign, the stage and how long a deal has stood in it. */
const exact: Partial<Record<(typeof measures)[Measure][0], string>> = {
  lost: `array(select x->>'item' from jsonb_array_elements(items) x),campaign_key,stage_id::text,null::text`,
  standing: 'null::text[],null::text,stage_id::text,age',
  sale: 'null::text[],campaign_key,null::text,null::text',
};
/** What people call that item and campaign, for the heading of the list. */
const names: typeof exact = {
  lost: `(select x->>'product' from jsonb_array_elements(items) x where x->>'item'=$14 limit 1),campaign`,
  sale: 'null::text,campaign_name',
};
/** Where the customer of a sale came from the first time and the last time. */
const ends: typeof exact = { sale: 'first_source,last_source' };
/** Which ad set and advert brought it, where the visit said so. */
const units: typeof exact = {
  enquiry: 'set_unit,ad_unit',
  answer: 'set_unit,ad_unit',
  deal: 'set_unit,ad_unit',
  sale: 'set_unit,ad_unit',
};
/** What only a lost deal has. */
const loss = `json_build_object('item',items->0->>'product','also',array(select x->>'product' from jsonb_array_elements(items-0) x),'campaign',campaign,'stageId',stage_id,'stage',stage,
  'journey',coalesce(journey,'unknown'),'reopened',reopened,'recovered',recovered is not null)`;
/** `none` asks for the rows that have no value. */
const key = z.string().min(1).max(400).optional();

export const recordFilters = z
  .object({
    ...filterShape,
    measure: z.enum(measureNames),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    reason: z.string().min(1).max(140).optional(),
    item: key,
    came: key,
    stage: key,
    age: z.enum(ages).optional(),
    waited: z.enum(Object.keys(waitBands) as [WaitBand, ...WaitBand[]]).optional(),
    first: z.enum(journeys).optional(),
    last: z.enum(journeys).optional(),
    /** An ad set or an advert. */
    unit: uuid.optional(),
    cursor: z.coerce.number().int().min(0).max(10_000).default(0),
  })
  .strict()
  .refine(validPeriod);

export type ReportRecord = {
  id: string;
  conversation_id: string;
  deal_id: string | null;
  customer: string;
  staff: string | null;
  /** Whether that person has left, is off shift or is busy, so somebody else may have to do it. */
  absent: 'left' | 'off' | 'away' | null;
  at: string;
  label: string | null;
  amount: number | null;
  refunded: number | null;
  currency: string | null;
  seconds: number | null;
  /** A new enquiry that needed a person and has had no reply. Left out in every other row. */
  unanswered?: boolean;
  score: number | null;
  reason: string | null;
  lost: {
    item: string | null;
    /** What else was in the last offer. */
    also: string[];
    campaign: string | null;
    stageId: string | null;
    stage: string | null;
    journey: Journey;
    reopened: boolean;
    recovered: boolean;
  } | null;
  /** A paid order, whose evidence can be opened. */
  paid: boolean;
  /** Who can be given this follow-up. Left out where the rows are not follow-ups, and in a file. */
  helpers?: string[];
};
const pageSize = 50;

/** What the rows behind a number are, which decides what can be said about each. */
export const sourceOf = (measure: Measure) => measures[measure][0];

export function reportRecords(
  actor: string,
  workspace: string,
  filters: z.infer<typeof recordFilters>,
  most = pageSize,
) {
  uuid.parse(workspace);
  const {
    measure,
    currency,
    reason,
    item,
    came,
    stage,
    age,
    waited,
    first,
    last,
    unit,
    cursor: offset,
    ...asked
  } = filters;
  const [source, wanted] = measures[measure];
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { time_zone: zone } = await requireReader(tx, workspace, actor);
      await seen(tx, workspace, actor, 'list', 'records');
      const period = periodOf(asked, zone);
      const replies = source === 'answer' && (await firstReplies(tx, workspace, zone, period));
      const { rows } = await tx.query<
        ReportRecord & {
          total: number;
          product: string | null;
          campaign: string | null;
          advert: string | null;
        }
      >(
        `with ${facts}, ${
          replies
            ? `answer as (select conversation::text id,conversation conversation_id,x.* from jsonb_to_recordset($23::jsonb)
                x(conversation uuid,at timestamptz,staff text,seconds float8,held float8,set_unit uuid,ad_unit uuid)), `
            : ''
        }found (id,conversation_id,at,person,deal_id,label,amount,refunded,currency,seconds,score,reason,item,came,stage,age,product,campaign,first,last,set_unit,ad_unit,lost) as (
           select id,conversation_id,at,staff,${extra[source]},${exact[source] ?? 'null::text[],null::text,null::text,null::text'},${names[source] ?? 'null::text,null::text'},${ends[source] ?? 'null::text,null::text'},${units[source] ?? 'null::uuid,null::uuid'},${source === 'lost' ? loss : 'null::json'}
           from ${source} where ${wanted}
         ) select f.id,f.conversation_id,f.deal_id,n.name customer,o.name staff,
             case when o.revoked_at is not null then 'left' when ${offShift('o')} then 'off' when o.away_since is not null then 'away' end absent,f.at,f.label,f.amount,f.refunded,f.currency,
             f.seconds,f.score,f.reason,f.lost,${source === 'sale'} paid,f.product,f.campaign,
             (select u.name from ad_units u where u.workspace_id=$1 and u.id=$22) advert,(count(*) over ())::int total
         from found f join conversations c on c.workspace_id=$1 and c.id=f.conversation_id
           join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id)
           left join memberships o on o.workspace_id=$1 and o.user_id=f.person
         where ($11::text is null or f.currency=$11) and ($12::text is null or f.reason=$12)
           and ($14::text is null or $14=any(f.item) or ($14='none' and coalesce(cardinality(f.item),0)=0)) and ($15::text is null or coalesce(f.came,'none')=$15)
           and ($16::text is null or coalesce(f.stage,'none')=$16) and ($17::text is null or f.age=$17)
           and ($20::text is null or f.first=$20) and ($21::text is null or f.last=$21)
           and ($22::uuid is null or $22 in (f.set_unit,f.ad_unit))
           and ($18::float8 is null or f.seconds::float8>=$18) and ($19::float8 is null or f.seconds::float8<$19)
         order by f.at desc,f.id limit ${most + 1} offset $13`,
        [
          ...factValues(workspace, zone, period),
          currency ?? null,
          reason ?? null,
          offset,
          item ?? null,
          came ?? null,
          stage ?? null,
          age ?? null,
          ...(waited ? waitBands[waited] : [null, null]),
          first ?? null,
          last ?? null,
          unit ?? null,
          ...(replies ? [JSON.stringify(replies)] : []),
        ],
      );
      const shown = rows.slice(0, most);
      if (source === 'enquiry' && shown.length) {
        const chats = new Map(shown.map((row) => [row.conversation_id, row]));
        for (const { conversation, first, reply, working } of await waitsOf(tx, workspace, {
          chats: [...chats.keys()],
        }))
          if (first) {
            const row = chats.get(conversation)!;
            if (reply) row.seconds = working;
            row.unanswered = !reply;
          }
      }
      const helpers =
        source === 'task' && most === pageSize
          ? await helpersOf(
              tx,
              shown.map(({ id }) => id),
            )
          : null;
      return {
        measure,
        from: period.from,
        through: period.through,
        total: rows[0]?.total ?? 0,
        /** The item and the campaign that were asked for, by name. Null when there are none or nothing was found. */
        about: {
          item: item ? (rows[0]?.product ?? null) : null,
          came: came ? (rows[0]?.campaign ?? null) : null,
          unit: unit ? (rows[0]?.advert ?? null) : null,
        },
        rows: shown.map(({ total, product, campaign, advert, ...row }): ReportRecord => ({
          ...row,
          ...(helpers && { helpers: helpers.get(row.id) ?? [] }),
        })),
        next: rows.length > most ? String(offset + most) : null,
      };
    },
    'report.records',
  );
}
export type RecordPage = Awaited<ReturnType<typeof reportRecords>>;
