import { graceDays, handPrice, seatsTaken } from '../../billing.ts';
import type { Transaction } from '../../db.ts';
import { accountOf, countUse, openChannels, openNumbers, storedBytes, type Plan } from '../usage.ts';
import { asOperator, iso, maskEmail, missing } from './common.ts';
import { orderState, ordersOf } from './ledger.ts';

export type Setup = 'notInvited' | 'invited' | 'accepted' | 'live';

export type Term = {
  id: string;
  plan_name: string;
  seats: number;
  months: number;
  amount: number;
  currency: string;
  starts_at: Date;
  ends_at: Date;
  ended_at: Date | null;
  paid_on: string | null;
  refunded: number;
};

export type Snapshot = Awaited<ReturnType<typeof snapshot>>;

/** Everything known about one business that no conversation, contact or file is read for. Needs its scope. */
export async function snapshot(tx: Transaction, id: string) {
  const one = async <T>(sql: string, args: unknown[] = []) =>
    (await tx.query<T>(sql, args)).rows[0] as T | undefined;
  const workspace = await one<{
    name: string;
    locale: 'en' | 'ar';
    currency: string;
    time_zone: string;
    created_at: Date;
  }>('select name,locale,currency,time_zone,created_at from workspaces where id=$1', [id]);
  if (!workspace) throw missing();
  const account = await accountOf(tx, id);
  return {
    id,
    ...workspace,
    account,
    subscription: await one<{
      source: 'stripe' | 'manual';
      status: string;
      price_id: string | null;
      seats: number | null;
      period_start: Date | null;
      period_end: Date | null;
      cancel_at: Date | null;
      late_since: Date | null;
    }>('select source,status,price_id,seats,period_start,period_end,cancel_at,late_since from subscriptions'),
    trial: await one<{ trial_ends_at: Date }>('select trial_ends_at from workspace_billing'),
    closing: await one<{ erase_at: Date }>('select erase_at from workspace_closures'),
    suspension: await one<{ reason: string; suspended_at: Date; suspended_by: string }>(
      'select reason,suspended_at,suspended_by from workspace_suspensions where restored_at is null',
    ),
    own: await one<{ seats: number | null; channels: number | null; numbers: number | null }>(
      'select seats,channels,numbers from workspace_limits',
    ),
    seatsUsed: await seatsTaken(tx, id),
    channelsUsed: await openChannels(tx, id),
    numbersUsed: await openNumbers(tx, id),
    invitation: await one<{ id: string; email: string; expires_at: Date; sent_at: Date | null }>(
      `select id,email,expires_at,sent_at from invitations where operator_id is not null and used_at is null
         and revoked_at is null order by expires_at desc limit 1`,
    ),
    owned: !!(await one("select 1 from memberships where role='owner' and revoked_at is null limit 1")),
    delivered: !!(await one(
      "select 1 from platform_acceptances where business=$1 and kind='delivery' and accepted_at is not null limit 1",
      [id],
    )),
    terms: (
      await tx.query<Term>(
        `select id,plan_name,seats,months,amount,currency::text currency,starts_at,ends_at,ended_at,paid_on::text paid_on,refunded
           from subscription_terms order by starts_at desc,recorded_at desc limit 12`,
      )
    ).rows,
  };
}

/** Invited, accepted and live are three different things, and are never folded into one. */
export function setupOf(state: Pick<Snapshot, 'owned' | 'delivered' | 'invitation'>): Setup {
  if (state.owned) return state.delivered ? 'live' : 'accepted';
  return state.invitation ? 'invited' : 'notInvited';
}

export const currentTerm = (state: Snapshot) =>
  state.terms
    .filter((term) => !term.ended_at)
    .sort((a, b) => a.starts_at.getTime() - b.starts_at.getTime())
    .findLast((term) => term.starts_at.getTime() <= Date.now()) ?? state.terms.find((term) => !term.ended_at);

export const statusOf = (state: Snapshot) =>
  state.closing ? 'closing' : state.suspension ? 'suspended' : state.account.standing;

/** Approved, unpaid, on trial and awaiting setup are four answers, because one never follows from another. */
export function accessOf(state: Snapshot, orders: { state: string }[]) {
  const term = currentTerm(state);
  return {
    approved: orders.some(({ state }) => !['cancelled', 'expired', 'fulfilled'].includes(state)),
    unpaid:
      orders.some(({ state }) => state === 'awaitingPayment' || state === 'awaitingAcceptance') ||
      (!!term && !term.paid_on && term.amount > 0),
    trial: state.account.standing === 'trial',
    awaitingSetup: !state.owned || !state.delivered,
  };
}

