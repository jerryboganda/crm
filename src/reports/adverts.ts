import { z } from 'zod';
import { auditOnce } from '../access.ts';
import { scoped } from '../db.ts';
import { uuid } from '../http.ts';
import {
  costDays,
  costs,
  costStates,
  figures,
  type CostDays,
  type CostState,
  type Figures,
  type Spent,
} from './costs.ts';
import { facts } from './facts.ts';
import { factValues, periodOf, requireReader, type ReportFilters } from './filters.ts';
import { combine, type Pile } from './money.ts';

export const advertLevel = z.enum(['set', 'ad']);
export type AdvertLevel = z.infer<typeof advertLevel>;
export type AdvertRow = Figures & {
  id: string;
  family: string;
  name: string;
  /** The platform's own id, which tells two of the same name apart. */
  ref: string | null;
  campaign: string;
  /** The ad set of an advert, where it is known. */
  set: string | null;
  enquiries: number;
  qualified: number;
  converted: number;
};
export type AdvertReport = {
  timeZone: string;
  currency: string;
  generatedAt: string;
  from: string;
  through: string;
  level: AdvertLevel;
  spendCompares: boolean;
  rows: AdvertRow[];
  /** There are more than the list shows. */
  more: boolean;
  /** Costs that came for a whole campaign or ad set, so nobody can say which part belongs to which row. */
  unsplit: { currency: string; amount: number }[];
  /** What adverts brought without a visit that names the ad set or the advert. */
  unplaced: { qualified: number; payers: number; netMinor: number };
  costs: CostState[];
};

type Raw = {
  at: string;
  cost_days: CostDays;
  sales: (Pile & { unit: string | null })[];
  payers: { unit: string | null; n: number }[];
  spent: (Spent & { unit: string | null; campaign_id: string })[];
  unplaced: number;
  units: (Pick<
    AdvertRow,
    'id' | 'family' | 'name' | 'ref' | 'campaign' | 'set' | 'enquiries' | 'qualified' | 'converted'
  > & { campaign_id: string })[];
};

/** The report on campaigns, one level down: the same rows and the same rules, by ad set or by advert. */
export function advertReport(
  actor: string,
  workspace: string,
  filters: ReportFilters,
  level: AdvertLevel,
  most = 300,
) {
  uuid.parse(workspace);
  const unit = level === 'ad' ? 'ad_unit' : 'set_unit';
  return scoped(
    actor,
    workspace,
    async (tx): Promise<AdvertReport> => {
      const { time_zone: zone, currency: home, scope } = await requireReader(tx, workspace, actor);
      const { team, staff, channel, product, source } = filters;
      const spendCompares = scope === 'all' && !(team || staff || channel || product || source);
      const period = periodOf({ ...filters, grain: 'day' }, zone);
      const { rows } = await tx.query<{ report: Raw }>(
        `with ${facts}, ${costs(String(spendCompares))}, spent as (
           select c.campaign_id,${level === 'ad' ? 'c.ad_id' : 'coalesce(c.adset_id,u.parent_id)'} unit,c.currency,c.rate,sum(c.amount)::float8 amount
           from cost c left join ad_units u on (u.workspace_id,u.id)=(c.workspace_id,c.ad_id) group by 1,2,3,4
         ), about as (
           select unit from spent union select ${unit} from enquiry union select ${unit} from deal
           union select ${unit} from sale where advertised
         ) select json_build_object('at',b.as_at,'cost_days',${costDays},
           'sales',coalesce((select json_agg(x) from (select ${unit} unit,currency,rate,count(*)::int orders,sum(amount)::float8 gross,
             sum(refunded)::float8 refunds from sale where advertised group by 1,2,3) x),'[]'),
           'payers',coalesce((select json_agg(x) from (select ${unit} unit,count(distinct contact_id)::int n from sale
             where advertised and amount>refunded group by 1) x),'[]'),
           'spent',coalesce((select json_agg(x) from spent x),'[]'),
           'unplaced',(select count(*)::int from deal where qualified and by_ad and ${unit} is null),
           'units',coalesce((select json_agg(x) from (select u.id,u.family,u.name,u.ref,u.campaign_id,g.name campaign,p.name "set",
             (select count(*)::int from enquiry e where e.${unit}=u.id) enquiries,
             (select count(*)::int from deal d where d.${unit}=u.id and d.qualified) qualified,
             (select count(*)::int from deal d where d.${unit}=u.id and d.converted) converted
             from about a join ad_units u on u.workspace_id=$1 and u.id=a.unit
               join campaigns g on (g.workspace_id,g.id)=(u.workspace_id,u.campaign_id)
               left join ad_units p on (p.workspace_id,p.id)=(u.workspace_id,u.parent_id)) x),'[]')
         ) report from bounds b`,
        factValues(workspace, zone, period),
      );
      const { at, cost_days, sales, payers, spent, units, unplaced } = rows[0].report;
      const states = await costStates(tx, cost_days, zone, period);
      const loose = spent.filter((row) => !row.unit);
      const coarse = new Set(loose.filter(({ amount }) => amount > 0).map(({ campaign_id }) => campaign_id));
      const paid = (id: string | null) => payers.find((row) => row.unit === id)?.n ?? 0;
      const all = units
        .map(({ campaign_id, ...row }): AdvertRow => ({
          ...row,
          ...figures(
            { qualified: row.qualified, payers: paid(row.id) },
            sales.filter((pile) => pile.unit === row.id),
            spent.filter((cost) => cost.unit === row.id),
            {
              ...{ home, shown: spendCompares },
              // Part of the campaign's cost has no ad set or advert, and some of it may belong here.
              incomplete:
                coarse.has(campaign_id) ||
                states.some((state) => state.family === row.family && state.missingDays > 0),
            },
          ),
        }))
        .sort(
          (left, right) =>
            (right.spendMinor ?? 0) - (left.spendMinor ?? 0) ||
            right.receipts.netMinor - left.receipts.netMinor ||
            left.name.localeCompare(right.name),
        );
      const unsplit = new Map<string, number>();
      for (const { currency, amount } of loose)
        if (amount) unsplit.set(currency, (unsplit.get(currency) ?? 0) + amount);
      await auditOnce(tx, workspace, actor, 'report.campaigns', `${period.from}/${period.through}`);
      return {
        ...{ timeZone: zone, currency: home, generatedAt: at, from: period.from, through: period.through },
        ...{ level, spendCompares, costs: states },
        rows: all.slice(0, most),
        more: all.length > most,
        unsplit: [...unsplit].map(([currency, amount]) => ({ currency, amount })),
        unplaced: {
          qualified: unplaced,
          payers: paid(null),
          netMinor: combine(
            sales.filter((pile) => !pile.unit),
            home,
          ).netMinor,
        },
      };
    },
    'report.adverts',
  );
}
