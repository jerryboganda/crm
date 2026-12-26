import { z } from 'zod';
import { fill } from '../../app/fill.ts';
import { ar, en } from '../../app/language.ts';
import { stageLabels } from '../../app/stages.ts';
import { inScope, isColleague, isOwnTeam, membership, type Membership, nameOf, teamOf } from '../access.ts';
import { readTeamAttendance, type TeamMemberDay, teamQuery } from '../attendance.ts';
import { costFilters, readCosts } from '../charges/costs.ts';
import { marketName } from '../charges/markets.ts';
import type { Tally } from '../charges/tally.ts';
import { marketingIn } from '../consent.ts';
import {
  checkFilters,
  type CustomField,
  type FieldFilter,
  fieldFilters,
  fieldsInUse,
  fieldsMatch,
  type FieldValue,
  meetsFilters,
  valuesOf,
} from '../custom-fields.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { searchPatterns } from '../inbox.ts';
import { PermanentFailure } from '../jobs.ts';
import { hasLabel, labelNames } from '../labels.ts';
import { readSales, salesFilters } from '../sales.ts';
import { major, type Column, type Report, type Sheet, type Value } from '../sheets.ts';
import { listStages } from '../stages.ts';
import { readTargets, targetFilters, type TargetRow } from '../targets.ts';
import { type AdvertRow, advertReport } from './adverts.ts';
import { campaignReport, seesCampaign } from './campaigns.ts';
import type { Figures } from './costs.ts';
import { ages, facts } from './facts.ts';
import { factValues, filterShape, type Journey, periodOf, previousOf, validPeriod } from './filters.ts';
import { lossReport, type LossRow } from './losses.ts';
import { overview } from './overview.ts';
import { type Measure, recordFilters, reportRecords, sourceOf } from './records.ts';
import {
  personSummary,
  resultFilters,
  type ResultRow,
  summaryFilters,
  taskStates,
  teamResults,
} from './results.ts';
import { readSaved, savedFilters, type SavedReport } from './saved.ts';
import { stalledReport } from './stalled.ts';
import {
  ageLabels,
  costGaps,
  countedNow,
  figureLabels,
  journeyLabels,
  lossReasons,
  lossSplits,
  lostItems,
  measureLabels,
  recordReasons,
  sourceLabels,
  waitLabels,
} from './words.ts';

export const reportKinds = [
  'sales',
  'customers',
  'staff',
  'overview',
  'campaigns',
  'stalled',
  'losses',
  'records',
  'deals',
  'targets',
  'attendance',
  'costs',
  'results',
  'summary',
  'saved',
] as const;
export type ReportKind = (typeof reportKinds)[number];
export type Format = 'csv' | 'xlsx' | 'page';
export const rowLimit = 100_000;
/** More than this is a book nobody prints, and a page that a browser struggles to lay out. */
export const pageLimit = 5000;

const reportShape = z.object({ ...filterShape, compare: z.enum(['previous']).optional() }).strict();
const { from, through, grain, channel, team } = filterShape;
/** The address of the list or report on the screen, checked by the same rules. */
export const filtersFor = {
  sales: z.object(filterShape).strict().refine(validPeriod),
  customers: z
    .object({
      ...{ from, through, grain, channel, team },
      q: z.string().trim().max(140).optional(),
      label: uuid.optional(),
      fields: z
        .string()
        .max(8000)
        .transform((text, context) => {
          try {
            return JSON.parse(text) as unknown;
          } catch {
            context.addIssue({ code: 'custom' });
            return z.NEVER;
          }
        })
        .pipe(fieldFilters)
        .optional(),
    })
    .strict()
    .refine(validPeriod),
  staff: reportShape.refine(validPeriod),
  overview: reportShape.refine(validPeriod),
  campaigns: reportShape.refine(validPeriod),
  stalled: reportShape.refine(validPeriod),
  losses: reportShape.refine(validPeriod),
  records: recordFilters,
  deals: salesFilters,
  targets: targetFilters,
  attendance: teamQuery.strict(),
  costs: costFilters,
  results: resultFilters,
  summary: summaryFilters,
  saved: savedFilters,
} satisfies Record<ReportKind, z.ZodType>;

type Text = typeof en;
type Ask = {
  actor: string;
  workspace: string;
  locale: 'en' | 'ar';
  format: Format;
  /** Whole phone numbers and addresses. */
  full: boolean;
};
type Setting = Ask & {
  t: Text;
  member: Membership;
  day: (date: string) => string;
  moment: (at: string | Date) => string;
  stageName: (id: string | null, kind: string | null) => string;
  person: (name: string | null) => string;
};
type Line = [label: string, value: string];
type Built = {
  title: string;
  about: Line[];
  sheets: Sheet[];
  /** How many things the file lists. A report of figures has no such number. */
  counted?: number;
};

export const maskPhone = (value: string) =>
  `${value.slice(0, 3)}${'*'.repeat(Math.max(3, value.length - 6))}${value.slice(-3)}`;
export const maskEmail = (value: string) => value.replace(/^(.).*(@.+)$/, '$1***$2');

const when = (at: string | Date | null | undefined): Value =>
  at ? { at: new Date(at).toISOString() } : null;
const money = (minor: number, currency: string): Value => ({ money: minor, currency });
const share = (part: number, whole: number): Value => (whole ? { share: [part, whole] } : null);
const seconds = (value: number | null): Value => (value === null ? null : { seconds: value });
const add = <T>(rows: T[], of: (row: T) => number) => rows.reduce((total, row) => total + of(row), 0);

/** A column with how to read it from a row, so that a heading cannot come to stand over another column. */
type Field<T> = Column & { read: (row: T) => Value };
const field = <T>(key: string, label: string, read: (row: T) => Value, aside = false): Field<T> => ({
  key,
  label,
  read,
  ...(aside && { aside }),
});
const sheetOf = <T>(title: string, fields: Field<T>[], rows: T[], totals?: Value[][]): Sheet => ({
  title,
  columns: fields.map(({ read, ...column }) => column),
  rows: rows.map((row) => fields.map(({ read }) => read(row))),
  ...(totals?.length && { totals }),
});
/** A last line that says what the columns come to, in their places. */
const totalLine = <T>(fields: Field<T>[], name: string, values: Record<string, Value>): Value[] =>
  fields.map(({ key }, index) => (index ? (values[key] ?? null) : name));

/** The sums of each currency on a line of its own. */
function perCurrency<T extends { currency: string | null }>(
  t: Text,
  fields: Field<T>[],
  rows: T[],
  sums: Record<string, (row: T) => number>,
) {
  const currencies = [...new Set(rows.flatMap(({ currency }) => currency ?? []))].sort();
  return currencies.map((currency) => {
    const own = rows.filter((row) => row.currency === currency);
    return totalLine(fields, t.payTotal, {
      currency,
      ...Object.fromEntries(Object.entries(sums).map(([key, of]) => [key, money(add(own, of), currency)])),
    });
  });
}

const yesNo = (t: Text, value: boolean): Value => ({
  code: value ? 'yes' : 'no',
  word: value ? t.fileYes : t.fileNo,
});
const coded = (t: Text, code: string, words: Record<string, keyof Text>): Value => ({
  code,
  word: Object.hasOwn(words, code) ? t[words[code]] : code,
});
const journeyOf = (t: Text, journey: string | null) => coded(t, journey ?? 'unknown', journeyLabels);

const originWords: Record<string, keyof Text> = {
  checkout: 'fileByCheckout',
  merchant: 'fileBySite',
  manual: 'fileByHand',
};
const kindWords: Record<string, keyof Text> = {
  initial: 'fileFirstSale',
  renewal: 'kindRenewal',
  top_up: 'kindTopUp',
};
const consentWords: Record<string, keyof Text> = {
  'opt-in': 'fileAgreed',
  'opt-out': 'fileDeclined',
  none: 'fileNotAsked',
};

type Asked<K extends ReportKind> = z.infer<(typeof filtersFor)[K]>;

async function sales(tx: Transaction, set: Setting, filters: Asked<'sales'>): Promise<Built> {
  const { t, member, workspace } = set;
  type Sale = {
    id: string;
    customer: string;
    label: string;
    kind: string;
    at: Date;
    amount: number;
    refunded: number;
    currency: string;
    staff: string | null;
    team: string | null;
    channel: string;
    journey: string | null;
    campaign: string | null;
    origin: string;
    reference: string | null;
  };
  const { rows } = await tx.query<Sale>(
    `with ${facts} select x.id,x.reference,n.name customer,x.label,x.kind,x.at,x.amount::float8,x.refunded::float8,x.currency,s.name staff,
       t.name team,c.channel,x.journey,coalesce(g.name,x.campaign_name) campaign,x.origin
     from sale x join conversations c on c.workspace_id=$1 and c.id=x.conversation_id
       join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id)
       left join teams t on (t.workspace_id,t.id)=(c.workspace_id,c.team_id) and t.archived_at is null
       left join campaigns g on g.workspace_id=$1 and g.id=x.campaign_id
       left join memberships s on s.workspace_id=$1 and s.user_id=x.staff order by x.at,x.id limit ${rowLimit + 1}`,
    factValues(workspace, member.time_zone, periodOf(filters, member.time_zone)),
  );
  const fields: Field<Sale>[] = [
    field('order', t.fileOrder, ({ id }) => id),
    // Finance sees money and no names.
    ...(member.role === 'finance' ? [] : [field<Sale>('customer', t.fileCustomer, (row) => row.customer)]),
    field('item', t.repByItem, ({ label }) => label),
    field('kind', t.fileKind, ({ kind }) => coded(t, kind, kindWords)),
    field('paid_at', t.filePaidAt, ({ at }) => when(at)),
    field('currency', t.currency, ({ currency }) => currency, true),
    field('amount', t.repGross, ({ amount, currency }) => money(amount, currency)),
    field('refunded', t.repRefunded, ({ refunded, currency }) => money(refunded, currency)),
    field('net', t.net, ({ amount, refunded, currency }) => money(amount - refunded, currency)),
    field('credited_to', t.repPerson, ({ staff }) => staff),
    field('team', t.assignedTeam, ({ team }) => team, true),
    field(
      'channel',
      t.channel,
      ({ channel }) => ({ code: channel, word: channel === en.original ? t.original : channel }),
      true,
    ),
    field('source', t.repSource, ({ journey }) => journeyOf(t, journey), true),
    field('campaign', t.repCampaign, ({ campaign }) => campaign, true),
    field('recorded', t.fileRecordedBy, ({ origin }) => coded(t, origin, originWords), true),
    field('reference', t.paymentReference, ({ reference }) => reference, true),
  ];
  const totals = perCurrency(t, fields, rows, {
    amount: ({ amount }) => amount,
    refunded: ({ refunded }) => refunded,
    net: ({ amount, refunded }) => amount - refunded,
  });
  return {
    title: t.fileSales,
    about: [],
    sheets: [sheetOf(t.fileSales, fields, rows, totals)],
    counted: rows.length,
  };
}

