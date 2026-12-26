import type { Transaction } from '../db.ts';
import type { Period } from './filters.ts';
import { combine, inHome, type Combined, type Pile } from './money.ts';

/** The only platform whose accounts this app reads by itself. */
export const accountFamily = 'meta';

/**
 * What adverts cost, each day once. A day counts from the connected accounts when every one of them reported it whole,
 * else from the files. A day that neither knows is missing, and nothing may be worked out as if it had cost nothing.
 * It stands behind `facts` and uses the same first values. `shown` says in SQL whether this reader sees the costs.
 */
export const costs = (shown: string) => `known_day as (
  select d.family,d.day,d.account_id,(d.account_id is null or d.time_zone=$2)
    and (d.read_at>=(d.day+1)::timestamp at time zone $2 or d.day>=(b.as_at at time zone $2)::date) whole
  from ad_spend_days d cross join bounds b where ${shown} and d.workspace_id=$1 and d.day between b.first_day and b.last_day
), cost_day as (
  select f.family,g.day,g.day<(b.as_at at time zone $2)::date past,
    exists (select 1 from known_day k where k.family=f.family and k.day=g.day and k.account_id is not null and k.whole)
      and not exists (select 1 from ad_accounts a where a.workspace_id=$1 and a.ended_at is null and f.family='${accountFamily}'
        and a.from_day<=g.day and not exists (select 1 from known_day k where k.account_id=a.id and k.day=g.day and k.whole)) by_account,
    exists (select 1 from known_day k where k.family=f.family and k.day=g.day and k.account_id is null) by_file,
    exists (select 1 from known_day k where k.family=f.family and k.day=g.day and k.account_id is null and k.whole) file_whole
  from (select family from ad_spend_days where workspace_id=$1
      union select '${accountFamily}' from ad_accounts where workspace_id=$1 and ended_at is null) f
    cross join bounds b cross join lateral (
      select x::date "day" from generate_series(b.first_day::timestamp,b.last_day::timestamp,interval '1 day') x) g
  where ${shown}
), cost as (
  select a.*,g.family,r.rate::float8 rate from ad_spend a cross join bounds b join workspaces w on w.id=a.workspace_id
    join campaigns g on (g.workspace_id,g.id)=(a.workspace_id,a.campaign_id)
    join cost_day s on s.family=g.family and s.day=a.day
    left join lateral (select case when a.currency=w.currency then 1 else (select x.rate from fx_rates x where x.workspace_id=$1
      and x.home=w.currency and x.currency=a.currency and x.day<=a.day order by x.day desc limit 1) end rate) r on true
  where ${shown} and a.workspace_id=$1 and a.day between b.first_day and b.last_day and ($10::uuid is null or a.campaign_id=$10)
    and case when s.by_account then a.account_id is not null when s.by_file then a.account_id is null else true end
)`;

export type Spent = { currency: string; amount: number; rate: number | null };
/** Why nothing can be worked out from the cost. */
export type Gap = 'noSpend' | 'incomplete' | 'zeroSpend' | 'noRate';
export type Figures = {
  orders: number;
  receipts: Combined;
  /** Customers who paid and did not get everything back, each counted once. */
  payers: number;
  spend: { currency: string; amount: number }[];
  spendMinor: number | null;
  /** Why the cost cannot be divided by anything. Empty when it can, or when the reader does not see it. */
  costGap: Gap | null;
  costPerQualified: number | null;
  costPerPayer: number | null;
  ratio: number | null;
  /** Why there is no ratio. Also empty when the reader does not see the spend. */
  gap: Gap | null;
};

