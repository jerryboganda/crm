import { z } from 'zod';
import {
  audit,
  can,
  isColleague,
  isOwnTeam,
  leadsAll,
  membership,
  type Membership,
  teamOf,
} from './access.ts';
import { commissionAction, commissionIn, commissionRules, saveCommission } from './commission.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { combine, type Pile } from './reports/money.ts';
import { periodOf, targetPeriods, type TargetPeriod } from './target-periods.ts';

const day = z.iso.date().refine((value) => value >= '2000-01-01' && value <= '2100-12-31');
export const targetFilters = z
  .object({ period: z.enum(targetPeriods).default('month'), day: day.optional() })
  .strict();

/** One person or one team. Neither is the whole business. */
export const subject = { person: z.string().min(1).max(100).optional(), team: uuid.optional() };
export const targetAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('set-target'),
      ...subject,
      period: z.enum(targetPeriods),
      /** Any day of the first period it stands for. */
      day,
      deals: z.int().min(1).max(1_000_000).nullable(),
      value: z.int().min(1).max(1_000_000_000).nullable(),
    })
    .strict(),
  ...commissionAction,
]);
type TargetAction = Extract<z.infer<typeof targetAction>, { action: 'set-target' }>;

export type Target = { deals: number | null; value: number | null; currency: string };
type Money = { currency: string; gross: number; refunds: number };
export type TargetRow = {
  /** `nobody` holds sales that nobody is credited with, which have no target. */
  kind: 'person' | 'team' | 'everyone' | 'nobody';
  id: string | null;
  name: string | null;
  /** Somebody who no longer works here. */
  left: boolean;
  /** Null when nobody has set one. */
  target: Target | null;
  /** Paid orders, less those paid back in full. */
  deals: number;
  /** In the currency of the target, or else the business's own. */
  money: Money & { net: number };
  /** What was paid in currencies without a rate for that day. It is in none of the figures above. */
  apart: Money[];
  /** What is missing, never less than nothing. Null without such a target. */
  remaining: { deals: number | null; value: number | null };
  /** In tenths of a percent, rounded down so that 99.99% never reads as reached. Null without such a target. */
  reached: { deals: number | null; value: number | null };
};

const clock = `select w.currency home,w.time_zone zone,(now() at time zone w.time_zone)::date::text today from workspaces w where w.id=$1`;
export async function businessDay(tx: Transaction, workspace: string) {
  const { rows } = await tx.query<{ home: string; zone: string; today: string }>(clock, [workspace]);
  return rows[0];
}

/** Whose figures somebody sees: everyone's, those of their own teams, or only their own. */
function sightOf(member: Membership) {
  if (member.role === 'support') throw new ClientError(403, 'denied');
  if (leadsAll(member) || member.role === 'finance') return 'all';
  if (member.scope === 'teams') return 'teams';
  // Nobody can set a fair target for people whose results they cannot see.
  return can(member, 'change_targets') ? 'all' : 'own';
}

type Sold = Money & { owner: string | null; team: string | null; day: string; deals: number };
type InForce = Target & { user_id: string | null; team_id: string | null };

/** The newest target of each person, team and the business that had begun by the first day of a period. */
const inForce = (tx: Transaction, period: TargetPeriod, first: string) =>
  tx.query<InForce>(
    `select distinct on (user_id,team_id) user_id,team_id,deals,value::float8 "value",currency from sales_targets
     where period=$1 and starts_on<=$2::date order by user_id,team_id,starts_on desc,set_at desc`,
    [period, first],
  );