async function customers(tx: Transaction, set: Setting, filters: Asked<'customers'>): Promise<Built> {
  const { t, member, workspace, full, locale } = set;
  const own = await fieldsInUse(tx);
  const { pattern, digits } = searchPatterns(filters.q);
  const asked = await checkFilters(tx, filters.fields ?? []);
  type Customer = {
    id: string;
    name: string;
    phones: string[];
    emails: string[];
    country: string | null;
    language: string | null;
    time_zone: string | null;
    fields: Record<string, FieldValue>;
    interests: string[];
    labels: string[];
    created_at: Date;
    last_at: Date | null;
    chats: number;
    deals: number;
    orders: number;
    net: { currency: string; net: number }[];
    marketing: string | null;
  };
  // Without dates this is everyone, because a customer list for one week is rarely what somebody wants.
  const { rows } = await tx.query<Customer>(
    `select n.id,n.name,n.country,n.language,n.time_zone,n.interests,${labelNames('n')} labels,n.created_at,${valuesOf('n')} fields,
       array(select value from contact_identities i where i.workspace_id=$1 and i.contact_id=n.id and i.kind='phone' order by value) phones,
       array(select value from contact_identities i where i.workspace_id=$1 and i.contact_id=n.id and i.kind='email' order by value) emails,
       c.last_at,c.chats,c.deals,coalesce(o.orders,0) orders,coalesce(o.net,'[]'::json) net,
       ${marketingIn('select unnest(c.ids)')} marketing
     from contacts n join lateral (select max(coalesce(c.last_message_at,c.created_at)) last_at,count(*)::int chats,array_agg(c.id) ids,
         sum((select count(*) from opportunities p where p.workspace_id=$1 and p.conversation_id=c.id))::int deals
       from conversations c where c.workspace_id=$1 and c.contact_id=n.id and ${inScope('c')}
         and ($4::text is null or c.channel=$4) and ($5::text is null or c.team_id::text=$5 or ($5='none' and ${teamOf('c')} is null))) c on c.chats>0
     left join lateral (select sum(k)::int orders,json_agg(json_build_object('currency',currency,'net',net) order by currency) net from (
         select q.currency,count(*) k,sum(q.amount-o.refunded)::float8 net from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
           join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
         where o.workspace_id=$1 and p.conversation_id=any(c.ids) and o.settled_at is not null group by q.currency) s) o on true
     where n.workspace_id=$1 and n.erased_at is null and ($2::date is null or n.created_at>=$2::date::timestamp at time zone $6)
       and ($3::date is null or n.created_at<($3::date+1)::timestamp at time zone $6)
       and ($7::text is null or n.name ilike $7 or exists (select 1 from contact_identities i where i.contact_id=n.id
           and ((i.kind='email' and i.verified_at is not null and i.value ilike $7)
             or (i.kind='phone' and regexp_replace(i.value,'\\D','','g') like $8))) or ${fieldsMatch('n', '$7')})
       and ${meetsFilters('n', '$9::jsonb')} and ($10::uuid is null or ${hasLabel('n', 'array[$10::uuid]')})
     order by n.created_at,n.id limit ${rowLimit + 1}`,
    [
      workspace,
      filters.from ?? null,
      filters.through ?? null,
      filters.channel ?? null,
      filters.team ?? null,
      member.time_zone,
      pattern,
      digits,
      JSON.stringify(asked),
      filters.label ?? null,
    ],
  );
  const currencies = [...new Set(rows.flatMap(({ net }) => net.map(({ currency }) => currency)))].sort();
  const paid = (row: Customer, currency: string) => row.net.find((one) => one.currency === currency)?.net;
  const list = (values: string[]) => values.join(' / ');
  const fields: Field<Customer>[] = [
    field('customer_id', t.fileCustomerId, ({ id }) => id, true),
    field('name', t.name, ({ name }) => name),
    field('phones', t.phone, ({ phones }) => list(full ? phones : phones.map(maskPhone))),
    field('emails', t.fileEmails, ({ emails }) => list(full ? emails : emails.map(maskEmail))),
    field('country', t.country, ({ country }) => country),
    field('language', t.displayLanguage, ({ language }) => language, true),
    field('time_zone', t.customerZone, ({ time_zone }) => time_zone, true),
    field('interests', t.interests, ({ interests }) => list(interests), true),
    field('labels', t.labels, ({ labels }) => list(labels)),
    field('first_seen', t.fileFirstSeen, ({ created_at }) => when(created_at)),
    field('last_message', t.fileLastMessage, ({ last_at }) => when(last_at)),
    field('conversations', t.conversations, ({ chats }) => chats, true),
    field('opportunities', t.repOpportunities, ({ deals }) => deals, true),
    field('paid_orders', t.repPaidOrders, ({ orders }) => orders),
    // One text for the program that reads the file, and a column of numbers for each currency for a person.
    ...(set.format === 'csv'
      ? [
          field<Customer>('net_receipts', t.net, ({ net }) =>
            list(net.map((one) => `${one.currency} ${major(one.net, one.currency)}`)),
          ),
        ]
      : currencies.map((currency) =>
          field<Customer>(`net_${currency}`, fill(t.fileNetIn, { currency }), (row) => {
            const minor = paid(row, currency);
            return minor === undefined ? null : money(minor, currency);
          }),
        )),
    field(
      'marketing_consent',
      t.fileMarketing,
      ({ marketing }) => coded(t, marketing ?? 'none', consentWords),
      true,
    ),
    ...own.map(({ key, type, options, ...names }) =>
      field<Customer>(
        key,
        names[locale],
        (row) => {
          const value = row.fields[key] ?? null;
          const option = options.find((one) => one.value === value);
          if (option) return { code: option.en, word: option[locale] };
          return type === 'date' && typeof value === 'string' ? { day: value } : value;
        },
        true,
      ),
    ),
  ];
  const totals = rows.length
    ? [
        totalLine(fields, t.payTotal, {
          conversations: add(rows, ({ chats }) => chats),
          opportunities: add(rows, ({ deals }) => deals),
          paid_orders: add(rows, ({ orders }) => orders),
          ...Object.fromEntries(
            currencies.map((currency) => [
              `net_${currency}`,
              money(
                add(rows, (row) => paid(row, currency) ?? 0),
                currency,
              ),
            ]),
          ),
        }),
      ]
    : [];
  return {
    title: t.customers,
    about: [],
    sheets: [sheetOf(t.customers, fields, rows, totals)],
    counted: rows.length,
  };
}

const figureFields = (t: Text, compared: boolean) => [
  field<Figure>('figure', t.fileFigure, ({ key, label }) => ({ code: key, word: label })),
  field<Figure>(
    'currency',
    t.currency,
    ({ now }) => (now !== null && typeof now === 'object' && 'money' in now ? now.currency : null),
    true,
  ),
  field<Figure>('value', t.fileValue, ({ now }) => now),
  ...(compared ? [field<Figure>('before', t.fileBefore, ({ before }) => before ?? null)] : []),
];
type Figure = { key: string; label: string; now: Value; before?: Value };

