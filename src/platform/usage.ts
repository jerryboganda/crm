import type { Transaction } from '../db.ts';
import { ClientError } from '../http.ts';

export type Standing = 'open' | 'active' | 'grace' | 'trial' | 'restricted';
export const measures = ['messages', 'ai'] as const;
export type Measure = (typeof measures)[number];
export type Extra = { price: string; event: string; customer: string; value: string; unit: string };
export type Plan = {
  id: string;
  price_id: string;
  name: string;
  currency: string;
  seat_minor: number;
  every: 'month' | 'year';
  live: boolean;
  channels: number | null;
  messages: number | null;
  ai_calls: number | null;
  storage_mb: number | null;
  extras: Partial<Record<Measure, Extra>>;
};
type Account = {
  standing: Standing;
  seat_limit: number | null;
  channel_limit: number | null;
  number_limit: number | null;
  extras: Measure[];
  extra_cap: number | null;
  starts_at: Date;
  ends_at: Date;
  plan: Plan | null;
};
export type Counted = {
  measure: Measure;
  used: number;
  allowance: number | null;
  /** Units beyond the allowance that the owner agreed to pay for, whether charged yet or not. */
  payable: number;
  charged: number;
  /** Nothing optional may run any more. */
  spent: boolean;
};

export const planFields =
  'p.id,p.price_id,p.name,p.currency,p.seat_minor,p.every,p.live,p.channels,p.messages,p.ai_calls,p.storage_mb,p.extras';

/**
 * Who pays, what they get and which stretch of time their allowances cover. Allowances last a month from the day the
 * subscription started, a trial has one allowance for all of it, and a business nobody bills gets calendar months.
 */
export async function accountOf(tx: Transaction, workspace: string): Promise<Account> {
  const { rows } = await tx.query<Account>(
    `with own as (select workspace_standing($1) standing,b.trial_started_at,b.trial_ends_at,
         s.price_id,s.period_start,s.period_end,coalesce(s.extras,'{}') extras,s.extra_cap
       from (select $1::uuid id) w left join workspace_billing b on b.workspace_id=w.id
         left join subscriptions s on s.workspace_id=w.id),
     paid as (select *,standing in ('active','grace') is true and period_start is not null pays from own),
     base as (select *,case when pays then period_start when standing='trial' then trial_started_at
         else date_trunc('month',now() at time zone 'UTC') at time zone 'UTC' end start from paid),
     -- A monthly subscription knows its own dates. The steps serve a yearly one, and one not read again in time.
     step as (select *,pays and now()<period_end and period_end-period_start<interval '40 days' dated,
         case when standing='trial' then 0 else (select coalesce(max(m),0) from generate_series(0,1200) m
         where start+make_interval(months=>m)<=now()) end months from base)
     select standing,a.seats seat_limit,a.channels channel_limit,a.numbers number_limit,
       case when pays then extras else '{}'::text[] end extras,extra_cap,
       case when dated then period_start else start+make_interval(months=>months) end starts_at,
       case when dated then period_end when standing='trial' then trial_ends_at else start+make_interval(months=>months+1) end ends_at,
       (select to_json(x) from (select ${planFields} from platform_plans p
         where case when pays then p.price_id=step.price_id else p.offered and step.standing in ('trial','restricted') end
         order by p.every='month' desc,p.seat_minor,p.id limit 1) x) plan
     from step cross join workspace_allowance($1) a`,
    [workspace],
  );
  return rows[0];
}

const counts: Record<Measure, string> = {
  messages: `select count(*)::int from messages where workspace_id=$1 and direction='outgoing' and not imported
    and sent_from is null and state is distinct from 'failed' and created_at>=$2::timestamptz and created_at<$3::timestamptz`,
  ai: `select count(*)::int from ai_usage where workspace_id=$1 and operation<>'test' and started_at>=$2::timestamptz
    and started_at<$3::timestamptz and (state='done' or (state='open' and started_at>now()-interval '10 minutes'))`,
};

/** How many more units the money the owner agreed to spend still buys. */
const affordable = (left: number, unit: string) => (+unit > 0 ? Math.floor(left / +unit + 1e-9) : 0);

