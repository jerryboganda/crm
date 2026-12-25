import type { Transaction } from '../db.ts';
import { currencyDigits } from '../money.ts';
import { regionOf, type CountedCategory } from './markets.ts';

/** Delivered messages of one month that are alike in everything that decides their price. */
export type Tally = {
  channel: string;
  country: string | null;
  category: CountedCategory;
  exempt: 'advert' | 'phone' | null;
  /** Costs nothing, because it is exempt or among the replies the provider gives away. */
  free: boolean;
  followup: boolean;
  count: number;
  currency: string | null;
  /** Millionths of the currency for one message, or null while the price list says nothing about it. */
  price: number | null;
};

const regionList = JSON.stringify(regionOf);
/** The newest price that covers a country on a day. Its own price beats its group's, and that beats the general one. */
const priceFor = (country: string, category: string, day: string, regions: string) =>
  `(select p.currency::text currency,p.price::float8 price from message_prices p
     where p.category=${category} and p.starts_on<=${day} and p.market in (${country},${regions}::jsonb->>${country}::text,'*')
     order by (p.market=${country}) desc nulls last,p.market<>'*' desc,p.starts_on desc limit 1)`;
/** The replies a number may send for free in the month that starts on `first`. */
export const freeReplies = (first: string) =>
  `coalesce((select free_replies from message_allowances where starts_on<=${first} order by starts_on desc limit 1),0)`;
/** The two moments a month runs between, in the business's own time. */
export const within = (at: string, first: string, zone: string) =>
  `${at}>=${first}::timestamp at time zone ${zone} and ${at}<(${first}+interval '1 month') at time zone ${zone}`;

/** What one month counted. `month` is its first day, and days are the business's own. */
export async function tallyOf(tx: Transaction, workspace: string, month: string) {
  const { rows } = await tx.query<Tally>(
    `with home as (select time_zone zone,$2::date first,${freeReplies('$2::date')} allowed from workspaces where id=$1),
       counted as (select c.*,(c.delivered_at at time zone h.zone)::date "day",
         c.exempt is not null or (c.category='service' and h.allowed>=row_number() over (
           partition by c.channel_id,c.category,c.exempt is null order by c.delivered_at,c.message_id)) free
         from message_charges c cross join home h where c.workspace_id=$1 and ${within('c.delivered_at', 'h.first', 'h.zone')}),
       daily as (select channel_id,country::text country,category,exempt,free,followup,"day",count(*)::int count
         from counted group by 1,2,3,4,5,6,7)
     select d.channel_id channel,d.country,d.category,d.exempt,d.free,d.followup,sum(d.count)::int count,p.currency,p.price
     from daily d left join lateral ${priceFor('d.country', 'd.category', 'd."day"', '$3')} p on not d.free
     group by d.channel_id,d.country,d.category,d.exempt,d.free,d.followup,p.currency,p.price
     order by d.country nulls last,d.category,d.free,d.followup,p.price`,
    [workspace, month, regionList],
  );
  return rows;
}

/** What the counted messages cost, for each currency apart, and how many nobody can price yet. */
export function costOf(rows: Tally[]) {
  const amounts = new Map<string, number>();
  let unpriced = 0;
  for (const { free, count, currency, price } of rows) {
    if (free) continue;
    if (currency === null || price === null) unpriced += count;
    else amounts.set(currency, (amounts.get(currency) ?? 0) + count * price);
  }
  return { amounts: [...amounts].map(([currency, amount]) => ({ currency, amount })), unpriced };
}

export const microsPerMinor = (currency: string) => 10 ** (6 - currencyDigits(currency));

export type Spending = {
  paid_followups: boolean;
  cap: number | null;
  currency: string | null;
  warn_share: number;
};
export async function spendingRules(tx: Transaction): Promise<Spending> {
  const { rows } = await tx.query<Spending>(
    'select paid_followups,cap::float8 cap,currency::text currency,warn_share from message_spending',
  );
  return rows[0] ?? { paid_followups: true, cap: null, currency: null, warn_share: 80 };
}

/** The first day of the month that `at` falls in, where the business is. */
export const monthAt = async (tx: Transaction, workspace: string, at = new Date()) =>
  (
    await tx.query<{ month: string }>(
      'select date_trunc(\'month\',$2::timestamptz at time zone time_zone)::date::text "month" from workspaces where id=$1',
      [workspace, at.toISOString()],
    )
  ).rows[0].month;

/**
 * What follow-ups that have left but are not reported as delivered may still add. After three days without a report the
 * customer's phone is most likely off, and holding the money any longer would hold up everyone else.
 */