async function whole(set: Setting, filters: Asked<'overview'>): Promise<Built> {
  const { t, actor, workspace } = set;
  const report = await overview(actor, workspace, filters);
  const { conversion, firstReply, pending, combined, kinds, quality, satisfaction, previous } = report;
  const orders = kinds.initial + kinds.renewal + kinds.top_up;
  const good = ({ judged, wrong }: typeof quality) => share(judged - wrong, judged);
  const line = (key: string, label: string, now: Value, before?: Value): Figure => ({
    key,
    label,
    now,
    before,
  });
  const figures = [
    line('enquiries', t.newEnquiries, report.enquiries, previous?.enquiries),
    line('first_replies', t.repAnswered, firstReply.replies),
    line(
      'median_first_reply_seconds',
      t.repWait,
      seconds(firstReply.medianSeconds),
      previous && seconds(previous.medianSeconds),
    ),
    line('mean_first_reply_seconds', t.repMean, seconds(firstReply.meanSeconds)),
    line('median_seconds_since_first_message', t.repWholeWait, seconds(firstReply.wholeMedianSeconds)),
    line('median_seconds_after_handover', t.repHandover, seconds(firstReply.handover.medianSeconds)),
    line('replies_under_5_minutes', t.repUnder5, firstReply.under5Minutes),
    line('replies_under_15_minutes', t.repUnder15, firstReply.under15Minutes),
    line('replies_under_60_minutes', t.repUnder60, firstReply.under60Minutes),
    line('replies_over_60_minutes', t.repOver60, firstReply.atLeast60Minutes),
    line('opportunities', t.repOpportunities, conversion.opportunities, previous?.conversion.opportunities),
    line('excluded', t.repLeftOut, conversion.excluded, previous?.conversion.excluded),
    line('qualified', t.repQualified, conversion.qualified, previous?.conversion.qualified),
    line('paid', t.recConverted, conversion.converted, previous?.conversion.converted),
    line(
      'conversion',
      t.repConversion,
      share(conversion.converted, conversion.qualified),
      previous && share(previous.conversion.converted, previous.conversion.qualified),
    ),
    line('less_than_30_days_to_pay', t.recProvisional, conversion.provisional),
    line(
      'net_receipts',
      t.net,
      money(combined.netMinor, combined.currency),
      previous && money(previous.combined.netMinor, previous.combined.currency),
    ),
    line('paid_orders', t.repPaidOrders, orders, previous?.orders),
    line('renewals', t.renewals, kinds.renewal),
    line('top_ups', t.topUps, kinds.top_up),
    line('repeat_orders', t.repRepeat, kinds.repeat),
    line('waiting_now', t.repWaiting, pending.unanswered),
    line('overdue_followups', t.repOverdue, pending.overdueTasks),
    line('followups_without_an_owner', t.repNoOwner, pending.unownedTasks),
    line('replies_sent', t.recSent, quality.sent, previous?.quality.sent),
    line('replies_judged', t.recJudged, quality.judged, previous?.quality.judged),
    line('replies_with_an_error', t.recWrong, quality.wrong, previous?.quality.wrong),
    line('replies_without_an_error', t.repGoodReplies, good(quality), previous && good(previous.quality)),
    line('surveys_asked', t.recAsked, satisfaction.asked, previous?.satisfaction.asked),
    line('surveys_answered', t.recAnswered, satisfaction.answered, previous?.satisfaction.answered),
    line(
      'positive_share',
      t.repGoodRatings,
      share(satisfaction.positive, satisfaction.answered),
      previous && share(previous.satisfaction.positive, previous.satisfaction.answered),
    ),
    line('poor_ratings', t.repPoor, satisfaction.poor, previous?.satisfaction.poor),
  ];
  type Pile = (typeof report.receipts)[number];
  const receipts: Field<Pile>[] = [
    field('currency', t.currency, ({ currency }) => currency),
    field('paid_orders', t.repPaidOrders, ({ orders }) => orders),
    field('amount', t.repGross, (row) => money(Number(row.grossMinor), row.currency)),
    field('refunded', t.repRefunded, (row) => money(Number(row.refundsMinor), row.currency)),
    field('net', t.net, (row) => money(Number(row.netMinor), row.currency)),
  ];
  type Bucket = (typeof report.buckets)[number];
  const days: Field<Bucket>[] = [
    field('date', report.grain === 'week' ? t.repWeek : t.repDay, ({ date }) => ({ day: date })),
    field('enquiries', t.newEnquiries, (row) => row.enquiries),
    field('opportunities', t.repOpportunities, (row) => row.opportunities),
    field('paid_orders', t.repPaidOrders, (row) => row.settledOrders),
    field('followups_due', t.repFollowups, (row) => row.followupsDue),
  ];
  return {
    title: t.repWhole,
    about: missing(t, combined.missing),
    sheets: [
      sheetOf(t.fileFigures, figureFields(t, !!previous), figures),
      sheetOf(
        t.repReceipts,
        receipts,
        report.receipts,
        report.receipts.length > 1
          ? [
              totalLine(receipts, fill(t.repCombined, { currency: combined.currency }), {
                paid_orders: orders,
                amount: money(combined.grossMinor, combined.currency),
                refunded: money(combined.refundsMinor, combined.currency),
                net: money(combined.netMinor, combined.currency),
              }),
            ]
          : [],
      ),
      sheetOf(t.repActivity, days, report.buckets, [
        totalLine(days, t.payTotal, {
          enquiries: add(report.buckets, (row) => row.enquiries),
          opportunities: add(report.buckets, (row) => row.opportunities),
          paid_orders: add(report.buckets, (row) => row.settledOrders),
          followups_due: add(report.buckets, (row) => row.followupsDue),
        }),
      ]),
    ],
  };
}

/** A figure in one currency says which money it leaves out. */
const missing = (t: Text, currencies: string[]): Line[] =>
  currencies.length ? [[t.fileMissingRates, currencies.join(', ')]] : [];

async function people(set: Setting, filters: Asked<'staff'>): Promise<Built> {
  const { t, actor, workspace } = set;
  const report = await overview(actor, workspace, filters);
  type Person = Omit<(typeof report.staff)[number], 'staffId'>;
  const fields: Field<Person>[] = [
    // The one word of a program's file that was there before the file had words of its own.
    field(
      'person',
      t.repPerson,
      ({ staffName }) => staffName ?? { code: 'nobody credited', word: t.repNobody },
    ),
    field('first_replies', t.repFirstReplies, ({ replies }) => replies),
    field('median_first_reply_seconds', t.repWait, ({ medianSeconds }) => seconds(medianSeconds)),
    field('mean_first_reply_seconds', t.repMean, ({ meanSeconds }) => seconds(meanSeconds), true),
    field('waiting_now', t.repWaitingNow, ({ unanswered }) => unanswered),
    field('opportunities', t.repOpportunities, (row) => row.opportunities, true),
    field('excluded', t.repAside, ({ excluded }) => excluded, true),
    field('qualified', t.repQualified, ({ qualified }) => qualified),
    field('paid', t.recConverted, ({ converted }) => converted),
    field('less_than_30_days_to_pay', t.recProvisional, ({ provisional }) => provisional, true),
    field('conversion', t.repConversion, ({ converted, qualified }) => share(converted, qualified)),
    field('paid_orders', t.repPaidOrders, ({ orders }) => orders),
    field('repeat_orders', t.repRepeatOrders, ({ repeatOrders }) => repeatOrders, true),
    field('refunded_orders', t.repRefundedOrders, ({ refundedOrders }) => refundedOrders),
    field('currency', t.currency, ({ receipts }) => receipts.currency, true),
    field('net_receipts', t.net, ({ receipts }) => money(receipts.netMinor, receipts.currency)),
    field(
      'currencies_without_a_rate',
      t.fileMissingRates,
      ({ receipts }) => receipts.missing.join(' / '),
      true,
    ),
    field('replies_sent', t.recSent, ({ quality }) => quality.sent, true),
    field('replies_judged', t.recJudged, ({ quality }) => quality.judged, true),
    field('replies_with_an_error', t.recWrong, ({ quality }) => quality.wrong, true),
    field('surveys_asked', t.recAsked, ({ satisfaction }) => satisfaction.asked, true),
    field('surveys_answered', t.recAnswered, ({ satisfaction }) => satisfaction.answered, true),
    field('positive_share', t.repGoodRatings, ({ satisfaction }) =>
      share(satisfaction.positive, satisfaction.answered),
    ),
  ];
  const everyone: Person = {
    ...report.firstReply,
    ...report.conversion,
    staffName: t.repEveryone,
    unanswered: report.pending.unanswered,
    orders: add(report.staff, ({ orders }) => orders),
    refundedOrders: add(report.staff, ({ refundedOrders }) => refundedOrders),
    repeatOrders: report.kinds.repeat,
    receipts: report.combined,
    quality: report.quality,
    satisfaction: report.satisfaction,
  };
  return {
    title: t.repTeamResults,
    about: missing(t, report.combined.missing),
    sheets: [sheetOf(t.repTeamResults, fields, report.staff, [fields.map(({ read }) => read(everyone))])],
    counted: report.staff.length,
  };
}