const card = (state: Snapshot) => ({
  id: state.id,
  name: state.name,
  status: statusOf(state),
  setup: setupOf(state),
  limits: {
    seats: state.account.seat_limit,
    channels: state.account.channel_limit,
    whatsappNumbers: state.account.number_limit,
  },
  usage: {
    seats: state.seatsUsed,
    channels: state.channelsUsed,
    whatsappNumbers: state.numbersUsed,
  },
  renewsOn: state.subscription?.cancel_at ? null : iso(state.subscription?.period_end),
});

export async function getBusiness(operator: string, id: string) {
  return asOperator(
    operator,
    async (tx) => {
      const state = await snapshot(tx, id);
      const orders = (await ordersOf(tx, id)).map((order) => ({ ref: order.ref, state: orderState(order) }));
      return {
        ...card(state),
        language: state.locale,
        currency: state.currency,
        timeZone: state.time_zone,
        createdAt: iso(state.created_at),
        access: accessOf(state, orders),
        admin: maskEmail(state.invitation?.email),
        asOf: new Date().toISOString(),
      };
    },
    id,
  );
}

/** Several matches are all shown and none is chosen: whoever asks has to say which business it means. */
export async function searchBusinesses(operator: string, find: string, only: string[] | null) {
  const asOf = new Date().toISOString();
  if (only) {
    const found = [];
    for (const id of only) {
      const one = await asOperator(operator, async (tx) => card(await snapshot(tx, id)), id).catch(
        (error) => {
          if ((error as { status?: number }).status === 404) return null;
          throw error;
        },
      );
      if (one && one.name.toLowerCase().includes(find.toLowerCase())) found.push(one);
    }
    return { businesses: found, selectionRequired: found.length > 1, more: false, asOf };
  }
  return asOperator(operator, async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      name: string;
      standing: string;
      closing: boolean;
      suspended_at: Date | null;
      seats_used: number;
      seats: number | null;
      channels_used: number;
      channels: number | null;
      numbers_used: number;
      numbers: number | null;
      admin_email: string | null;
      period_end: Date | null;
      cancel_at: Date | null;
      delivered: boolean;
    }>(
      `select b.id,b.name,b.standing,b.closing,b.suspended_at,b.seats_used,b.seats,b.channels_used,b.channels,
         b.numbers_used,b.numbers,b.admin_email,s.period_end,s.cancel_at,
         exists (select 1 from platform_acceptances a where a.business=b.id and a.kind='delivery'
           and a.accepted_at is not null) delivered
       from operator_businesses($1) b left join operator_subscriptions() s on s.workspace_id=b.id order by lower(b.name),b.id`,
      [find],
    );
    const businesses = rows.map((row) => ({
      id: row.id,
      name: row.name,
      status: row.closing ? 'closing' : row.suspended_at ? 'suspended' : row.standing,
      setup: (row.seats_used
        ? row.delivered
          ? 'live'
          : 'accepted'
        : row.admin_email
          ? 'invited'
          : 'notInvited') as Setup,
      limits: { seats: row.seats, channels: row.channels, whatsappNumbers: row.numbers },
      usage: { seats: row.seats_used, channels: row.channels_used, whatsappNumbers: row.numbers_used },
      renewsOn: row.cancel_at ? null : iso(row.period_end),
    }));
    return { businesses, selectionRequired: businesses.length > 1, more: businesses.length === 500, asOf };
  });
}

export async function getUsage(operator: string, id: string) {
  return asOperator(
    operator,
    async (tx) => {
      const state = await snapshot(tx, id);
      const { account } = state;
      const [from, to] = [account.starts_at.getTime(), account.ends_at.getTime()];
      const elapsed = Math.min(Date.now(), to) - from;
      // A day is the least that says anything about a month.
      const forecast = (used: number) =>
        elapsed < 86_400_000 ? null : Math.round((used * (to - from)) / elapsed);
      return {
        businessId: id,
        period: { from: iso(account.starts_at), to: iso(account.ends_at) },
        measures: (await countUse(tx, id, account)).map(({ measure, used, allowance, payable }) => ({
          measure,
          used,
          allowance,
          chargedBeyondAllowance: payable,
          forecast: forecast(used),
        })),
        storage: {
          usedBytes: Math.round(await storedBytes(tx, id)),
          allowedMb: account.plan?.storage_mb ?? null,
        },
        seats: { used: state.seatsUsed, allowed: account.seat_limit },
        channels: { used: state.channelsUsed, allowed: account.channel_limit },
        whatsappNumbers: { used: state.numbersUsed, allowed: account.number_limit },
        payment: paymentOf(state),
        asOf: new Date().toISOString(),
      };
    },
    id,
  );
}

