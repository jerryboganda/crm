import { z } from 'zod';
import { scoped } from '../db.ts';
import { uuid } from '../http.ts';
import { facts } from './facts.ts';
import { factValues, filterShape, periodOf, requireReader, validPeriod } from './filters.ts';

/** Which rows stand behind each number. A name that is not here cannot be asked for. */
const measures = {
  enquiries: ['enquiry', 'true'],
  replies: ['enquiry', 'answered_at is not null'],
  handovers: ['enquiry', 'given_at is not null'],
  waiting: ['waiting', 'true'],
  opportunities: ['deal', 'true'],
  qualified: ['deal', 'qualified'],
  converted: ['deal', 'converted'],
  provisional: ['deal', 'provisional'],
  excluded: ['deal', 'excluded_as is not null'],
  orders: ['sale', 'true'],
  renewals: ['sale', "kind='renewal'"],
  topups: ['sale', "kind='top_up'"],
  repeats: ['sale', 'repeat'],
  refunds: ['sale', 'refunded>0'],
  advertised: ['sale', 'advertised'],
  followups: ['task', 'at>=(select start_at from bounds) and at<(select end_at from bounds)'],
  overdue: ['task', "status='scheduled' and at<now()"],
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
    'null::uuid deal_id,null::text label,null::float8 amount,null::float8 refunded,null::text currency,extract(epoch from answered_at-at)::float8 seconds,null::int score,null::text reason',
  waiting: 'null,null,null,null,null,extract(epoch from now()-at)::float8,null,null',
  deal: 'deal_id,label,null,null,null,null,null,excluded_as',
  sale: 'deal_id,label,amount::float8,refunded::float8,currency,null,null,kind',
  task: 'deal_id,label,null,null,null,null,null,status',
  lost: 'deal_id,label,null,null,null,null,null,reason',
  reply: 'null,left(label,300),null,null,null,null,null,null',
  rating: 'null,null,null,null,null,null,score,null',
};

export const recordFilters = z
  .object({
    ...filterShape,
    measure: z.enum(measureNames),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    reason: z.string().min(1).max(140).optional(),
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
  at: string;
  label: string | null;
  amount: number | null;
  refunded: number | null;
  currency: string | null;
  seconds: number | null;
  score: number | null;
  reason: string | null;
};
const pageSize = 50;

export function reportRecords(actor: string, workspace: string, filters: z.infer<typeof recordFilters>) {
  uuid.parse(workspace);
  const { measure, currency, reason, cursor: offset, ...asked } = filters;
  const [source, wanted] = measures[measure];
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { time_zone: zone } = await requireReader(tx, workspace, actor);
      const period = periodOf(asked, zone);
      const { rows } = await tx.query<ReportRecord & { total: number }>(
        `with ${facts}, found (id,conversation_id,at,person,deal_id,label,amount,refunded,currency,seconds,score,reason) as (
           select id,conversation_id,at,staff,${extra[source]} from ${source} where ${wanted}
         ) select f.id,f.conversation_id,f.deal_id,n.name customer,s.name staff,f.at,f.label,f.amount,f.refunded,f.currency,
             f.seconds,f.score,f.reason,(count(*) over ())::int total
         from found f join conversations c on c.workspace_id=$1 and c.id=f.conversation_id
           join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id)
           left join memberships s on s.workspace_id=$1 and s.user_id=f.person
         where ($11::text is null or f.currency=$11) and ($12::text is null or f.reason=$12)
         order by f.at desc,f.id limit ${pageSize + 1} offset $13`,
        [...factValues(workspace, zone, period), currency ?? null, reason ?? null, offset],
      );
      return {
        measure,
        from: period.from,
        through: period.through,
        total: rows[0]?.total ?? 0,
        rows: rows.slice(0, pageSize).map(({ total, ...row }): ReportRecord => row),
        next: rows.length > pageSize ? String(offset + pageSize) : null,
      };
    },
    'report.records',
  );
}
export type RecordPage = Awaited<ReturnType<typeof reportRecords>>;