async function adverts(set: Setting, filters: Asked<'campaigns'>): Promise<Built> {
  const { t, actor, workspace } = set;
  const report = await campaignReport(actor, workspace, { ...filters, compare: undefined });
  const { campaigns, spendCompares, currency, receipts } = report;
  type Campaign = (typeof campaigns)[number];
  const spent = [...new Set(campaigns.flatMap(({ spend }) => spend.map((one) => one.currency)))].sort();
  const costOf = (row: Campaign, of: string) => row.spend.find((one) => one.currency === of)?.amount;
  const costs =
    <T extends Figures>(name: keyof Figures & ('costPerQualified' | 'costPerPayer')) =>
    (row: T): Value =>
      row[name] === null
        ? row.costGap && { code: row.costGap, word: t[costGaps[row.costGap]] }
        : money(row[name], currency);
  /** What stands behind a campaign, an ad set and an ad alike. */
  const result = <T extends Figures & Record<'qualified' | 'converted' | 'enquiries', number>>(
    spent: string[],
  ): Field<T>[] => [
    ...(spendCompares
      ? [
          field<T>('return', t.repReturnTimes, ({ ratio, gap }) =>
            ratio === null ? gap && { code: gap, word: t[costGaps[gap]] } : Math.round(ratio * 100) / 100,
          ),
          ...spent.map((of) =>
            field<T>(`cost_${of.toLowerCase()}`, fill(t.fileCostIn, { currency: of }), (row) => {
              const minor = row.spend.find((one) => one.currency === of)?.amount;
              return minor === undefined ? null : money(minor, of);
            }),
          ),
          field<T>('cost_per_qualified', t.costPerQualified, costs('costPerQualified')),
          field<T>('cost_per_paying_customer', t.costPerPayer, costs('costPerPayer')),
        ]
      : []),
    field<T>('currency', t.currency, (row) => row.receipts.currency, true),
    field<T>('net_receipts', t.net, (row) => money(row.receipts.netMinor, row.receipts.currency)),
    field<T>('paying_customers', t.costPayers, ({ payers }) => payers),
    field<T>('paid_orders', t.repPaidOrders, ({ orders }) => orders),
    field<T>('paid', t.recConverted, ({ converted }) => converted),
    field<T>('qualified', t.repQualified, ({ qualified }) => qualified),
    field<T>('enquiries', t.newEnquiries, ({ enquiries }) => enquiries),
  ];
  const fields: Field<Campaign>[] = [
    field('campaign', t.repCampaign, ({ name }) => name || t.repUnnamed),
    field('source', t.repSource, ({ family }) => coded(t, family, journeyLabels)),
    field(
      'matched_by',
      t.repLinks,
      ({ proof }) => proof && { code: proof, word: proof === 'confirmed' ? t.repSure : t.repLikely },
      true,
    ),
    ...result<Campaign>(spent),
  ];
  const levels = await Promise.all(
    (['set', 'ad'] as const).map(async (level) => {
      const { rows, unsplit, unplaced } = await advertReport(
        actor,
        workspace,
        { ...filters, compare: undefined },
        level,
        rowLimit,
      );
      const units: Field<AdvertRow>[] = [
        field(level === 'set' ? 'ad_set' : 'ad', level === 'set' ? t.costSet : t.costAd, ({ name }) => name),
        field('platform_id', t.fileAdId, ({ ref }) => ref),
        ...(level === 'ad' ? [field<AdvertRow>('ad_set', t.costSet, ({ set: of }) => of)] : []),
        field('campaign', t.repCampaign, (row) => row.campaign || t.repUnnamed),
        field('source', t.repSource, ({ family }) => coded(t, family, journeyLabels), true),
        ...result<AdvertRow>(
          [...new Set(rows.flatMap(({ spend }) => spend.map((one) => one.currency)))].sort(),
        ),
      ];
      // What no row can claim stands on lines of its own, so that the sheet does not seem to hold everything.
      const loose: Value[][] = [
        ...unsplit.map(({ currency: of, amount }) =>
          totalLine(units, t.costUnsplit, { [`cost_${of.toLowerCase()}`]: money(amount, of) }),
        ),
        ...(unplaced.qualified || unplaced.payers
          ? [
              totalLine(units, t.fileUnplaced, {
                qualified: unplaced.qualified,
                paying_customers: unplaced.payers,
                net_receipts: money(unplaced.netMinor, currency),
                currency,
              }),
            ]
          : []),
      ];
      return rows.length || loose.length
        ? [sheetOf(level === 'set' ? t.costSets : t.costAds, units, rows, loose)]
        : [];
    }),
  );
  type Platform = (typeof report.platforms)[number];
  const platformFields: Field<Platform>[] = [
    field('platform', t.attPlatform, ({ family }) => coded(t, family, journeyLabels)),
    field('conversations_platform', t.attConvTheirs, ({ conversations }) => conversations),
    field('conversations_here', t.attConvOurs, ({ ours }) => ours.conversations),
    field('purchases_platform', t.attBuyTheirs, ({ purchases }) => purchases),
    field('paid_orders_here', t.attBuyOurs, ({ ours }) => ours.orders),
    field(
      'value_platform',
      t.attValueTheirs,
      ({ value }) => value && money(value.grossMinor, value.currency),
    ),
    field('net_receipts_here', t.attValueOurs, ({ ours }) =>
      money(ours.receipts.netMinor, ours.receipts.currency),
    ),
  ];
  type Way = (typeof report.journeys)[number];
  const order = Object.keys(journeyLabels);
  const ways = [...report.journeys].sort((a, b) => order.indexOf(a.journey) - order.indexOf(b.journey));
  const wayFields: Field<Way>[] = [
    field('source', t.repSource, ({ journey }) => journeyOf(t, journey)),
    field('enquiries', t.newEnquiries, ({ enquiries }) => enquiries),
    field('opportunities', t.repOpportunities, ({ opportunities }) => opportunities),
    field('qualified', t.repQualified, ({ qualified }) => qualified),
    field('paid', t.recConverted, ({ converted }) => converted),
    field('paid_orders', t.repPaidOrders, ({ orders }) => orders),
    field('currency', t.currency, (row) => row.receipts.currency, true),
    field('net_receipts', t.net, (row) => money(row.receipts.netMinor, row.receipts.currency)),
  ];
  const line = (key: string, label: string, now: Value): Figure => ({ key, label, now });
  return {
    title: t.repCampaigns,
    about: [
      ...missing(t, receipts.missing),
      ...report.costs
        .filter(({ missingDays }) => missingDays > 0)
        .map(({ family, missingDays }): Line => [
          t.fileUnknownCost,
          `${Object.hasOwn(journeyLabels, family) ? t[journeyLabels[family as Journey]] : family}: ${missingDays}`,
        ]),
    ],
    sheets: [
      sheetOf(
        t.repCampaigns,
        fields,
        campaigns,
        campaigns.length
          ? [
              totalLine(fields, t.payTotal, {
                ...Object.fromEntries(
                  spent.map((of) => [
                    `cost_${of.toLowerCase()}`,
                    money(
                      add(campaigns, (row) => costOf(row, of) ?? 0),
                      of,
                    ),
                  ]),
                ),
                currency,
                net_receipts: money(
                  add(campaigns, (row) => row.receipts.netMinor),
                  currency,
                ),
                paid_orders: add(campaigns, ({ orders }) => orders),
                paid: add(campaigns, ({ converted }) => converted),
                qualified: add(campaigns, ({ qualified }) => qualified),
                enquiries: add(campaigns, ({ enquiries }) => enquiries),
              }),
            ]
          : [],
      ),
      ...(spendCompares && report.ratio !== null
        ? [
            sheetOf(t.fileMoneyBack, figureFields(t, false), [
              line('return', t.repReturnTimes, Math.round(report.ratio * 100) / 100),
              line('credited', t.fileCredited, money(report.creditedMinor, currency)),
              line('cost', t.repCost, money(report.spendMinor, currency)),
              line('outside', t.fileOutside, money(report.outsideMinor, currency)),
            ]),
          ]
        : []),
      ...levels.flat(),
      ...(report.platforms.length ? [sheetOf(t.attPlatforms, platformFields, report.platforms)] : []),
      sheetOf(
        t.repJourneys,
        wayFields,
        ways,
        ways.length
          ? [
              totalLine(wayFields, t.payTotal, {
                enquiries: add(ways, ({ enquiries }) => enquiries),
                opportunities: add(ways, ({ opportunities }) => opportunities),
                qualified: add(ways, ({ qualified }) => qualified),
                paid: add(ways, ({ converted }) => converted),
                paid_orders: add(ways, ({ orders }) => orders),
                currency,
                net_receipts: money(receipts.netMinor, receipts.currency),
              }),
            ]
          : [],
      ),
    ],
  };
}

async function open(set: Setting, filters: Asked<'stalled'>, places: string[]): Promise<Built> {
  const { t, actor, workspace, stageName } = set;
  const { rows } = await stalledReport(actor, workspace, filters);
  const stages = [...new Map(rows.map((row) => [row.stageId, row])).values()].sort(
    (a, b) => places.indexOf(a.stageId) - places.indexOf(b.stageId),
  );
  type Of = { stageId?: string; stage?: string };
  const count = (what: 'deals' | 'idle', { stageId }: Of, age?: string) =>
    add(
      rows.filter((row) => (!stageId || row.stageId === stageId) && (!age || row.age === age)),
      (row) => row[what],
    );
  const fields: Field<Of>[] = [
    field('stage', t.repByStage, ({ stageId, stage }) =>
      stageId ? stageName(stageId, stage ?? null) : t.payTotal,
    ),
    ...ages.map((age, index) =>
      field<Of>(
        `days_${age}_${ages[index + 1] ? `to_${Number(ages[index + 1]) - 1}` : 'or_more'}`,
        t[ageLabels[age]],
        (row) => count('deals', row, age),
      ),
    ),
    field('all', t.repAllAges, (row) => count('deals', row)),
    field('without_a_followup', t.repIdle, (row) => count('idle', row)),
  ];
  return {
    title: t.repStalledTitle,
    about: [],
    sheets: [
      sheetOf(t.repStalledTitle, fields, stages, stages.length ? [fields.map(({ read }) => read({}))] : []),
    ],
  };
}

