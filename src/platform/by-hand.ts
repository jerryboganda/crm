import { z } from 'zod';
import { audit } from '../access.ts';
import { handPrice, lockCapacity, seatsTaken, syncBilling } from '../billing.ts';
import { stripeSettings } from '../config.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { onlyOperators } from '../operators.ts';
import { asking, stripeClient } from './stripe.ts';

const allowance = (least: number) => z.number().int().min(least).max(100_000_000).nullable();
const day = z.iso.date();
const amount = z.number().int().min(0).max(2_000_000_000);
export const payment = z
  .object({
    on: day,
    method: z.enum(['bank', 'cash', 'card', 'online', 'other']),
    reference: z.string().trim().max(120).default(''),
  })
  .strict();
/** What was agreed for one period. The amount is for all of it, in the smallest unit of the plan's currency. */
export const agreement = z
  .object({
    plan: uuid,
    seats: z.number().int().min(1).max(1000),
    start: day,
    months: z.number().int().min(1).max(36),
    amount,
    paid: payment.nullable(),
  })
  .strict();
export type Agreement = z.infer<typeof agreement>;

export const handActions = [
  z
    .object({
      action: z.literal('save-hand-plan'),
      /** Empty for a new plan. */
      plan: uuid.nullable(),
      name: z.string().trim().min(1).max(200),
      currency: z.string().regex(/^[A-Z]{3}$/),
      /** The usual price of one seat, which the amount of an agreement may differ from. */
      seat: amount,
      every: z.enum(['month', 'year']),
      channels: allowance(1),
      messages: allowance(1),
      aiCalls: allowance(0),
      storageMb: allowance(1),
    })
    .strict(),
  agreement
    .extend({
      action: z.literal('agree-plan'),
      workspace: uuid,
      /** Chosen by the browser, so asking twice makes one period and counts one payment. */
      request: uuid,
    })
    .strict(),
  z
    .object({
      action: z.literal('renew-plan'),
      workspace: uuid,
      seats: agreement.shape.seats,
      months: agreement.shape.months,
      amount,
      paid: payment.nullable(),
      /** The end that the operator saw, so a second click does not renew twice. */
      from: z.iso.datetime({ offset: true }),
    })
    .strict(),
  payment.extend({ action: z.literal('record-payment'), workspace: uuid, term: uuid }).strict(),
  /** All that was given back of this payment so far. Zero takes a refund back that was entered by mistake. */
  z.object({ action: z.literal('record-refund'), workspace: uuid, term: uuid, amount }).strict(),
  z.object({ action: z.literal('end-plan'), workspace: uuid, when: z.enum(['now', 'period']) }).strict(),
] as const;
type HandAction = z.infer<(typeof handActions)[number]>;

type Own = {
  source: string;
  status: string;
  customer_id: string;
  price_id: string | null;
  seats: number;
  period_end: Date;
};
const ownOf = async (tx: Transaction, lock = '') =>
  (
    await tx.query<Own>(
      `select source,status,customer_id,price_id,seats,period_end from subscriptions ${lock}`,
    )
  ).rows[0];

/** A payment that came outside the card service, among the invoices, so the service's income has one source. */
export async function recordPayment(
  tx: Transaction,
  workspace: string,
  term: string,
  { on, method, reference }: z.infer<typeof payment>,
) {
  const { rows } = await tx.query<{ ahead: boolean }>(
    "select $1::date>(now()+interval '1 day')::date ahead",
    [on],
  );
  if (rows[0].ahead) throw new ClientError(409, 'paidLater');
  const { rows: done } = await tx.query(
    `with paid as (update subscription_terms set paid_on=$3::date,method=$4,reference=$5 where id=$2::uuid
         returning amount,currency)
     insert into platform_invoices (workspace_id,id,number,status,currency,total,paid,created_at,source)
     select $1,'manual:'||$2,$5,'paid',currency,amount,amount,$3::date::timestamp at time zone 'UTC','manual' from paid
     on conflict (workspace_id,id) do update set number=excluded.number,created_at=excluded.created_at returning id`,
    [workspace, term, on, method, reference || null],
  );
  if (!done.length) throw new ClientError(404, 'missing');
}

export async function recordRefund(
  tx: Transaction,
  workspace: string,
  operator: string,
  term: string,
  back: number,
) {
  const { rows } = await tx.query<{ amount: number; refunded: number; paid: boolean }>(
    'select amount,refunded,paid_on is not null paid from subscription_terms where id=$1 for update',
    [term],
  );
  if (!rows[0]) throw new ClientError(404, 'missing');
  if (!rows[0].paid) throw new ClientError(409, 'refundUnpaid');
  if (back > rows[0].amount) throw new ClientError(409, 'refundTooLarge');
  if (back === rows[0].refunded) return;
  await tx.query('update subscription_terms set refunded=$2 where id=$1', [term, back]);
  await tx.query('update platform_invoices set refunded=$2 where id=$1', [`manual:${term}`, back]);
  await audit(tx, workspace, operator, 'billing.refund_recorded', term, {
    before: { refunded: rows[0].refunded },
    after: { refunded: back },
  });
}