export function figures(
  { qualified, payers }: { qualified: number; payers: number },
  piles: Pile[],
  spent: Spent[],
  { home, shown, incomplete }: { home: string; shown: boolean; incomplete: boolean },
): Figures {
  const receipts = combine(piles, home);
  const unpriced = spent.some(({ rate, amount }) => rate === null && amount > 0);
  const spendMinor =
    !spent.length || unpriced
      ? null
      : Math.round(
          spent.reduce((total, row) => total + inHome(row.amount, row.currency, row.rate ?? 0, home), 0),
        );
  const costGap: Gap | null = !shown
    ? null
    : !spent.length
      ? 'noSpend'
      : incomplete
        ? 'incomplete'
        : unpriced
          ? 'noRate'
          : spendMinor
            ? null
            : 'zeroSpend';
  const usable = shown && !costGap ? spendMinor : null;
  const gap = costGap ?? (shown && receipts.missing.length ? 'noRate' : null);
  const totals = new Map<string, number>();
  for (const { currency, amount } of spent) totals.set(currency, (totals.get(currency) ?? 0) + amount);
  return {
    orders: piles.reduce((total, { orders }) => total + orders, 0),
    receipts,
    payers,
    spend: [...totals].map(([currency, amount]) => ({ currency, amount })),
    spendMinor,
    costGap,
    costPerQualified: usable && qualified ? Math.round(usable / qualified) : null,
    costPerPayer: usable && payers ? Math.round(usable / payers) : null,
    ratio: usable && !gap ? receipts.netMinor / usable : null,
    gap,
  };
}

/** What is known about the costs of one platform in the days of a report. */
export type CostState = {
  family: string;
  /** Days that are over and that nothing covers, as spans. */
  missing: { from: string; through: string }[];
  missingDays: number;
  accounts: {
    id: string;
    name: string;
    syncedAt: string | null;
    failure: string | null;
    ended: boolean;
  }[];
  /** The last file, and who brought it. */
  file: { at: string; by: string | null } | null;
  /** Zones in which the days of files began, where that was not the zone of today. */
  otherZones: string[];
};

export const spans = (days: string[]) => {
  const found: CostState['missing'] = [];
  for (const day of [...days].sort()) {
    const last = found.at(-1);
    if (last && Date.parse(day) - Date.parse(last.through) === 86_400_000) last.through = day;
    else found.push({ from: day, through: day });
  }
  return found;
};

/** One JSON value with everything `costStates` needs, for the query that already has the days. */
export const costDays = `coalesce((select json_agg(json_build_object('family',family,'days',days)) from (
  select family,coalesce(json_agg(day::text order by day) filter (where past and not by_account and not file_whole),'[]'::json) days
  from cost_day group by family) x),'[]')`;
export type CostDays = { family: string; days: string[] }[];

export async function costStates(tx: Transaction, days: CostDays, zone: string, period: Period) {
  if (!days.length) return [];
  const { rows: accounts } = await tx.query<CostState['accounts'][number]>(
    `select id,name,synced_at "syncedAt",failure,ended_at is not null ended from ad_accounts a
     where ended_at is null or exists (select 1 from ad_spend_days d where d.account_id=a.id)
     order by ended_at is not null,name,id`,
  );
  const { rows: files } = await tx.query<{ family: string; at: string; by: string | null }>(
    `select distinct on (d.family) d.family,d.read_at at,m.name "by" from ad_spend_days d
       left join memberships m on (m.workspace_id,m.user_id)=(d.workspace_id,d.read_by)
     where d.account_id is null order by d.family,d.read_at desc,d.day desc`,
  );
  const { rows: zones } = await tx.query<{ family: string; time_zone: string }>(
    `select distinct family,time_zone from ad_spend_days where account_id is null and time_zone<>$1 and day between $2 and $3
     order by family,time_zone`,
    [zone, period.from, period.through],
  );
  return days
    .map(({ family, days: missing }): CostState => {
      const file = files.find((row) => row.family === family);
      return {
        family,
        missing: spans(missing),
        missingDays: missing.length,
        accounts: family === accountFamily ? accounts : [],
        file: file ? { at: file.at, by: file.by } : null,
        otherZones: zones.filter((row) => row.family === family).map((row) => row.time_zone),
      };
    })
    .sort((left, right) => left.family.localeCompare(right.family));
}