/** Every row behind one number, in the columns that this kind of row can fill. */
async function records(set: Setting, filters: Asked<'records'>): Promise<Built> {
  const { t, actor, workspace, stageName, person } = set;
  const { measure } = filters;
  const found = await reportRecords(actor, workspace, { ...filters, cursor: 0 }, rowLimit);
  if (found.next) throw new PermanentFailure('tooLarge');
  type Row = (typeof found.rows)[number];
  const source = sourceOf(measure);
  const timed = source === 'enquiry' || source === 'answer' || source === 'waiting' || source === 'standing';
  const fields: Field<Row>[] = [
    ...(source === 'sale' ? [field<Row>('order', t.fileOrder, ({ id }) => id)] : []),
    field('customer', t.fileCustomer, ({ customer }) => customer),
    ...(timed && source !== 'standing'
      ? []
      : source === 'rating'
        ? []
        : [field<Row>('about', source === 'sale' ? t.repByItem : t.fileAbout, ({ label }) => label)]),
    field('person', t.repPerson, ({ staff }) => (staff === null ? null : person(staff))),
    field('at', source === 'lost' ? t.fileLostAt : source === 'sale' ? t.filePaidAt : t.fileWhen, ({ at }) =>
      when(at),
    ),
    ...(timed
      ? [
          field<Row>('seconds', source === 'standing' ? t.fileStood : t.fileWaited, (row) =>
            seconds(row.seconds),
          ),
        ]
      : []),
    ...(source === 'sale'
      ? [
          field<Row>('kind', t.fileKind, ({ reason }) => reason && coded(t, reason, kindWords)),
          field<Row>('currency', t.currency, ({ currency }) => currency, true),
          field<Row>('amount', t.repGross, (row) => money(row.amount!, row.currency!)),
          field<Row>('refunded', t.repRefunded, (row) => money(row.refunded!, row.currency!)),
          field<Row>('net', t.net, (row) => money(row.amount! - row.refunded!, row.currency!)),
        ]
      : []),
    ...(source === 'deal'
      ? [field<Row>('excluded_as', t.fileLeftOut, (row) => row.reason && coded(t, row.reason, recordReasons))]
      : []),
    ...(source === 'task'
      ? [
          field<Row>('status', t.fileStatus, (row) =>
            coded(t, row.reason!, { scheduled: 'scheduled', done: 'stepDone' }),
          ),
        ]
      : []),
    ...(source === 'rating' ? [field<Row>('score', t.fileRating, ({ score }) => score)] : []),
    ...(source === 'lost'
      ? [
          field<Row>('reason', t.lossReason, (row) => coded(t, row.reason!, lossReasons)),
          field<Row>(
            'item',
            t.repByItem,
            (row) => [row.lost!.item, ...row.lost!.also].filter(Boolean).join(' / ') || null,
          ),
          field<Row>('source', t.repSource, (row) => journeyOf(t, row.lost!.journey)),
          field<Row>('campaign', t.repCampaign, (row) => row.lost!.campaign),
          field<Row>('lost_from', t.repLostFrom, ({ lost }) => stageName(lost!.stageId, lost!.stage)),
          field<Row>('reopened', t.fileReopened, (row) => yesNo(t, row.lost!.reopened)),
          field<Row>('recovered', t.fileRecovered, (row) => yesNo(t, row.lost!.recovered)),
        ]
      : []),
  ];
  const totals =
    source === 'sale'
      ? perCurrency(t, fields, found.rows, {
          amount: (row) => row.amount!,
          refunded: (row) => row.refunded!,
          net: (row) => row.amount! - row.refunded!,
        })
      : [];
  const title = t[measureLabels[measure]];
  return { title, about: [], sheets: [sheetOf(title, fields, found.rows, totals)], counted: found.total };
}

async function losses(set: Setting, filters: Asked<'losses'>): Promise<Built> {
  const { t, actor, workspace, stageName, person } = set;
  const { rows, previous } = await lossReport(actor, workspace, filters);
  const known = Object.keys(lossReasons);
  const sorted = (reasons: string[]) => reasons.sort((a, b) => known.indexOf(a) - known.indexOf(b));
  const lost = (own: LossRow[]) => add(own, (row) => row.lost);
  const why = (reason: string) => coded(t, reason, lossReasons);
  type Group = { name: Value; rows: LossRow[]; before?: number };
  const total: Group = {
    name: t.payTotal,
    rows,
    before: previous && Object.values(previous.reasons).reduce((sum, value) => sum + value, 0),
  };
  const all = [...new Set([...rows.map(({ reason }) => reason), ...Object.keys(previous?.reasons ?? {})])];
  const byReason: Field<Group>[] = [
    field('reason', t.lossReason, ({ name }) => name),
    field('lost', t.repLostTotal, (group) => lost(group.rows)),
    ...(previous ? [field<Group>('before', t.fileBefore, ({ before }) => before ?? 0)] : []),
    field('reopened', t.recReopened, (group) => add(group.rows, (row) => row.reopened)),
    field('recovered', t.recRecovered, (group) => add(group.rows, (row) => row.recovered)),
  ];
  const groups = sorted(all)
    .map((reason): Group => ({
      name: why(reason),
      rows: rows.filter((row) => row.reason === reason),
      before: previous?.reasons[reason],
    }))
    .sort((a, b) => lost(b.rows) - lost(a.rows));
  const used = sorted([...new Set(rows.map(({ reason }) => reason))]);
  const splits: Record<keyof typeof lossSplits, (row: LossRow) => [key: string, name: Value][]> = {
    item: (row) => lostItems(row).map(({ item, product }) => [item, product ?? t.repNoItem]),
    campaign: (row) => [[row.campaignKey ?? 'none', row.campaign ?? t.repNoCampaign]],
    source: (row) => [[row.journey ?? 'unknown', journeyOf(t, row.journey)]],
    person: (row) => [[row.staffId ?? 'none', person(row.staff)]],
    stage: (row) => [[row.stageId ?? 'none', stageName(row.stageId, row.stage)]],
  };
  const split = (by: keyof typeof lossSplits) => {
    const fields: Field<Group>[] = [
      field(by, t[lossSplits[by]], ({ name }) => name),
      field('lost', t.repLostTotal, (group) => lost(group.rows)),
      ...used.map((reason) =>
        field<Group>(reason, (t as Record<string, string>)[lossReasons[reason]] ?? reason, (group) =>
          lost(group.rows.filter((row) => row.reason === reason)),
        ),
      ),
    ];
    const own = new Map<string, Group>();
    for (const row of rows)
      for (const [key, name] of splits[by](row))
        own.set(key, { name, rows: [...(own.get(key)?.rows ?? []), row] });
    return sheetOf(
      t[lossSplits[by]],
      fields,
      [...own.values()].sort((a, b) => lost(b.rows) - lost(a.rows)),
      [fields.map(({ read }) => read(total))],
    );
  };
  const { compare, ...narrowed } = filters;
  const list = await records(set, { ...narrowed, measure: 'lost', cursor: 0 });
  return {
    title: t.repLosses,
    about: rows.some(({ also }) => also.length > 0) ? [[t.repByItem, t.repSeveralItems]] : [],
    counted: list.counted,
    sheets: [
      sheetOf(t.lossReasons, byReason, groups, [byReason.map(({ read }) => read(total))]),
      ...(rows.length
        ? [
            ...(Object.keys(lossSplits) as (keyof typeof lossSplits)[]).map(split),
            { ...list.sheets[0], title: t.fileLostList },
          ]
        : []),
    ],
  };
}

async function deals(set: Setting, filters: Asked<'deals'>): Promise<Built> {
  const { t, actor, workspace, stageName, member } = set;
  const { cursor, ...narrowed } = filters;
  const found = await readSales(actor, workspace, { ...narrowed, view: 'list' }, rowLimit);
  if (found.next) throw new PermanentFailure('tooLarge');
  type Deal = (typeof found.rows)[number];
  const currencies = [
    ...new Set(found.rows.flatMap(({ paid }) => paid.map(({ currency }) => currency))),
  ].sort();
  const paidIn = (row: Deal, currency: string) => row.paid.find((one) => one.currency === currency)?.amount;
  const finance = member.role === 'finance';
  const fields: Field<Deal>[] = [
    field('opportunity', t.deal, ({ name }) => name),
    ...(finance ? [] : [field<Deal>('customer', t.fileCustomer, ({ customer }) => customer)]),
    field('stage', t.repByStage, (row) => stageName(row.stageId, row.stage)),
    field('owner', t.dealOwner, ({ owner }) => owner),
    field('opened_at', t.fileOpened, ({ at }) => when(at)),
    field('offer', t.repByItem, ({ offer }) => offer),
    field('offer_currency', t.currency, ({ currency }) => currency, true),
    field('offer_amount', t.fileOffered, ({ amount, currency }) =>
      amount === null || !currency ? null : money(amount, currency),
    ),
    ...currencies.map((currency) =>
      field<Deal>(`paid_${currency.toLowerCase()}`, fill(t.filePaidIn, { currency }), (row) => {
        const minor = paidIn(row, currency);
        return minor === undefined ? null : money(minor, currency);
      }),
    ),
    field('order', t.fileOrder, ({ order }) => order?.ref ?? null, true),
    field('reference', t.paymentReference, ({ order }) => order?.reference ?? null, true),
    field('source', t.repSource, ({ source }) => coded(t, source?.source ?? 'unknown', sourceLabels)),
    field('campaign', t.repCampaign, ({ source }) => source?.campaign ?? null, true),
    field('next_followup_at', t.fileNextAt, ({ followup }) => when(followup?.due)),
    field('followup_owner', t.fileNextOwner, ({ followup }) => followup?.owner ?? null, true),
    ...(finance
      ? []
      : [field<Deal>('followup_note', t.fileNextNote, ({ followup }) => followup?.note ?? null, true)]),
    field('excluded_as', t.fileLeftOut, (row) => row.excluded && coded(t, row.excluded, recordReasons), true),
    field(
      'late',
      member.completion_stage === 'Active' ? t.accessLate : t.deliveryLate,
      ({ late }) => yesNo(t, late),
      true,
    ),
  ];
  type Pile = (typeof found.money)[number];
  const piles: Field<Pile>[] = [
    field('currency', t.currency, ({ currency }) => currency),
    field('open_offers', t.openOffers, (row) => money(row.pipeline, row.currency)),
    field('awaiting_payment', t.awaiting, (row) => money(row.pending, row.currency)),
    field('amount', t.repGross, (row) => money(row.gross, row.currency)),
    field('refunded', t.repRefunded, (row) => money(row.refunds, row.currency)),
    field('net', t.net, (row) => money(row.gross - row.refunds, row.currency)),
    field('paid_orders', t.repPaidOrders, ({ orders }) => orders),
    field('first_orders', t.firstOrders, ({ initial }) => initial),
    field('renewals', t.renewals, ({ renewals }) => renewals),
    field('top_ups', t.topUps, ({ topUps }) => topUps),
  ];
  return {
    title: t.offers,
    about: [],
    counted: found.rows.length,
    sheets: [
      sheetOf(
        t.offers,
        fields,
        found.rows,
        currencies.length
          ? [
              totalLine(
                fields,
                t.payTotal,
                Object.fromEntries(
                  currencies.map((currency) => [
                    `paid_${currency.toLowerCase()}`,
                    money(
                      add(found.rows, (row) => paidIn(row, currency) ?? 0),
                      currency,
                    ),
                  ]),
                ),
              ),
            ]
          : [],
      ),
      sheetOf(t.repReceipts, piles, found.money),
    ],
  };
}