export async function onTheWay(
  tx: Transaction,
  workspace: string,
  currency: string,
  { besides = null, at = new Date() }: { besides?: string | null; at?: Date } = {},
) {
  const { rows } = await tx.query<{ amount: number }>(
    `select coalesce(sum(p.price),0)::float8 amount from messages m
       join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
       join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id) join workspaces w on w.id=m.workspace_id
       cross join lateral (select date_trunc('month',$5::timestamptz at time zone w.time_zone)::date first) f
       cross join lateral (select lower(coalesce(m.template->>'category','service')) category,customer_country(c.workspace_id,c.id) country) k
       cross join lateral ${priceFor('k.country', 'k.category', '($5::timestamptz at time zone w.time_zone)::date', '$4')} p
     where m.workspace_id=$1 and h.kind='whatsapp' and m.outreach_id is not null and m.outreach_id is distinct from $3::uuid
       and m.state in ('queued','sending','sent','unsure') and m.created_at>$5::timestamptz-interval '3 days'
       and p.currency=$2 and not free_by_advert(c.workspace_id,c.id,m.created_at)
       and not exists (select 1 from message_charges x where (x.workspace_id,x.message_id)=(m.workspace_id,m.id))
       and (k.category<>'service' or ${freeReplies('f.first')}<=(select count(*) from message_charges x where x.workspace_id=m.workspace_id
         and x.channel_id=h.id and x.category='service' and x.exempt is null and ${within('x.delivered_at', 'f.first', 'w.time_zone')}))`,
    [workspace, currency, besides, regionList, at.toISOString()],
  );
  return rows[0].amount;
}

export type Asked = {
  workspace: string;
  conversation: string;
  channel: string;
  /** The category of its template, or null for free text inside the reply window. */
  category: string | null;
  /** The plan this belongs to. Nothing leaves for a preview, so that has none. */
  outreach: string | null;
};

/**
 * Why a follow-up may not spend money now, or nothing. Answers to customers never come here. A template counts as paid
 * until the price list says it is free. Free text counts as paid only once a price for replies has been entered.
 */
export async function spendingStops(tx: Transaction, asked: Asked, clock: Date) {
  const { workspace, conversation, channel, outreach } = asked;
  const rules = await spendingRules(tx);
  if (rules.paid_followups && rules.cap === null) return null;
  const category = asked.category?.toLowerCase() ?? 'service';
  const month = await monthAt(tx, workspace, clock);
  const { rows } = await tx.query<{
    advert: boolean;
    currency: string | null;
    price: number | null;
    left: number;
  }>(
    `select free_by_advert($1,$2,$5::timestamptz) advert,p.currency,p.price,
       ${freeReplies('$7::date')}-(select count(*) from message_charges x where x.workspace_id=$1 and x.channel_id=$3
         and x.category='service' and x.exempt is null and ${within('x.delivered_at', '$7::date', 'w.time_zone')})::int "left"
     from workspaces w cross join lateral (select customer_country($1,$2) country) k
       left join lateral ${priceFor('k.country', '$4', '($5::timestamptz at time zone w.time_zone)::date', '$6')} p on true
     where w.id=$1`,
    [workspace, conversation, channel, category, clock.toISOString(), regionList, month],
  );
  const { advert, currency, price, left } = rows[0];
  if (advert || price === 0 || (category === 'service' && (price === null || left > 0))) return null;
  if (!rules.paid_followups) return 'paidOff' as const;
  if (price === null || currency !== rules.currency) return 'noPrice' as const;
  // Two follow-ups must not both fit into the last of the money. Taken last, so it cannot hold up anyone's chat.
  if (outreach) await tx.query('select pg_advisory_xact_lock(hashtextextended($1,139001))', [workspace]);
  const spent =
    costOf(await tallyOf(tx, workspace, month)).amounts.find((row) => row.currency === rules.currency)
      ?.amount ?? 0;
  const leaving = await onTheWay(tx, workspace, rules.currency!, { besides: outreach, at: clock });
  return spent + leaving + price > rules.cap! * microsPerMinor(rules.currency!)
    ? ('spendCap' as const)
    : null;
}

/** Whether offers through this number would cost money while paid follow-ups are switched off. */
export async function offersSwitchedOff(tx: Transaction, workspace: string, channel: string) {
  if ((await spendingRules(tx)).paid_followups) return false;
  const { rows } = await tx.query<{ paid: boolean }>(
    `select h.kind='whatsapp' and coalesce((select bool_or(p.price>0) from (select distinct on (market) price from message_prices
         where category='marketing' and starts_on<=(now() at time zone w.time_zone)::date order by market,starts_on desc) p),true) paid
     from channels h join workspaces w on w.id=h.workspace_id where w.id=$1 and h.id=$2`,
    [workspace, channel],
  );
  return rows[0]?.paid ?? false;
}
