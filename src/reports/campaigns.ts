import { auditOnce, inScope, isColleague, isOwnTeam } from '../access.ts';
import { scoped } from '../db.ts';
import { uuid } from '../http.ts';
import { facts, windowDays } from './facts.ts';
import { factValues, periodOf, requireReader, type Journey, type ReportFilters } from './filters.ts';
import { combine, inHome, type Combined, type Pile } from './money.ts';

export type JourneyRow = {
  journey: Journey;
  enquiries: number;
  opportunities: number;
  qualified: number;
  converted: number;
  orders: number;
  receipts: Combined;
};
export type CampaignRow = {
  /** Missing when a link names a campaign that no spend or person has claimed. */
  id: string | null;
  family: string;
  name: string;
  /** An id or a person joined the sale to the campaign, or only a matching name did. */
  proof: 'confirmed' | 'inferred' | null;
  keys: { key: string; proof: 'id' | 'name' | 'person' }[];
  enquiries: number;
  opportunities: number;
  qualified: number;
  converted: number;
  orders: number;
  receipts: Combined;
  spend: { currency: string; amount: number }[];
  spendMinor: number | null;
  ratio: number | null;
  /** Why there is no ratio. Also empty when the reader does not see the spend. */
  gap: 'noSpend' | 'zeroSpend' | 'noRate' | null;
};
export type CampaignReport = {
  timeZone: string;
  currency: string;
  generatedAt: string;
  from: string;
  through: string;
  windowDays: number;
  /** An advert is paid for once for every team, so one team's supervisor sees its results and not its cost. */
  companySpend: boolean;
  /** Nor is it known for one person, item or source, so a report about only these shows no cost and no return. */
  spendCompares: boolean;
  journeys: JourneyRow[];
  campaigns: CampaignRow[];
  /** Every credited sale of a campaign with known spend, over that spend. */
  ratio: number | null;
  spendMinor: number;
  creditedMinor: number;
  /** Net receipts that no counted campaign can claim. */
  outsideMinor: number;
  receipts: Combined;
};

type Raw = {
  at: string;
  journeys: Omit<JourneyRow, 'orders' | 'receipts'>[];
  sales: (Pile & {
    journey: Journey | null;
    advertised: boolean;
    campaign_id: string | null;
    family: string | null;
    name: string | null;
    proof: 'id' | 'name' | 'person' | null;
  })[];
  known: {
    id: string;
    family: string;
    name: string;
    keys: CampaignRow['keys'];
    enquiries: number;
    opportunities: number;
    qualified: number;
    converted: number;
    spend: { currency: string; amount: number; rate: number | null }[];
  }[];
};

/** A campaign whose name this person may read: one that brought a customer they can open. */
export const isOwnCampaign = (campaign: string) => `(current_setting('crm.scope',true)='all' or exists (
           select 1 from campaign_keys k join touches v on v.workspace_id=k.workspace_id and touch_family(v.source)=k.family
               and k.key in (lower(v.campaign_ref),lower(v.campaign))
             join conversations c on (c.workspace_id,c.id)=(v.workspace_id,v.conversation_id)
           where (k.workspace_id,k.campaign_id)=(${campaign}.workspace_id,${campaign}.id) and ${inScope('c')}))`;

/** What the filters offer. Whoever left and whatever was archived still has past work, so they stay in the lists. */
export const campaignNames = (actor: string, workspace: string) =>
  scoped(
    actor,
    uuid.parse(workspace),
    async (tx) => {
      await requireReader(tx, workspace, actor);
      const { rows } = await tx.query<{ id: string; family: string; name: string }>(
        `select id,family,name from campaigns g where ${isOwnCampaign('g')}
         order by lower(name),family limit 500`,
      );
      const { rows: people } = await tx.query<{ id: string; name: string; left: boolean }>(
        `select user_id id,name,revoked_at is not null "left" from memberships m
         where workspace_id=$1 and ${isColleague('m')} order by revoked_at is not null,name,user_id`,
        [workspace],
      );
      const { rows: teams } = await tx.query<{ id: string; name: string; archived: boolean }>(
        `select id,name,archived_at is not null archived from teams t
         where workspace_id=$1 and ${isOwnTeam('t')} order by archived_at is not null,name,id`,
        [workspace],
      );
      return { campaigns: rows, people, teams };
    },
    'report.campaigns',
  );
export type CampaignNames = Awaited<ReturnType<typeof campaignNames>>;