async function targets(set: Setting, filters: Asked<'targets'>): Promise<Built> {
  const { t, actor, workspace } = set;
  const found = await readTargets(actor, workspace, filters);
  const fields: Field<TargetRow>[] = [
    field('name', t.targetWho, ({ kind, name, left }) =>
      kind === 'nobody'
        ? t.repNobody
        : kind === 'everyone'
          ? t.targetBusiness
          : left
            ? fill(t.targetLeftPerson, { name: name! })
            : name,
    ),
    field('deals', t.targetDeals, ({ deals }) => deals),
    field('currency', t.currency, ({ money: { currency } }) => currency, true),
    field('net_revenue', t.targetNet, ({ money: { net, currency } }) => money(net, currency)),
    field('target_deals', t.fileTargetDeals, ({ target }) => target?.deals ?? null),
    field('target_value', t.fileTargetValue, ({ target }) =>
      target?.value ? money(target.value, target.currency) : null,
    ),
    field('reached_deals', t.fileReachedDeals, ({ reached }) => thousandths(reached.deals)),
    field('reached_value', t.fileReachedValue, ({ reached }) => thousandths(reached.value)),
    field('left_deals', t.fileLeftDeals, ({ remaining }) => remaining.deals),
    field('left_value', t.fileLeftValue, ({ remaining, money: { currency } }) =>
      remaining.value === null ? null : money(remaining.value, currency),
    ),
    field('receipts', t.targetReceipts, ({ money: { gross, currency } }) => money(gross, currency), true),
    field('refunds', t.targetRefunds, ({ money: { refunds, currency } }) => money(refunds, currency), true),
    field(
      'not_counted',
      t.fileApart,
      ({ apart }) =>
        apart.map((one) => `${one.currency} ${major(one.gross - one.refunds, one.currency)}`).join(' / '),
      true,
    ),
  ];
  const of = (...kinds: TargetRow['kind'][]) => found.rows.filter(({ kind }) => kinds.includes(kind));
  const everyone = of('everyone').map((row) => fields.map(({ read }) => read(row)));
  const { commission } = found;
  type Earned = NonNullable<typeof commission>['lines'][number];
  const earned: Field<Earned>[] = [
    field('name', t.targetWho, ({ name }) => name),
    field('currency', t.currency, ({ currency }) => currency, true),
    field('net_revenue', t.targetNet, ({ net, currency }) => money(net, currency)),
    field('commission', t.commissionTitle, ({ amount, currency }) => money(amount, currency)),
    field('now', t.fileNow, ({ now, currency }) => (now === null ? null : money(now, currency))),
  ];
  return {
    title: t.targetsTitle,
    about: [
      [
        t.repPeriod,
        found.from === found.through
          ? set.day(found.from)
          : fill(t.targetSpan, { from: set.day(found.from), through: set.day(found.through) }),
      ],
      ...(commission
        ? [
            [
              t.commissionTitle,
              commission.closed
                ? fill(t.commissionClosedBy, {
                    name: commission.closed.by,
                    time: set.moment(commission.closed.at),
                  })
                : t.commissionEstimate,
            ] as Line,
          ]
        : []),
    ],
    sheets: [
      sheetOf(t.targetPeople, fields, of('person', 'nobody'), everyone),
      ...(of('team').length ? [sheetOf(t.targetTeams, fields, of('team'))] : []),
      ...(commission
        ? [
            sheetOf(
              t.commissionTitle,
              earned,
              commission.lines,
              perCurrency(t, earned, commission.lines, {
                net_revenue: ({ net }) => net,
                commission: ({ amount }) => amount,
              }),
            ),
          ]
        : []),
    ],
  };
}

/** One day of everyone the reader leads, as the table on the screen has it. */
async function attendance(set: Setting, filters: Asked<'attendance'>): Promise<Built> {
  const { t, actor, workspace } = set;
  const { day, today, people } = await readTeamAttendance(actor, workspace, filters);
  const now = day === today;
  const shown = now ? people : people.filter(({ shifts }) => shifts.length);
  type Part = 'netSeconds' | 'breakSeconds' | 'disconnectedSeconds' | 'activeSeconds';
  const length = (rows: TeamMemberDay[], part: Part): Value => {
    const shifts = rows.flatMap((row) => row.shifts);
    return shifts.length ? { seconds: add(shifts, ({ summary }) => summary[part]), exact: true } : null;
  };
  const parts: [key: string, label: string, part: Part][] = [
    ['worked_seconds', t.shiftNet, 'netSeconds'],
    ['break_seconds', t.shiftBreaks, 'breakSeconds'],
    ['disconnected_seconds', t.shiftLost, 'disconnectedSeconds'],
    ['active_seconds_estimate', t.shiftActive, 'activeSeconds'],
  ];
  const fields: Field<TeamMemberDay>[] = [
    field('person', t.repPerson, ({ name }) => name),
    ...(now
      ? [
          field<TeamMemberDay>('now', t.shiftNow, ({ state }) => ({
            code: state,
            word: t[`shiftIs_${state}`],
          })),
        ]
      : []),
    field('shifts', t.fileShifts, ({ shifts }) => shifts.length),
    field('started_at', t.shiftStarts, ({ shifts }) => when(shifts[0]?.summary.startedAt)),
    field('ended_at', t.shiftEnds, ({ shifts }) => {
      const last = shifts.at(-1);
      return last?.flaggedAt && !last.summary.endedAt
        ? { code: 'left open', word: t.shiftDid_shift_flagged }
        : when(last?.summary.endedAt);
    }),
    ...parts.map(([key, label, part]) => field<TeamMemberDay>(key, label, (row) => length([row], part))),
  ];
  return {
    title: t.shiftTeamTitle,
    about: [[t.shiftDay, set.day(day)]],
    counted: shown.length,
    sheets: [
      sheetOf(
        t.shiftTeamTitle,
        fields,
        shown,
        shown.length
          ? [
              totalLine(fields, t.payTotal, {
                shifts: add(shown, ({ shifts }) => shifts.length),
                ...Object.fromEntries(parts.map(([key, , part]) => [key, length(shown, part)])),
              }),
            ]
          : [],
      ),
    ],
  };
}

const freeWords: Record<string, keyof Text> = {
  advert: 'freeAdvert',
  phone: 'freePhone',
  allowance: 'freeAllowance',
  'no price': 'costsNoPrice',
};
/** What was delivered in one month, and what it cost by the price list of the business. */
async function costs(set: Setting, filters: Asked<'costs'>): Promise<Built> {
  const { t, actor, workspace, locale } = set;
  const { month, rows, numbers, amounts, unpriced } = await readCosts(actor, workspace, filters);
  const micros = (value: number, currency: string): Value => ({ micros: value, currency });
  const priced = ({ free, price, currency }: Tally) => !free && price !== null && currency !== null;
  const fields: Field<Tally>[] = [
    field('country', t.fileCountry, ({ country }) => ({
      code: country ?? 'unknown',
      word: marketName(country ?? 'unknown', locale),
    })),
    field('kind', t.costsKind, ({ category }) => ({ code: category, word: t[`kind_${category}`] })),
    field('sent_as', t.fileSentAs, ({ followup }) =>
      followup ? { code: 'follow-up', word: t.costsFollowup } : { code: 'in a chat', word: t.costsInChat },
    ),
    ...(numbers.length > 1
      ? [
          field<Tally>('number', t.fileNumber, ({ channel }) => {
            const found = numbers.find(({ id }) => id === channel);
            return found?.name ?? found?.address ?? null;
          }),
        ]
      : []),
    field('messages', t.costsCount, ({ count }) => count),
    field('currency', t.currency, (row) => (priced(row) ? row.currency : null), true),
    field('price_of_one', t.costsEach, (row) => (priced(row) ? micros(row.price!, row.currency!) : null)),
    field('cost', t.costsCost, (row) => (priced(row) ? micros(row.price! * row.count, row.currency!) : null)),
    field('not_charged', t.fileNotCharged, (row) =>
      priced(row) ? null : coded(t, row.free ? (row.exempt ?? 'allowance') : 'no price', freeWords),
    ),
  ];
  const messages = add(rows, ({ count }) => count);
  return {
    title: t.costsTitle,
    about: [
      [
        t.costsMonth,
        new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
          new Date(`${month}-01T00:00:00Z`),
        ),
      ],
      ...(unpriced ? [[t.costsNoPrice, String(unpriced)] as Line] : []),
    ],
    counted: rows.length,
    sheets: [
      sheetOf(
        t.costsTable,
        fields,
        rows,
        rows.length
          ? [
              // The messages count once, so they stand beside the money only where there is one kind of it.
              ...(amounts.length === 1 ? [] : [totalLine(fields, t.payTotal, { messages })]),
              ...amounts.map(({ currency, amount }) =>
                totalLine(fields, t.payTotal, {
                  ...(amounts.length === 1 && { messages }),
                  currency,
                  cost: micros(amount, currency),
                }),
              ),
            ]
          : [],
      ),
    ],
  };
}