export const readTargets = (actor: string, workspace: string, filters: z.infer<typeof targetFilters>) =>
  scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor, false);
      const sight = sightOf(member);
      const { home, zone, today } = await businessDay(tx, workspace);
      const { period } = filters;
      const { from, through } = periodOf(period, filters.day ?? today);
      const { rows: sold } = await tx.query<Sold>(
        `select o.owner_id "owner",${teamOf('c')} team,q.currency,(o.settled_at at time zone $2)::date::text "day",
           sum(q.amount)::float8 gross,sum(o.refunded)::float8 refunds,(count(*) filter (where o.refunded<q.amount))::int deals
         from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
           join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
           join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
         where o.workspace_id=$1 and o.settled_at>=$3::date::timestamp at time zone $2
           and o.settled_at<($4::date+1)::timestamp at time zone $2 and o.settled_at<=now()
           and ($5::text is null or o.owner_id=$5) group by 1,2,3,4`,
        [workspace, zone, from, through, sight === 'own' ? actor : null],
      );
      const { rows: targets } = await inForce(tx, period, from);
      const { rows: rates } = await tx.query<{ home: string; currency: string; day: string; rate: number }>(
        'select home,currency,day::text,rate::float8 rate from fx_rates where day<=$1::date order by day desc',
        [through],
      );
      const { rows: people } = await tx.query<{ id: string; name: string; left: boolean }>(
        `select m.user_id id,m.name,m.revoked_at is not null "left" from memberships m
         where m.workspace_id=$1 and case when $2='own' then m.user_id=$3 else ${isColleague('m')}
           and (m.role<>'finance' or m.user_id=any($4::text[])) end order by m.name,m.user_id`,
        [workspace, sight, actor, sold.map(({ owner }) => owner)],
      );
      const { rows: teams } =
        sight === 'own'
          ? { rows: [] }
          : await tx.query<{ id: string; name: string }>(
              `select t.id,t.name from teams t where t.workspace_id=$1 and t.archived_at is null and ${isOwnTeam('t')}
               order by lower(t.name),t.id`,
              [workspace],
            );
      const rowOf = (
        about: Pick<TargetRow, 'kind' | 'id' | 'name'> & { left?: boolean },
        mine: (sale: Sold) => boolean,
        aims: (target: InForce) => boolean,
      ): TargetRow => {
        const set = targets.find(aims);
        const target =
          set && (set.deals || set.value)
            ? { deals: set.deals, value: set.value, currency: set.currency }
            : null;
        const currency = target?.value ? target.currency : home;
        const sales = sold.filter(mine);
        const piles = sales.map((sale): Pile => ({
          currency: sale.currency,
          orders: sale.deals,
          gross: sale.gross,
          refunds: sale.refunds,
          rate:
            sale.currency === currency
              ? 1
              : (rates.find(
                  (rate) => rate.home === currency && rate.currency === sale.currency && rate.day <= sale.day,
                )?.rate ?? null),
        }));
        const money = combine(piles, currency);
        const apart = money.missing.map((missing): Money => {
          const left = piles.filter((pile) => pile.rate === null && pile.currency === missing);
          const total = (field: 'gross' | 'refunds') => left.reduce((sum, pile) => sum + pile[field], 0);
          return { currency: missing, gross: total('gross'), refunds: total('refunds') };
        });
        const deals = sales.reduce((sum, sale) => sum + sale.deals, 0);
        const against = (aim: number | null | undefined, done: number) =>
          aim
            ? { left: Math.max(0, aim - done), share: Math.floor((done * 1000) / aim) }
            : { left: null, share: null };
        const [byDeals, byValue] = [against(target?.deals, deals), against(target?.value, money.netMinor)];
        return {
          left: false,
          ...about,
          target,
          deals,
          money: { currency, gross: money.grossMinor, refunds: money.refundsMinor, net: money.netMinor },
          apart,
          remaining: { deals: byDeals.left, value: byValue.left },
          reached: { deals: byDeals.share, value: byValue.share },
        };
      };
      const rows = [
        ...people
          .map((person) =>
            rowOf(
              { kind: 'person', ...person },
              ({ owner }) => owner === person.id,
              ({ user_id }) => user_id === person.id,
            ),
          )
          // Somebody who left is here only for what they sold.
          .filter(({ left, money, apart }) => !left || money.gross || apart.length),
        ...teams.map((team) =>
          rowOf(
            { kind: 'team', ...team },
            (sale) => sale.team === team.id,
            ({ team_id }) => team_id === team.id,
          ),
        ),
      ];
      if (sight === 'all') {
        if (sold.some(({ owner }) => !owner))
          rows.push(
            rowOf(
              { kind: 'nobody', id: null, name: null },
              ({ owner }) => !owner,
              () => false,
            ),
          );
        rows.push(
          rowOf(
            { kind: 'everyone', id: null, name: null },
            () => true,
            ({ user_id, team_id }) => !user_id && !team_id,
          ),
        );
      }
      return {
        period,
        from,
        through,
        today,
        home,
        rows,
        /** Whether anyone else's figures are here. */
        wide: sight !== 'own',
        mayChange: can(member, 'change_targets'),
        /** Null when the business has no commission, and for periods other than a month. */
        commission:
          period === 'month' ? await commissionIn(tx, member, actor, { from, through, zone, today }) : null,
      };
    },
    'targets.view',
  );
export type Targets = Awaited<ReturnType<typeof readTargets>>;

async function requireSetter(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  if (member.role === 'support' || !can(member, 'change_targets')) throw new ClientError(403, 'denied');
  return member;
}

export type SetTarget = Target & {
  id: string;
  user_id: string | null;
  team_id: string | null;
  period: TargetPeriod;
  starts_on: string;
  by: string;
};