export async function campaignReport(actor: string, workspace: string, filters: ReportFilters) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<CampaignReport> => {
      const { time_zone: zone, currency: home, scope } = await requireReader(tx, workspace, actor);
      const companySpend = scope === 'all';
      const spendCompares =
        companySpend &&
        !filters.team &&
        !filters.staff &&
        !filters.channel &&
        !filters.product &&
        !filters.source;
      const period = periodOf({ ...filters, grain: 'day' }, zone);
      const { rows } = await tx.query<{ report: Raw }>(
        `with ${facts}, spent as (
           select a.campaign_id,a.currency,sum(a.amount)::float8 amount,r.rate::float8 rate from ad_spend a cross join bounds b
             join workspaces w on w.id=a.workspace_id
             left join lateral (select case when a.currency=w.currency then 1 else (select x.rate from fx_rates x where x.workspace_id=$1
               and x.home=w.currency and x.currency=a.currency and x.day<=a.day order by x.day desc limit 1) end rate) r on true
           where ${spendCompares} and a.workspace_id=$1 and a.day between b.first_day and b.last_day and ($10::uuid is null or a.campaign_id=$10)
           group by a.campaign_id,a.currency,r.rate
         ) select json_build_object('at',b.as_at,
           'journeys',coalesce((select json_agg(x) from (select coalesce(journey,'unknown') journey,sum(e)::int enquiries,
             sum(d)::int opportunities,sum(q)::int qualified,sum(v)::int converted from (
               select journey,1 e,0 d,0 q,0 v from enquiry
               union all select journey,0,1,qualified::int,converted::int from deal) y group by 1) x),'[]'),
           'sales',coalesce((select json_agg(x) from (select journey,advertised,campaign_id,family,
             case when campaign_id is null then campaign_name end name,proof,currency,rate,count(*)::int orders,
             sum(amount)::float8 gross,sum(refunded)::float8 refunds from sale group by 1,2,3,4,5,6,7,8) x),'[]'),
           'known',coalesce((select json_agg(x order by x.family,x.name) from (select c.id,c.family,c.name,
             coalesce((select json_agg(json_build_object('key',k.key,'proof',k.proof) order by k.proof,k.key) from campaign_keys k
               where (k.workspace_id,k.campaign_id)=(c.workspace_id,c.id)),'[]'::json) keys,
             (select count(*)::int from enquiry e where e.campaign_id=c.id) enquiries,
             (select count(*)::int from deal d where d.campaign_id=c.id) opportunities,
             (select count(*)::int from deal d where d.campaign_id=c.id and d.qualified) qualified,
             (select count(*)::int from deal d where d.campaign_id=c.id and d.converted) converted,
             coalesce((select json_agg(json_build_object('currency',s.currency,'amount',s.amount,'rate',s.rate)) from spent s
               where s.campaign_id=c.id),'[]'::json) spend
             from campaigns c where c.workspace_id=$1 and ($10::uuid is null or c.id=$10)) x),'[]')
         ) report from bounds b`,
        factValues(workspace, zone, period),
      );
      const { at, journeys, sales, known } = rows[0].report;
      const names = new Set([...journeys, ...sales].map(({ journey }) => journey ?? 'unknown'));
      const blank = { enquiries: 0, opportunities: 0, qualified: 0, converted: 0 };
      const byJourney = [...names].map((journey): JourneyRow => {
        const piles = sales.filter((sale) => (sale.journey ?? 'unknown') === journey);
        return {
          journey,
          ...blank,
          ...journeys.find((row) => row.journey === journey),
          orders: piles.reduce((total, { orders }) => total + orders, 0),
          receipts: combine(piles, home),
        };
      });

      const credited = sales.filter(({ advertised }) => advertised);
      const rowOf = (
        base: Pick<
          CampaignRow,
          'id' | 'family' | 'name' | 'keys' | 'enquiries' | 'opportunities' | 'qualified' | 'converted'
        >,
        piles: Raw['sales'],
        spend: Raw['known'][number]['spend'],
      ): CampaignRow => {
        const receipts = combine(piles, home);
        const unpriced = spend.some(({ rate, amount }) => rate === null && amount > 0);
        const spendMinor =
          !spend.length || unpriced
            ? null
            : Math.round(
                spend.reduce(
                  (total, row) => total + inHome(row.amount, row.currency, row.rate ?? 0, home),
                  0,
                ),
              );
        const gap = !spendCompares
          ? null
          : !spend.length
            ? 'noSpend'
            : unpriced || receipts.missing.length
              ? 'noRate'
              : spendMinor
                ? null
                : 'zeroSpend';
        return {
          ...base,
          proof: !piles.length
            ? null
            : piles.every(({ proof }) => proof === 'id' || proof === 'person')
              ? 'confirmed'
              : 'inferred',
          orders: piles.reduce((total, { orders }) => total + orders, 0),
          receipts,
          spend: Object.entries(
            spend.reduce<Record<string, number>>((all, { currency, amount }) => {
              all[currency] = (all[currency] ?? 0) + amount;
              return all;
            }, {}),
          ).map(([currency, amount]) => ({ currency, amount })),
          spendMinor,
          ratio: gap === null && spendMinor ? receipts.netMinor / spendMinor : null,
          gap,
        };
      };
      const claimed = known.map(({ spend, ...base }) =>
        rowOf(
          base,
          credited.filter(({ campaign_id }) => campaign_id === base.id),
          spend,
        ),
      );
      const strays = new Map<string, Raw['sales']>();
      for (const sale of credited)
        if (!sale.campaign_id) {
          const key = `${sale.family}\n${sale.name ?? ''}`;
          strays.set(key, [...(strays.get(key) ?? []), sale]);
        }
      const campaigns = [
        ...claimed.filter((row) => row.orders || row.enquiries || row.opportunities || row.spend.length),
        ...[...strays.values()].map((piles) =>
          rowOf(
            { id: null, family: piles[0].family ?? '', name: piles[0].name ?? '', keys: [], ...blank },
            piles,
            [],
          ),
        ),
      ].sort((left, right) => right.receipts.netMinor - left.receipts.netMinor);
      const counted = campaigns.filter(({ ratio }) => ratio !== null);
      const spendMinor = counted.reduce((total, row) => total + (row.spendMinor ?? 0), 0);
      const creditedMinor = counted.reduce((total, { receipts }) => total + receipts.netMinor, 0);
      const receipts = combine(sales, home);
      await auditOnce(tx, workspace, actor, 'report.campaigns', `${period.from}/${period.through}`);
      return {
        timeZone: zone,
        currency: home,
        generatedAt: at,
        from: period.from,
        through: period.through,
        windowDays,
        companySpend,
        spendCompares,
        journeys: byJourney,
        campaigns,
        ratio: spendMinor ? creditedMinor / spendMinor : null,
        spendMinor,
        creditedMinor,
        outsideMinor: receipts.netMinor - creditedMinor,
        receipts,
      };
    },
    'report.campaigns',
  );
}