const thousandths = (value: number | null): Value => (value === null ? null : { share: [value, 1000] });
const exactly = (value: number | null): Value => (value === null ? null : { seconds: value, exact: true });
const rowName = (t: Text, { kind, name, left }: Pick<ResultRow, 'kind' | 'name' | 'left'>) =>
  kind === 'nobody'
    ? t.repNobody
    : kind === 'everyone'
      ? t.repEveryone
      : left
        ? fill(t.repPersonLeft, { name: name! })
        : name;
type Counted = Omit<ResultRow, 'kind' | 'id' | 'name' | 'left'>;
/** The figures of one person or of everyone, by the names that the program reading the file knows them by. */
const countedFields = (t: Text): [key: string, label: string, read: (row: Counted) => Value][] => [
  ['needed_a_person', t.resWaits, ({ waits }) => waits],
  ['answered_in_time', t.resInTime, ({ inTime }) => inTime],
  ['answered_late', t.resLate, ({ late }) => late],
  ['not_answered', t.resUnanswered, ({ unanswered }) => unanswered],
  ['share_in_time', t.resShare, ({ share }) => thousandths(share)],
  ['deals', t.targetDeals, ({ deals }) => deals],
  ['target_deals', t.fileTargetDeals, ({ target }) => target],
  ['reached_deals', t.fileReachedDeals, ({ reached }) => thousandths(reached)],
];
const asFigures = (t: Text, now: Counted, before?: Counted): Figure[] => [
  ...countedFields(t).map(([key, label, read]) => ({
    key,
    label,
    now: read(now),
    ...(before && { before: read(before) }),
  })),
  {
    key: 'worked_seconds',
    label: t.shiftNet,
    now: exactly(now.worked),
    before: before && exactly(before.worked),
  },
];
const periodLine = (
  { t, day }: Setting,
  { period, from, through }: { period: string; from: string; through: string },
): Line => [
  t.repPeriod,
  `${period === 'shift' ? `${t.resShift}: ` : ''}${
    from === through ? day(from) : fill(t.repSpan, { from: day(from), through: day(through) })
  }`,
];

async function results(set: Setting, filters: Asked<'results'>): Promise<Built> {
  const { t, actor, workspace } = set;
  const report = await teamResults(actor, workspace, filters);
  const fields: Field<ResultRow>[] = [
    field('person', t.repPerson, (row) => rowName(t, row)),
    ...countedFields(t).map(([key, label, read]) => field<ResultRow>(key, label, read)),
    ...(report.shifts
      ? [field<ResultRow>('worked_seconds', t.shiftNet, ({ worked }) => exactly(worked))]
      : []),
  ];
  return {
    title: t.resTitle,
    about: [periodLine(set, report)],
    counted: report.rows.length,
    sheets: [sheetOf(t.resTitle, fields, report.rows, [fields.map(({ read }) => read(report.total))])],
  };
}

async function summary(set: Setting, filters: Asked<'summary'>): Promise<Built> {
  const { t, actor, workspace } = set;
  const found = await personSummary(actor, workspace, filters);
  const { attendance, first, later } = found;
  const line = (key: string, label: string, now: Value): Figure => ({ key, label, now });
  const speed = (key: string, label: string, of: typeof first) => [
    line(`${key}_replies`, label, of.count),
    line(`median_seconds_${key}_reply`, `${label}: ${t.resMedian}`, seconds(of.median)),
    line(`mean_seconds_${key}_reply`, `${label}: ${t.resMean}`, seconds(of.mean)),
  ];
  const figures = [
    ...asFigures(t, found.row).filter(({ key }) => key !== 'worked_seconds'),
    ...(attendance
      ? [
          line('shifts', t.fileShifts, attendance.shifts),
          line('worked_seconds', t.shiftNet, exactly(attendance.worked)),
          line('break_seconds', t.shiftBreaks, exactly(attendance.breaks)),
          line('active_seconds_estimate', t.shiftActive, exactly(attendance.active)),
          line('disconnected_seconds', t.shiftLost, exactly(attendance.disconnected)),
        ]
      : []),
    line('customers', t.resCustomers, found.customers),
    line('messages_sent', t.resSent, found.sent),
    line('messages_received', t.resReceived, found.received),
    ...speed('first', t.resFirst, first),
    ...speed('later', t.resLater, later),
    ...taskStates.map((state) =>
      line(`followups_${state}`, `${t.resTasks}: ${t[figureLabels[state]]}`, found.tasks[state]),
    ),
    ...(found.quality
      ? [
          line('reviewed_replies', t.resApproved, found.quality.approved),
          line('quality_score', t.resScore, thousandths(found.quality.score)),
        ]
      : []),
  ];
  return {
    title: t.resPerson,
    about: [periodLine(set, found), [t.repPerson, found.person.name]],
    sheets: [sheetOf(t.resPerson, figureFields(t, false), figures)],
  };
}

/** One saved day and its shifts: each figure as it was saved, the difference and what it is now. */
async function saved(set: Setting, filters: Asked<'saved'>): Promise<Built> {
  const { t, actor, workspace, moment } = set;
  const found = await readSaved(actor, workspace, filters);
  type Both = Figure & { report: string; person: string | null; difference: Value };
  // A spreadsheet cannot show a time below nought, so hours that were taken off are written out.
  const longer = (by: number): Value => {
    if (by >= 0) return exactly(by);
    const [hours, minutes, rest] = [by / -3600, (by / -60) % 60, -by % 60].map(Math.floor);
    const two = (part: number) => String(part).padStart(2, '0');
    return { code: String(Math.round(by)), word: `-${hours}:${two(minutes)}:${two(rest)}` };
  };
  const less = (now: Value, before: Value): Value => {
    if (typeof now === 'number' && typeof before === 'number') return now - before;
    if (now === null || before === null || typeof now !== 'object' || typeof before !== 'object') return null;
    if ('money' in now && 'money' in before) return money(now.money - before.money, now.currency);
    if ('share' in now && 'share' in before) return { share: [now.share[0] - before.share[0], now.share[1]] };
    return 'seconds' in now && 'seconds' in before ? longer(now.seconds - before.seconds) : null;
  };
  const read = (name: string, report: SavedReport): Both[] =>
    [...report.rows, report.total].flatMap((row) => {
      const { original, present } = row;
      const net = (side: Counted, currency: string) => {
        const pile = side.money.find((one) => one.currency === currency);
        return money(pile ? pile.gross - pile.refunds : 0, currency);
      };
      const currencies = [
        ...new Set([...original.money, ...present.money].map(({ currency }) => currency)),
      ].sort();
      return [
        ...asFigures(t, present, original),
        ...currencies.map((currency): Figure => ({
          key: 'net_receipts',
          label: t.net,
          now: net(present, currency),
          before: net(original, currency),
        })),
      ].map((figure) => ({
        ...figure,
        report: name,
        person: rowName(t, row),
        difference: less(figure.now, figure.before ?? null),
      }));
    });
  const rows = [
    ...(found.report ? read(t.targetDay, found.report) : []),
    ...found.shifts.flatMap((shift) => read(`${t.resShift}: ${moment(shift.from)}`, shift)),
  ];
  const fields: Field<Both>[] = [
    field('report', t.fileReport, ({ report }) => report),
    field('person', t.repPerson, ({ person }) => person),
    field('figure', t.fileFigure, ({ key, label }) => ({ code: key, word: label })),
    field(
      'currency',
      t.currency,
      ({ now }) => (now !== null && typeof now === 'object' && 'money' in now ? now.currency : null),
      true,
    ),
    field('when_saved', t.resOriginal, ({ before }) => before ?? null),
    field('change', t.resChange, ({ difference }) => difference),
    field('now', t.resPresent, ({ now }) => now),
  ];
  return {
    title: t.resSaved,
    about: [
      ...(found.day ? [[t.targetDay, set.day(found.day)] as Line] : []),
      ...(found.report ? [[t.resOriginal, moment(found.report.savedAt)] as Line] : []),
    ],
    sheets: [sheetOf(t.resSaved, fields, rows)],
  };
}