/** Counts from the records themselves, so a message or a call can never be counted twice. */
export async function countUse(
  tx: Transaction,
  workspace: string,
  account: Account,
  alreadyCounted = 0,
): Promise<Counted[]> {
  const from = account.starts_at.toISOString();
  const { rows: live } = await tx.query<Record<Measure, number>>(
    `select ${measures.map((measure) => `(${counts[measure]}) ${measure}`).join(',')}`,
    [workspace, from, account.ends_at.toISOString()],
  );
  const { rows: kept } = await tx.query<{
    measure: Measure;
    used: number;
    waived: number;
    charged: number;
    sending: number;
  }>('select measure,used,waived,charged,sending from usage_periods where starts_at=$1::timestamptz', [from]);
  const allowances = {
    messages: account.plan?.messages ?? null,
    ai: account.plan?.ai_calls ?? null,
  };
  let money = account.extra_cap ?? 0;
  return measures.map((measure) => {
    const row = kept.find((one) => one.measure === measure);
    const used = Math.max(live[0][measure], row?.used ?? 0);
    const allowance = allowances[measure];
    const charged = (row?.charged ?? 0) + (row?.sending ?? 0);
    const extra = account.extras.includes(measure) ? account.plan?.extras[measure] : undefined;
    const beyond = allowance === null ? 0 : Math.max(0, used - allowance - (row?.waived ?? 0));
    const most = extra ? affordable(money, extra.unit) : 0;
    const payable = Math.max(charged, Math.min(beyond, most));
    if (extra) money -= payable * +extra.unit;
    return {
      measure,
      used,
      allowance,
      payable,
      charged,
      spent:
        allowance !== null &&
        used - alreadyCounted >= allowance &&
        (!extra || payable - alreadyCounted >= most),
    };
  });
}

const refusals: Record<Measure, string> = { messages: 'planMessages', ai: 'planAi' };

/** Why the plan stops this, or nothing. Reading, replying by hand and exporting never come through here. */
export async function planStops(tx: Transaction, workspace: string, wants: Measure, alreadyCounted = 0) {
  const account = await accountOf(tx, workspace);
  if (account.standing === 'restricted') return 'planEnded';
  if (!account.plan) return null;
  const use = await countUse(tx, workspace, account, alreadyCounted);
  return use.find(({ measure }) => measure === wants)!.spent ? refusals[wants] : null;
}

export const storedBytes = async (tx: Transaction, workspace: string) =>
  (
    await tx.query<{ bytes: number }>(
      `select ((select coalesce(sum(byte_count),0) from attachments where workspace_id=$1 and ready_at is not null)
         +(select coalesce(sum(byte_count),0) from (select distinct file_id,byte_count from media_assets where workspace_id=$1) pictures)
         +(select coalesce(sum(byte_count),0) from exports where workspace_id=$1 and state='ready'))::float8 bytes`,
      [workspace],
    )
  ).rows[0].bytes;

export const openChannels = async (tx: Transaction, workspace: string) =>
  (
    await tx.query<{ count: number }>(
      "select count(*)::int count from channels where workspace_id=$1 and archived_at is null and kind<>'test'",
      [workspace],
    )
  ).rows[0].count;

/** WhatsApp numbers are channels as well, and the operator can allow fewer of them. */
export const openNumbers = async (tx: Transaction, workspace: string) =>
  (
    await tx.query<{ count: number }>(
      "select count(*)::int count from channels where workspace_id=$1 and archived_at is null and kind='whatsapp'",
      [workspace],
    )
  ).rows[0].count;

export async function assertRoom(tx: Transaction, workspace: string, wants: 'channel' | 'number' | 'file') {
  const { standing, plan, channel_limit, number_limit } = await accountOf(tx, workspace);
  if (standing === 'restricted') throw new ClientError(409, 'planEnded');
  if (wants !== 'file' && channel_limit !== null && (await openChannels(tx, workspace)) >= channel_limit)
    throw new ClientError(409, 'planChannels');
  if (wants === 'number' && number_limit !== null && (await openNumbers(tx, workspace)) >= number_limit)
    throw new ClientError(409, 'planNumbers');
  if (
    wants === 'file' &&
    plan?.storage_mb &&
    (await storedBytes(tx, workspace)) >= plan.storage_mb * 1_048_576
  )
    throw new ClientError(409, 'planStorageFull');
}

/** Whether what was just added is one too many. Asked under the lock of `lockCapacity`, when the outside call is over. */
export async function overRoom(tx: Transaction, workspace: string, wants: 'channel' | 'number') {
  const { channel_limit, number_limit } = await accountOf(tx, workspace);
  if (channel_limit !== null && (await openChannels(tx, workspace)) > channel_limit) return 'planChannels';
  if (wants === 'number' && number_limit !== null && (await openNumbers(tx, workspace)) > number_limit)
    return 'planNumbers';
  return null;
}

/** Writes down where each allowance stands. Whatever nobody agreed to pay for is waived, so a later yes never reaches back. */
export async function recordUse(tx: Transaction, workspace: string, account: Account) {
  for (const { measure, used, allowance, payable } of await countUse(tx, workspace, account))
    await tx.query(
      `insert into usage_periods (workspace_id,measure,starts_at,ends_at,used,allowance,waived)
       values ($1,$2,$3::timestamptz,$4::timestamptz,$5::int,$6::int,greatest(0,$5::int-coalesce($6::int,$5::int)-$7::int))
       on conflict (workspace_id,measure,starts_at) do update set used=excluded.used,allowance=excluded.allowance,
         ends_at=excluded.ends_at,waived=greatest(usage_periods.waived,excluded.waived)`,
      [
        workspace,
        measure,
        account.starts_at.toISOString(),
        account.ends_at.toISOString(),
        used,
        allowance,
        payable,
      ],
    );
}
