import { z } from 'zod';
import { audit, inTurn, isColleague, type Membership, teamOf } from './access.ts';
import type { Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { periodOf } from './target-periods.ts';

export const day = z.iso.date().refine((value) => value >= '2000-01-01' && value <= '2100-12-31');
/** One person or one team. Neither is everyone, or the whole business. */
export const subject = { person: z.string().min(1).max(100).optional(), team: uuid.optional() };
export const commissionAction = [
  z
    .object({
      action: z.literal('set-commission'),
      ...subject,
      from: day,
      /** Hundredths of a percent. Null ends the rule on that day, and the next wider one stands again. */
      rate: z.int().min(0).max(10_000).nullable(),
    })
    .strict(),
  z.object({ action: z.literal('close-commission'), month: day }).strict(),
] as const;
type CommissionAction = z.infer<(typeof commissionAction)[number]>;

const ruleFor = (
  whom: string,
) => `(select k.rate_bps from commission_rules k where k.workspace_id=$1 and ${whom}
  and k.starts_on<=s.day order by k.starts_on desc,k.set_at desc limit 1)`;
/**
 * Each sale of the days $3 to $4 in the time zone $2, with the commission it earns: a person's own rule before that of
 * the chat's team before everyone's. Whole numbers of the smallest unit, half of one rounded up, in the currency that was
 * paid. A sale that nobody is credited with earns none.
 */
const earned = `sold as (
  select o.workspace_id,o.ref,o.owner_id user_id,${teamOf('c')} team_id,q.currency,q.amount-o.refunded net,
    (o.settled_at at time zone $2)::date "day"
  from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
    join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
    join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
  where o.workspace_id=$1 and o.owner_id is not null and o.settled_at>=$3::date::timestamp at time zone $2
    and o.settled_at<($4::date+1)::timestamp at time zone $2 and o.settled_at<=now()
), earned as (
  select r.*,((r.net::bigint*r.rate_bps+5000)/10000)::int amount from (select s.*,coalesce(${ruleFor('k.user_id=s.user_id')},
    ${ruleFor('k.team_id=s.team_id')},${ruleFor('k.user_id is null and k.team_id is null')}) rate_bps from sold s) r
  where r.rate_bps is not null
)`;

type Span = { from: string; through: string; zone: string; today: string };
export type CommissionLine = {
  user_id: string;
  name: string;
  currency: string;
  net: number;
  amount: number;
  /** What the same month comes to now. Null until it is closed. */
  now: number | null;
};

const closingOf = (tx: Transaction, month: string) =>
  tx.query<{ id: string; at: Date; by: string }>(
    `select k.id,k.closed_at at,(select m.name from memberships m where (m.workspace_id,m.user_id)=(k.workspace_id,k.closed_by)) "by"
     from commission_closings k where k.month=$1::date`,
    [month],
  );

/** The commission of one month, or null when this business has never paid any. */
export async function commissionIn(tx: Transaction, member: Membership, actor: string, span: Span) {
  const { rows: any } = await tx.query(
    `select 1 from commission_rules where rate_bps is not null and starts_on<=$1::date limit 1`,
    [span.through],
  );
  if (!any.length) return null;
  const [closing] = (await closingOf(tx, span.from)).rows;
  // What somebody earns is for them and for whoever runs the work or the books.
  const wide = member.role === 'owner' || member.role === 'manager' || member.role === 'finance';
  const { rows } = await tx.query<CommissionLine>(
    `with ${earned}, kept as (select * from commission_lines where closing_id=$5::uuid),
       people as (select m.user_id,m.name from memberships m where m.workspace_id=$1
         and case when $6 then ${isColleague('m')} else m.user_id=$7 end)
     select coalesce(k.user_id,e.user_id) user_id,p.name,coalesce(k.currency,e.currency) currency,
       case when $5::uuid is null then coalesce(e.net,0) else coalesce(k.net,0) end net,
       case when $5::uuid is null then coalesce(e.amount,0) else coalesce(k.amount,0) end amount,
       case when $5::uuid is not null then coalesce(e.amount,0) end now
     from (select user_id,currency,sum(net)::float8 net,sum(amount)::float8 amount from earned group by 1,2) e
       full join (select user_id,currency,sum(net)::float8 net,sum(amount)::float8 amount from kept group by 1,2) k
         on (k.user_id,k.currency)=(e.user_id,e.currency)
       join people p on p.user_id=coalesce(k.user_id,e.user_id)
     order by p.name,1,3`,
    [member.id, span.zone, span.from, span.through, closing?.id ?? null, wide, actor],
  );
  return {
    closed: closing ? { by: closing.by, at: closing.at.toISOString() } : null,
    lines: rows,
    mayClose: member.role === 'owner' && !closing && span.through < span.today,
  };
}
export type Commission = NonNullable<Awaited<ReturnType<typeof commissionIn>>>;

/** The sales behind one line of commission, with the net revenue that it counts of each. */
export async function commissionOrders(
  tx: Transaction,
  workspace: string,
  { from, through, zone }: Omit<Span, 'today'>,
  person: string,
  currency: string,
) {
  const [closing] = (await closingOf(tx, from)).rows;
  const { rows } = await tx.query<{ ref: string; net: number }>(
    `with ${earned} select ref,net::float8 net from earned where $5::uuid is null and user_id=$6 and currency=$7
     union all select ref,net::float8 from commission_lines
       where workspace_id=$1 and closing_id=$5 and user_id=$6 and currency=$7`,
    [workspace, zone, from, through, closing?.id ?? null, person, currency],
  );
  return new Map(rows.map(({ ref, net }) => [ref, net]));
}

const lastClosed = async (tx: Transaction) =>
  (
    await tx.query<{ through: string | null }>(
      `select (max(month)+interval '1 month'-interval '1 day')::date::text through from commission_closings`,
    )
  ).rows[0].through;

/**
 * The rules that stand now or begin later, for the owner, and with their last day the earlier ones that still count for a
 * day of this month or the last one. A closed month keeps its figures, so no rule counts there any more.
 */
export async function commissionRules(tx: Transaction) {
  const { rows } = await tx.query<{
    id: string;
    who: string | null;
    kind: 'person' | 'team' | 'everyone';
    subject: string | null;
    starts_on: string;
    rate_bps: number | null;
    /** The day before a newer rule took over. Null while this one stands. */
    through: string | null;
    by: string;
  }>(
    `select s.id,case when s.user_id is not null then 'person' when s.team_id is not null then 'team' else 'everyone' end kind,
       coalesce(s.user_id,s.team_id::text) subject,s.starts_on::text,s.rate_bps,(next.day-1)::text through,
       coalesce((select m.name from memberships m where (m.workspace_id,m.user_id)=(s.workspace_id,s.user_id)),
         (select t.name from teams t where (t.workspace_id,t.id)=(s.workspace_id,s.team_id))) who,
       (select m.name from memberships m where (m.workspace_id,m.user_id)=(s.workspace_id,s.set_by)) "by"
     from commission_rules s join workspaces w on w.id=s.workspace_id
       cross join lateral (select (now() at time zone w.time_zone)::date today) now
       left join lateral (select min(n.starts_on) "day" from commission_rules n where n.workspace_id=s.workspace_id
         and n.user_id is not distinct from s.user_id and n.team_id is not distinct from s.team_id
         and n.starts_on>s.starts_on and n.starts_on<=now.today) next on true
     where not exists (select 1 from commission_rules n where n.workspace_id=s.workspace_id
         and n.user_id is not distinct from s.user_id and n.team_id is not distinct from s.team_id
         and n.starts_on=s.starts_on and n.set_at>s.set_at)
       and (next.day is null or next.day>greatest((date_trunc('month',now.today)-interval '1 month')::date,
         (select (max(month)+interval '1 month')::date from commission_closings)))
       and (s.rate_bps is not null or s.starts_on>now.today)
     order by s.user_id is null and s.team_id is null desc,s.team_id is not null desc,who,s.starts_on`,
  );
  return { rules: rows, closedThrough: await lastClosed(tx) };
}
export type CommissionRules = Awaited<ReturnType<typeof commissionRules>>;

export async function saveCommission(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: CommissionAction,
  { zone, today }: { zone: string; today: string },
) {
  // A rule must not slip into a month while that month is being closed.
  await inTurn(tx, `commission ${workspace}`);
  if (action.action === 'set-commission') {
    const { person = null, team = null, from, rate } = action;
    const closed = await lastClosed(tx);
    if (closed && from <= closed) throw new ClientError(409, 'commissionClosed');
    const { rows } = await tx.query<{ id: string }>(
      `insert into commission_rules (workspace_id,user_id,team_id,starts_on,rate_bps,set_by)
       values ($1,$2,$3,$4,$5,$6) returning id`,
      [workspace, person, team, from, rate, actor],
    );
    await audit(tx, workspace, actor, 'commission.rule', person ?? team ?? workspace, {
      after: { from, percent: rate === null ? null : rate / 100 },
    });
    return { id: rows[0].id };
  }
  const { from, through } = periodOf('month', action.month);
  if (through >= today) throw new ClientError(409, 'commissionOpen');
  if ((await closingOf(tx, from)).rows.length) throw new ClientError(409, 'commissionClosed');
  const { rows: rules } = await tx.query(
    'select 1 from commission_rules where rate_bps is not null and starts_on<=$1::date limit 1',
    [through],
  );
  if (!rules.length) throw new ClientError(404, 'missing');
  const { rows: closing } = await tx.query<{ id: string }>(
    'insert into commission_closings (workspace_id,month,closed_by) values ($1,$2,$3) returning id',
    [workspace, from, actor],
  );
  const { rows: kept } = await tx.query(
    `with ${earned} insert into commission_lines (workspace_id,closing_id,ref,user_id,currency,net,rate_bps,amount)
     select $1,$5,ref,user_id,currency,net,rate_bps,amount from earned returning id`,
    [workspace, zone, from, through, closing[0].id],
  );
  await audit(tx, workspace, actor, 'commission.closed', closing[0].id, {
    after: { month: from.slice(0, 7), sales: kept.length },
  });
  return { id: closing[0].id };
}