type Narrowed = Partial<Record<string, unknown>>;
/** What the file was narrowed to, in names. One that this person could not see on the screen stays without its name. */
async function narrowedTo(
  tx: Transaction,
  { t, workspace, locale, day }: Setting,
  kind: ReportKind,
  asked: Narrowed,
  stages: Awaited<ReturnType<typeof listStages>>,
): Promise<Line[]> {
  const text = (name: string) => (typeof asked[name] === 'string' ? (asked[name] as string) : undefined);
  const one = async (sql: string, id: string) =>
    (await tx.query<{ name: string }>(sql, [workspace, id])).rows[0]?.name ?? t.repGone;
  const lines: Line[] = [];
  const add = (label: string, value: string | undefined) => {
    if (value) lines.push([label, value]);
  };
  add(t.channel, text('channel') === en.original ? t.original : text('channel'));
  const team = text('team');
  if (team)
    add(
      t.assignedTeam,
      team === 'none'
        ? t.noTeam
        : await one(
            `select name from teams t where t.workspace_id=$1 and t.id::text=$2 and ${isOwnTeam('t')}`,
            team,
          ),
    );
  const person = text('staff') ?? text('owner');
  if (person)
    add(
      kind === 'deals' ? t.dealOwner : t.repPerson,
      person === 'none'
        ? kind === 'deals'
          ? t.nobody
          : t.repNobody
        : await one(
            `select name from memberships m where m.workspace_id=$1 and m.user_id=$2 and ${isColleague('m')}`,
            person,
          ),
    );
  const product = text('product');
  if (product)
    add(t.repByItem, await one('select name from products where workspace_id=$1 and id::text=$2', product));
  const source = text('source');
  if (source) add(t.repSource, t[journeyLabels[source as Journey]]);
  const campaign = text('campaign');
  if (campaign)
    add(
      t.repCampaign,
      await one(
        `select name from campaigns g where g.workspace_id=$1 and g.id::text=$2 and ${seesCampaign('g')}`,
        campaign,
      ),
    );
  const stage = text('stage');
  if (stage)
    add(
      asked.measure === 'lost' ? t.repLostFrom : t.repByStage,
      stage === 'none'
        ? t.repNoStage
        : stages
            .filter(({ id, kind }) => id === stage || kind === stage)
            .map((found) => found[locale])
            .join(' · ') || t.repGone,
    );
  const item = text('item');
  if (item)
    add(
      t.repByItem,
      item === 'none'
        ? t.repNoItem
        : item.startsWith('name:')
          ? item.slice(5)
          : await one('select name from products where workspace_id=$1 and id::text=$2', item),
    );
  const came = text('came');
  if (came)
    add(
      t.repCampaign,
      came === 'none'
        ? t.repNoCampaign
        : came.startsWith('name:')
          ? came.slice(asked.measure === 'lost' ? 5 : came.indexOf(':', 5) + 1) || t.repUnnamed
          : await one(
              `select name from campaigns g where g.workspace_id=$1 and g.id::text=$2 and ${seesCampaign('g')}`,
              came,
            ),
    );
  const age = text('age');
  if (age) add(t.repAge, t[ageLabels[age as keyof typeof ageLabels]]);
  const waited = text('waited');
  if (waited) add(t.repWait, t[waitLabels[waited as keyof typeof waitLabels]]);
  const reason = text('reason');
  if (reason) {
    const words: Record<string, keyof Text> = { ...recordReasons, ...kindWords };
    const sold = Object.hasOwn(kindWords, reason);
    add(
      asked.measure === 'excluded' ? t.fileLeftOut : sold ? t.fileKind : t.lossReason,
      Object.hasOwn(words, reason) ? t[words[reason]] : reason,
    );
  }
  add(t.repCurrency, text('currency'));
  if (text('followup')) add(t.dealNext, t.repIdle);
  add(t.testSearch, text('q'));
  const label = text('label');
  if (label) add(t.labels, await one('select name from labels where workspace_id=$1 and id::text=$2', label));
  if (Array.isArray(asked.fields)) {
    const { rows } = await tx.query<CustomField>(
      'select id,label_en en,label_ar ar,type,options from custom_fields where id=any($1::uuid[])',
      [(asked.fields as FieldFilter[]).map(({ field: id }) => id)],
    );
    for (const { field: id, values, from, to } of asked.fields as FieldFilter[]) {
      const known = rows.find((row) => row.id === id);
      if (!known) continue;
      const word = (value: string) =>
        known.options.find((option) => option.value === value)?.[locale] ?? value;
      const end = (value: string) => (known.type === 'date' ? day(value) : value);
      add(
        known[locale],
        values.length
          ? values.map(word).join(', ')
          : [from && `${t.fieldFrom} ${end(from)}`, to && `${t.fieldTo} ${end(to)}`]
              .filter(Boolean)
              .join(' '),
      );
    }
  }
  return lines;
}

/** An empty line ends the words above the table of a CSV file, so none of them may bring one. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ');
/** Their builders say themselves which days they cover. */
const ownPeriod = new Set<ReportKind>(['targets', 'attendance', 'costs', 'results', 'summary', 'saved']);
const timeless = (kind: ReportKind, asked: Narrowed) =>
  kind === 'stalled' || (kind === 'records' && countedNow.includes(asked.measure as Measure));

/** Builds as the person who asked, so the file holds only what they could have read on the screen. */
export async function buildReport(
  kind: ReportKind,
  query: Record<string, string>,
  ask: Ask,
  allows: (member: Membership) => boolean,
): Promise<Report & { rows: number }> {
  const { actor, workspace, locale } = ask;
  const t = locale === 'ar' ? ar : en;
  const asked: Narrowed = filtersFor[kind].parse(query);
  const days = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const day = (date: string) => days.format(new Date(`${date}T00:00:00Z`));
  const { set, by, narrowed, places, made } = await scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      if (!allows(member)) throw new ClientError(403, 'denied');
      const stages = await listStages(tx);
      const set: Setting = {
        ...ask,
        t,
        member,
        day,
        moment: (at) =>
          new Intl.DateTimeFormat(locale, {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: member.time_zone,
          }).format(new Date(at)),
        stageName: (id, kind) =>
          !id
            ? t.repNoStage
            : (stages.find((stage) => stage.id === id)?.[locale] ??
              (kind ? t[stageLabels[kind]] : t.repGone)),
        person: (name) => name ?? t.repNobody,
      };
      return {
        set,
        by: (await nameOf(tx, actor)) ?? '',
        narrowed: await narrowedTo(tx, set, kind, asked, stages),
        places: stages.map(({ id }) => id),
        made:
          kind === 'sales'
            ? await sales(tx, set, asked as Asked<'sales'>)
            : kind === 'customers'
              ? await customers(tx, { ...set, full: ask.full && member.role === 'owner' }, asked as never)
              : undefined,
      };
    },
    `export.${kind}`,
  );
  const built =
    made ??
    (kind === 'staff'
      ? await people(set, { ...(asked as Asked<'staff'>), compare: undefined })
      : kind === 'overview'
        ? await whole(set, asked as Asked<'overview'>)
        : kind === 'campaigns'
          ? await adverts(set, asked as Asked<'campaigns'>)
          : kind === 'stalled'
            ? await open(set, asked as Asked<'stalled'>, places)
            : kind === 'losses'
              ? await losses(set, asked as Asked<'losses'>)
              : kind === 'records'
                ? await records(set, asked as Asked<'records'>)
                : kind === 'deals'
                  ? await deals(set, asked as Asked<'deals'>)
                  : kind === 'targets'
                    ? await targets(set, asked as Asked<'targets'>)
                    : kind === 'attendance'
                      ? await attendance(set, asked as Asked<'attendance'>)
                      : kind === 'costs'
                        ? await costs(set, asked as Asked<'costs'>)
                        : kind === 'results'
                          ? await results(set, asked as Asked<'results'>)
                          : kind === 'summary'
                            ? await summary(set, asked as Asked<'summary'>)
                            : await saved(set, asked as Asked<'saved'>));
  const rows = add(built.sheets, (sheet) => sheet.rows.length);
  if (built.sheets.some((sheet) => sheet.rows.length > rowLimit)) throw new PermanentFailure('tooLarge');
  if (ask.format === 'page' && rows > pageLimit) throw new PermanentFailure('tooLong');

  const { member } = set;
  const zone = member.time_zone;
  const span = (from: string, through: string) => fill(t.repSpan, { from: day(from), through: day(through) });
  const period: Line[] = [];
  if (timeless(kind, asked)) period.push([t.repPeriod, t.fileCountedNow]);
  else if (kind === 'deals') {
    if (asked.from) period.push([t.openedFrom, day(asked.from as string)]);
    if (asked.through) period.push([t.openedUntil, day(asked.through as string)]);
  } else if (kind === 'customers') {
    if (asked.from) period.push([t.fileFirstSeen, span(asked.from as string, asked.through as string)]);
  } else if (!ownPeriod.has(kind)) {
    const covered = periodOf(asked as Asked<'sales'>, zone);
    period.push([t.repPeriod, span(covered.from, covered.through)]);
    if (asked.compare && (kind === 'overview' || kind === 'losses')) {
      const earlier = previousOf(covered);
      period.push([t.fileComparedWith, span(earlier.from, earlier.through)]);
    }
  }
  return {
    business: { id: member.id, name: member.name, logo: member.logo_id },
    title: built.title,
    locale,
    zone,
    names: [
      [t.business, oneLine(member.name)],
      [t.fileReport, oneLine(built.title)],
    ],
    about: [
      ...period,
      ...built.about,
      ...narrowed,
      [t.customerZone, zone],
      [t.fileExportedBy, by],
      [t.fileExportedAt, set.moment(new Date())],
      ...(built.counted === undefined ? [] : [[t.fileRowCount, String(built.counted)] as Line]),
    ].map(([label, value]): Line => [label, oneLine(value)]),
    sheets: built.sheets,
    rows: built.counted ?? rows,
  };
}