/** Everything the page for setting targets needs: who can have one, and what stands now or begins later. */
export const readTargetSettings = (actor: string, workspace: string) =>
  scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await requireSetter(tx, workspace, actor);
      const { home, today } = await businessDay(tx, workspace);
      const { rows: people } = await tx.query<{ id: string; name: string }>(
        `select m.user_id id,m.name from memberships m where m.workspace_id=$1 and m.revoked_at is null
           and m.role<>'finance' and ${isColleague('m')} order by m.name,m.user_id`,
        [workspace],
      );
      const { rows: teams } = await tx.query<{ id: string; name: string }>(
        `select t.id,t.name from teams t where t.workspace_id=$1 and t.archived_at is null and ${isOwnTeam('t')}
         order by lower(t.name),t.id`,
        [workspace],
      );
      const { rows } = await tx.query<SetTarget>(
        `select s.id,s.user_id,s.team_id,s.period,s.starts_on::text,s.deals,s.value::float8 "value",s.currency,
           (select m.name from memberships m where (m.workspace_id,m.user_id)=(s.workspace_id,s.set_by)) "by"
         from sales_targets s where not exists (select 1 from sales_targets n where n.workspace_id=s.workspace_id
             and n.period=s.period and n.user_id is not distinct from s.user_id and n.team_id is not distinct from s.team_id
             and ((n.starts_on=s.starts_on and n.set_at>s.set_at) or (n.starts_on>s.starts_on and n.starts_on<=$1::date)))
         order by array_position(array['day','week','month'],s.period),s.starts_on`,
        [today],
      );
      const known = new Set([...people, ...teams].map(({ id }) => id));
      return {
        home,
        today,
        people,
        teams,
        /** One team's supervisor sets no target for the whole business. */
        wholeBusiness: member.scope !== 'teams',
        targets: rows.filter(({ user_id, team_id, deals, value, starts_on }) => {
          const whom = user_id ?? team_id;
          return (whom ? known.has(whom) : member.scope !== 'teams') && (deals || value || starts_on > today);
        }),
        /** Pay is the owner's business. */
        commission: member.role === 'owner' ? await commissionRules(tx) : null,
      };
    },
    'targets.settings',
  );
export type TargetSettings = Awaited<ReturnType<typeof readTargetSettings>>;

/** Makes sure that a target or a rule is for somebody or some team this person looks after. */
export async function requireSubject(
  tx: Transaction,
  member: Membership,
  { person, team }: { person?: string; team?: string },
) {
  if (person && team) throw new ClientError(400, 'invalid');
  if (!person && !team) {
    if (member.scope === 'teams') throw new ClientError(403, 'denied');
    return;
  }
  const { rows } = person
    ? await tx.query(
        `select 1 from memberships m where m.workspace_id=$1 and m.user_id=$2 and m.revoked_at is null
           and m.role<>'finance' and ${isColleague('m')} for share of m`,
        [member.id, person],
      )
    : await tx.query(
        `select 1 from teams t where t.workspace_id=$1 and t.id=$2 and t.archived_at is null and ${isOwnTeam('t')}`,
        [member.id, team],
      );
  if (!rows.length) throw new ClientError(404, 'missing', { subject: person ?? team });
}

async function setTarget(tx: Transaction, workspace: string, actor: string, action: TargetAction) {
  const member = await requireSetter(tx, workspace, actor);
  await requireSubject(tx, member, action);
  const { home, today } = await businessDay(tx, workspace);
  const { person = null, team = null, period, deals, value } = action;
  const { from } = periodOf(period, action.day);
  // What a finished period was measured by stays what it was.
  if (from < periodOf(period, today).from) throw new ClientError(400, 'targetPast');
  const { rows: before } = await tx.query<Target>(
    `select deals,value::float8 "value",currency from sales_targets where period=$1 and starts_on<=$2::date
       and user_id is not distinct from $3 and team_id is not distinct from $4::uuid order by starts_on desc,set_at desc limit 1`,
    [period, from, person, team],
  );
  const { rows } = await tx.query<{ id: string }>(
    `insert into sales_targets (workspace_id,user_id,team_id,period,starts_on,deals,value,currency,set_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
    [workspace, person, team, period, from, deals, value, home, actor],
  );
  const logged = ({ deals, value, currency }: Target) => ({ deals, value, currency });
  await audit(
    tx,
    workspace,
    actor,
    deals || value ? 'target.set' : 'target.removed',
    person ?? team ?? workspace,
    {
      ...(before[0] && { before: logged(before[0]) }),
      after: { period, from, deals, value, currency: home },
    },
  );
  return { id: rows[0].id };
}

export function actTargets(actor: string, workspace: string, action: z.infer<typeof targetAction>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      if (action.action === 'set-target') return setTarget(tx, workspace, actor, action);
      const member = await membership(tx, workspace, actor);
      if (member.role !== 'owner') throw new ClientError(403, 'denied');
      if (action.action === 'set-commission') await requireSubject(tx, member, action);
      return saveCommission(tx, workspace, actor, action, await businessDay(tx, workspace));
    },
    `targets.${action.action}`,
  );
}