/** What is known about money, apart from what the business may use. */
export function paymentOf(state: Snapshot) {
  const { subscription } = state;
  if (!subscription || subscription.status === 'none')
    return state.account.standing === 'trial' ? 'trial' : 'none';
  if (subscription.source === 'stripe')
    return subscription.late_since
      ? 'late'
      : subscription.status === 'trialing'
        ? 'trial'
        : subscription.status;
  const term = currentTerm(state);
  if (!term) return 'none';
  if (term.refunded && term.refunded >= term.amount) return 'refunded';
  return term.paid_on || term.amount === 0 ? 'paid' : 'unpaid';
}

/** A business has at most one subscription, so it goes by the business's id. */
export async function getSubscription(operator: string, id: string) {
  return asOperator(
    operator,
    async (tx) => {
      const state = await snapshot(tx, id);
      const { subscription, account } = state;
      const orders = await ordersOf(tx, id);
      const late = subscription?.late_since;
      return {
        id,
        businessId: id,
        source: subscription ? (subscription.source === 'manual' ? 'agreement' : 'card') : null,
        status: statusOf(state),
        plan: account.plan && {
          id: account.plan.id,
          name: account.plan.name,
          currency: account.plan.currency,
        },
        seats: subscription?.seats ?? null,
        term: subscription?.period_start
          ? { from: iso(subscription.period_start), to: iso(subscription.period_end) }
          : null,
        trialEndsAt: account.standing === 'trial' ? iso(state.trial?.trial_ends_at) : null,
        graceUntil: late ? new Date(late.getTime() + graceDays * 86_400_000).toISOString() : null,
        renewsOn: subscription?.cancel_at ? null : iso(subscription?.period_end),
        cancelsOn: iso(subscription?.cancel_at),
        payment: paymentOf(state),
        access: accessOf(
          state,
          orders.map((order) => ({ state: orderState(order) })),
        ),
        terms: state.terms.map((term) => ({
          plan: term.plan_name,
          seats: term.seats,
          amountMinor: term.amount,
          refundedMinor: term.refunded,
          currency: term.currency,
          from: iso(term.starts_at),
          to: iso(term.ends_at),
          endedAt: iso(term.ended_at),
          paidOn: term.paid_on,
        })),
        orders: orders.map((order) => ({
          ref: order.ref,
          state: orderState(order),
          dueMinor: order.amount + order.tax,
          settledMinor: order.settled,
          refundedMinor: order.refunded,
          currency: order.currency,
          balanceDueOn: order.due_on,
        })),
        asOf: new Date().toISOString(),
      };
    },
    id,
  );
}

export type PlanRow = Plan & { offered: boolean; revision: number };
/** The plans that may be sold: the ones agreed by hand and the card plans on offer. */
export const approvedPlans = async (tx: Transaction) =>
  (
    await tx.query<PlanRow>(
      `select id,price_id,name,currency::text currency,seat_minor,every,live,channels,messages,ai_calls,storage_mb,extras,
         offered,revision from platform_plans where offered or starts_with(price_id,$1) order by currency,seat_minor,name,id`,
      [handPrice],
    )
  ).rows;

export const planView = (plan: PlanRow) => ({
  id: plan.id,
  revision: plan.revision,
  name: plan.name,
  currency: plan.currency,
  seatPriceMinor: plan.seat_minor,
  period: plan.every,
  channels: plan.channels,
  messagesPerMonth: plan.messages,
  aiCallsPerMonth: plan.ai_calls,
  storageMb: plan.storage_mb,
  paidBy: plan.price_id.startsWith(handPrice) ? ('agreement' as const) : ('card' as const),
  extras: Object.entries(plan.extras).map(([measure, extra]) => ({
    measure,
    unitMinor: Number(extra!.unit),
  })),
});

export const listPlans = (operator: string) =>
  asOperator(operator, async (tx) => ({
    plans: (await approvedPlans(tx)).map(planView),
    asOf: new Date().toISOString(),
  }));