/** No plan holds more people than the operator allows, or fewer than already work there. */
async function assertSeatsFit(tx: Transaction, workspace: string, seats: number) {
  if ((await seatsTaken(tx, workspace)) > seats) throw new ClientError(409, 'seatLimit');
  const { rows } = await tx.query<{ seats: number | null }>('select seats from workspace_limits');
  if (rows[0]?.seats && rows[0].seats < seats) throw new ClientError(409, 'seatCap');
}

/** Starts an agreed plan, in place of an earlier one if there was one. Requires the operator's scope. */
export async function agree(
  tx: Transaction,
  workspace: string,
  operator: string,
  wanted: Agreement,
  id: string = crypto.randomUUID(),
) {
  await lockCapacity(tx, workspace);
  if ((await tx.query('select 1 from subscription_terms where id=$1', [id])).rows.length) return { id };
  const { rows: plans } = await tx.query<{ price_id: string; name: string; currency: string }>(
    'select price_id,name,currency from platform_plans where id=$1 and starts_with(price_id,$2)',
    [wanted.plan, handPrice],
  );
  if (!plans[0]) throw new ClientError(409, 'planGone');
  const own = await ownOf(tx, 'for update');
  if (own?.source === 'stripe' && ['trialing', 'active', 'past_due'].includes(own.status))
    throw new ClientError(409, 'cardPlanRuns');
  await assertSeatsFit(tx, workspace, wanted.seats);
  const { rows: dates } = await tx.query<{ starts: Date; ends: Date; later: boolean; gone: boolean }>(
    // Today for the operator can still be tomorrow for the business, and such a plan starts at once.
    `select least(starts,now()) starts,ends,$2::date>(now() at time zone 'Pacific/Kiritimati')::date later,
       ends<=now() gone from (select $2::date::timestamp at time zone time_zone starts,
       ($2::date+make_interval(months=>$3))::timestamp at time zone time_zone ends from workspaces where id=$1) d`,
    [workspace, wanted.start, wanted.months],
  );
  if (!dates[0]) throw new ClientError(404, 'missing');
  if (dates[0].later) throw new ClientError(409, 'startLater');
  if (dates[0].gone) throw new ClientError(409, 'periodOver');
  const [starts, ends] = [dates[0].starts.toISOString(), dates[0].ends.toISOString()];
  await tx.query('update subscription_terms set ended_at=now() where ended_at is null and ends_at>now()');
  await tx.query(
    `insert into subscriptions as s (workspace_id,customer_id,live,source,status,price_id,seats,period_start,period_end)
     values ($1::uuid,$7||$1::text,true,'manual','active',$2,$3,$4::timestamptz,$5::timestamptz)
     on conflict (workspace_id) do update set source='manual',status='active',price_id=excluded.price_id,seats=excluded.seats,
       period_start=excluded.period_start,period_end=excluded.period_end,cancel_at=null,late_since=null,ended_at=null,
       subscription_id=null,extras='{}',extra_cap=null,reminded=0,
       -- Which mode a card customer belongs to stays known, for when it comes back.
       live=case when starts_with(s.customer_id,$6) then true else s.live end`,
    [workspace, plans[0].price_id, wanted.seats, starts, ends, handPrice, handPrice],
  );
  await tx.query(
    `insert into subscription_terms (workspace_id,plan_id,plan_name,seats,months,amount,currency,starts_at,ends_at,recorded_by,id)
     values ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz,$9::timestamptz,$10,$11)`,
    [
      workspace,
      wanted.plan,
      plans[0].name,
      wanted.seats,
      wanted.months,
      wanted.amount,
      plans[0].currency,
      starts,
      ends,
      operator,
      id,
    ],
  );
  if (wanted.paid) await recordPayment(tx, workspace, id, wanted.paid);
  await audit(tx, workspace, operator, 'billing.agreed', id, {
    after: {
      plan: plans[0].name,
      seats: wanted.seats,
      amount: wanted.amount,
      currency: plans[0].currency,
      until: ends,
      paid: !!wanted.paid,
    },
  });
  return { id };
}

