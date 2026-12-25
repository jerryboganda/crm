import { auditOnce, inScope, isColleague, isOwnTeam } from '../access.ts';
import { scoped } from '../db.ts';
import { uuid } from '../http.ts';
import { facts, keysOf } from './facts.ts';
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
  /** Finds the orders behind the row. */
  key: string;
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
/** How much is known about where the paid orders came from. Each order counts in one of these. */
export type Proof = 'ad' | 'late' | 'organic' | 'other' | 'unknown';
/** What an advert platform claims for itself, beside what this app counted over the same days. */
export type PlatformRow = {
  family: string;
  /** For how many days somebody imported its numbers. */
  days: number;
  /** Null where the file did not say. */
  conversations: number | null;
  purchases: number | null;
  value: Combined | null;
  ours: { conversations: number; orders: number; receipts: Combined };
};
export type CampaignReport = {
  timeZone: string;
  currency: string;
  generatedAt: string;
  from: string;
  through: string;
  /** For how many days before a payment a paid click can get the credit, as this business chose. */
  windowDays: number;
  /** Conversations that an advert started, and deals of advert customers that turned out to be real. */
  started: number;
  qualifiedByAd: number;
  proof: Record<Proof, number>;
  /** Where the customers of the paid orders came from the first time and the last time. */
  ends: { journey: Journey; first: number; last: number }[];
  platforms: PlatformRow[];
  /** What this app counts in another way than a platform does. */
  reasons: Record<'late' | 'unknown' | 'matched' | 'byHand' | 'renewals' | 'refunds', number>;
  periodDays: number;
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
  window: number;
  qualified_by_ad: number;
  started: { family: string | null; count: number }[];
  proof: Partial<Record<Proof, number>>;
  ends: CampaignReport['ends'];
  reasons: CampaignReport['reasons'];
  platforms: {
    family: string;
    days: number;
    conversations: number | null;
    purchases: number | null;
    values: { currency: string; amount: number; rate: number | null }[] | null;
  }[];
  sales: (Pile & {
    journey: Journey | null;
    advertised: boolean;
    campaign_id: string | null;
    campaign_key: string;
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

/** Whether this reader may know that a campaign exists: one team's supervisor sees those that brought it somebody. */
export const seesCampaign = (campaign: string) =>
  `(current_setting('crm.scope',true)='all' or exists (
     select 1 from campaign_keys k join touches v on v.workspace_id=k.workspace_id and touch_family(v.source)=k.family and k.key in ${keysOf('v')}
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
        `select id,family,name from campaigns g where ${seesCampaign('g')} order by lower(name),family limit 500`,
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
         ), claims as (
           select g.family,a.day,a.conversations,a.purchases,a.purchase_value,a.currency,r.rate::float8 rate from ad_spend a cross join bounds b
             join workspaces w on w.id=a.workspace_id join campaigns g on (g.workspace_id,g.id)=(a.workspace_id,a.campaign_id)
             left join lateral (select case when a.currency=w.currency then 1 else (select x.rate from fx_rates x where x.workspace_id=$1
               and x.home=w.currency and x.currency=a.currency and x.day<=a.day order by x.day desc limit 1) end rate) r on true
           where ${spendCompares} and a.workspace_id=$1 and a.day between b.first_day and b.last_day and ($10::uuid is null or a.campaign_id=$10)
             and num_nonnulls(a.conversations,a.purchases,a.purchase_value)>0
         ) select json_build_object('at',b.as_at,
           'window',(select attribution_days from workspaces where id=$1),
           'qualified_by_ad',(select count(*)::int from deal where qualified and by_ad),
           'started',coalesce((select json_agg(x) from (select family,count(*)::int count from enquiry where started group by family) x),'[]'),
           'proof',coalesce((select json_object_agg(verdict,n) from (select verdict,count(*)::int n from sale group by verdict) x),'{}'),
           'ends',coalesce((select json_agg(x order by x.first+x.last desc,x.journey) from (select journey,sum(f)::int "first",sum(l)::int "last" from (
               select first_source journey,1 f,0 l from sale union all select last_source,0,1 from sale) y group by journey) x),'[]'),
           'reasons',(select json_build_object('late',count(*) filter (where verdict='late'),'unknown',count(*) filter (where verdict='unknown'),
               'matched',count(*) filter (where by_hand),'byHand',count(*) filter (where paid_by_hand),
               'renewals',count(*) filter (where kind in ('renewal','top_up')),'refunds',count(*) filter (where refunded>0)) from sale),
           'platforms',coalesce((select json_agg(x order by x.family) from (select family,count(distinct day)::int days,sum(conversations)::int conversations,
             sum(purchases)::float8 purchases,(select json_agg(json_build_object('currency',v.currency,'amount',v.amount,'rate',v.rate)) from (
               select currency,rate,sum(purchase_value)::float8 amount from claims i where i.family=c.family and purchase_value is not null
               group by currency,rate) v) "values" from claims c group by family) x),'[]'),
           'journeys',coalesce((select json_agg(x) from (select coalesce(journey,'unknown') journey,sum(e)::int enquiries,
             sum(d)::int opportunities,sum(q)::int qualified,sum(v)::int converted from (
               select journey,1 e,0 d,0 q,0 v from enquiry
               union all select journey,0,1,qualified::int,converted::int from deal) y group by 1) x),'[]'),
           'sales',coalesce((select json_agg(x) from (select journey,advertised,campaign_id,campaign_key,family,
             min(campaign_name) filter (where campaign_id is null) name,proof,currency,rate,count(*)::int orders,
             sum(amount)::float8 gross,sum(refunded)::float8 refunds
             from sale group by journey,advertised,campaign_id,campaign_key,family,proof,currency,rate) x),'[]'),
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
      const { at, journeys, sales, known, started, platforms, ...raw } = rows[0].report;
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
          | 'id'
          | 'key'
          | 'family'
          | 'name'
          | 'keys'
          | 'enquiries'
          | 'opportunities'
          | 'qualified'
          | 'converted'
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
          { ...base, key: base.id },
          credited.filter(({ campaign_id }) => campaign_id === base.id),
          spend,
        ),
      );
      const strays = new Map<string, Raw['sales']>();
      for (const sale of credited)
        if (!sale.campaign_id)
          strays.set(sale.campaign_key, [...(strays.get(sale.campaign_key) ?? []), sale]);
      const campaigns = [
        ...claimed.filter((row) => row.orders || row.enquiries || row.opportunities || row.spend.length),
        ...[...strays].map(([key, piles]) =>
          rowOf(
            { id: null, key, family: piles[0].family ?? '', name: piles[0].name ?? '', keys: [], ...blank },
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
        windowDays: raw.window,
        started: started.reduce((total, { count }) => total + count, 0),
        qualifiedByAd: raw.qualified_by_ad,
        proof: { ad: 0, late: 0, organic: 0, other: 0, unknown: 0, ...raw.proof },
        ends: raw.ends,
        reasons: raw.reasons,
        periodDays: (Date.parse(period.through) - Date.parse(period.from)) / 86_400_000 + 1,
        platforms: platforms.map(({ values, ...row }): PlatformRow => {
          const ours = credited.filter(({ family }) => family === row.family);
          return {
            ...row,
            value:
              values &&
              combine(
                values.map(({ amount, ...pile }) => ({ ...pile, gross: amount, refunds: 0, orders: 0 })),
                home,
              ),
            ours: {
              conversations: started.find(({ family }) => family === row.family)?.count ?? 0,
              orders: ours.reduce((total, { orders }) => total + orders, 0),
              receipts: combine(ours, home),
            },
          };
        }),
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