export async function renew(
  tx: Transaction,
  operator: string,
  { workspace, seats, months, amount: total, paid, from }: Extract<HandAction, { action: 'renew-plan' }>,
) {
  await lockCapacity(tx, workspace);
  const own = await ownOf(tx, 'for update');
  if (own?.source !== 'manual' || own.status !== 'active') throw new ClientError(409, 'noHandPlan');
  if (own.period_end.getTime() !== Date.parse(from)) throw new ClientError(409, 'changed');
  if (seats !== own.seats) await assertSeatsFit(tx, workspace, seats);
  const { rows: plans } = await tx.query<{ id: string; name: string; currency: string }>(
    'select id,name,currency from platform_plans where price_id=$1',
    [own.price_id],
  );
  // The dates join up, so days of grace that were used count as part of the new period.
  const { rows } = await tx.query<{ id: string; ends_at: Date }>(
    `insert into subscription_terms (workspace_id,plan_id,plan_name,seats,months,amount,currency,starts_at,ends_at,recorded_by)
     select $1,$2,$3,$4,$5,$6,$7,$8::timestamptz,
       (($8::timestamptz at time zone time_zone)+make_interval(months=>$5)) at time zone time_zone,$9 from workspaces where id=$1
     returning id,ends_at`,
    [
      workspace,
      plans[0].id,
      plans[0].name,
      seats,
      months,
      total,
      plans[0].currency,
      own.period_end.toISOString(),
      operator,
    ],
  );
  if (rows[0].ends_at.getTime() <= Date.now()) throw new ClientError(409, 'periodOver');
  await tx.query(
    'update subscriptions set period_end=$2::timestamptz,seats=$3,cancel_at=null,reminded=0 where workspace_id=$1',
    [workspace, rows[0].ends_at.toISOString(), seats],
  );
  if (paid) await recordPayment(tx, workspace, rows[0].id, paid);
  await audit(tx, workspace, operator, 'billing.renewed', rows[0].id, {
    before: { until: own.period_end.toISOString(), seats: own.seats },
    after: {
      until: rows[0].ends_at.toISOString(),
      seats,
      amount: total,
      currency: plans[0].currency,
      paid: !!paid,
    },
  });
  return { id: rows[0].id };
}

export async function end(tx: Transaction, workspace: string, operator: string, now: boolean) {
  const own = await ownOf(tx, 'for update');
  if (own?.source !== 'manual' || own.status !== 'active') throw new ClientError(409, 'noHandPlan');
  if (now) {
    await tx.query('update subscription_terms set ended_at=now() where ended_at is null and ends_at>now()');
    await tx.query(
      "update subscriptions set status='canceled',cancel_at=null,ended_at=now() where workspace_id=$1",
      [workspace],
    );
  } else await tx.query('update subscriptions set cancel_at=period_end where workspace_id=$1', [workspace]);
  await audit(tx, workspace, operator, now ? 'billing.hand_ended' : 'billing.hand_cancelled', workspace, {
    before: { until: own.period_end.toISOString() },
  });
  return { ended: true };
}

/** Looks once more whether a card payment came in, and closes payment pages that could still start a second plan. */
export async function settleCards(workspace: string) {
  const own = await scoped('', workspace, (tx) => ownOf(tx));
  if (!own || own.source !== 'stripe' || !stripeSettings()) return;
  await syncBilling(workspace);
  await asking(async () => {
    const { sessions } = stripeClient().checkout;
    const open = await sessions.list({ customer: own.customer_id, status: 'open', limit: 20 });
    for (const { id } of open.data) await sessions.expire(id).catch(() => {});
  });
}

export async function actByHand(operator: string, action: HandAction): Promise<{ id?: string }> {
  if (action.action === 'save-hand-plan') {
    const { rows } = await scoped(operator, '', async (tx) => {
      const { rows: old } = await tx.query<{ price_id: string; currency: string }>(
        'select price_id,currency from platform_plans where id=$1 and starts_with(price_id,$2)',
        [action.plan, handPrice],
      );
      if (action.plan && !old[0]) throw new ClientError(404, 'missing');
      return tx.query<{ id: string }>('select save_plan($1::jsonb) id', [
        JSON.stringify({
          price_id: old[0]?.price_id ?? `${handPrice}${crypto.randomUUID()}`,
          name: action.name,
          // Agreements in the old currency point at this plan, so it keeps the one it has.
          currency: old[0]?.currency ?? action.currency,
          seat_minor: action.seat,
          every: action.every,
          live: true,
          channels: action.channels,
          messages: action.messages,
          ai_calls: action.aiCalls,
          storage_mb: action.storageMb,
          extras: {},
          offered: false,
        }),
      ]);
    });
    if (!rows[0]?.id) throw new ClientError(404, 'missing');
    return { id: rows[0].id };
  }
  const { workspace } = action;
  if (action.action === 'agree-plan') {
    // Asked before anything outside is touched, because the card service answers whoever holds its key.
    await scoped(operator, workspace, onlyOperators);
    await settleCards(workspace);
  }
  return scoped(operator, workspace, async (tx) => {
    await onlyOperators(tx);
    switch (action.action) {
      case 'agree-plan':
        return agree(tx, workspace, operator, action, action.request);
      case 'renew-plan':
        return renew(tx, operator, action);
      case 'record-payment':
        await recordPayment(tx, workspace, action.term, action);
        await audit(tx, workspace, operator, 'billing.payment_recorded', action.term, {
          after: { on: action.on, method: action.method },
        });
        return { id: action.term };
      case 'record-refund':
        await recordRefund(tx, workspace, operator, action.term, action.amount);
        return { id: action.term };
      case 'end-plan':
        await end(tx, workspace, operator, action.when === 'now');
        return {};
    }
  });
}
