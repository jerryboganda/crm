import type Stripe from 'stripe';
import { z } from 'zod';
import { audit, membership } from './access.ts';
import { stripeSettings } from './config.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { enqueue, type Job } from './jobs.ts';
import { limit } from './limits.ts';
import { homeOf } from './places.ts';
import { asking, idOf, readEvent, stripeClient } from './platform/stripe.ts';
import { noteEvent, orderEvent, settleEvent } from './platform/management/card-events.ts';
import {
  accountOf,
  countUse,
  type Measure,
  measures,
  openChannels,
  openNumbers,
  type Plan,
  planFields,
  recordUse,
  type Standing,
  storedBytes,
} from './platform/usage.ts';

export const graceDays = 7;
const seats = z.number().int().min(1).max(100);
export const billingAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), seatLimit: seats.default(3) }).strict(),
  z.object({ action: z.literal('seat-limit'), seatLimit: seats }).strict(),
  z.object({ action: z.literal('checkout'), plan: uuid, seats }).strict(),
  z.object({ action: z.literal('preview'), plan: uuid, seats }).strict(),
  /** `at` and `due` come from the preview, so nobody is charged an amount they did not see. */
  z
    .object({
      action: z.literal('change'),
      plan: uuid,
      seats,
      at: z.number().int().positive(),
      due: z.number().int(),
    })
    .strict(),
  z.object({ action: z.literal('cancel') }).strict(),
  z.object({ action: z.literal('resume') }).strict(),
  z.object({ action: z.literal('portal') }).strict(),
  z.object({ action: z.literal('invoice'), id: z.string().regex(/^in_\w+$/) }).strict(),
  z
    .object({
      action: z.literal('extras'),
      measures: z.array(z.enum(measures)).max(measures.length),
      cap: z.number().int().positive().max(100_000_000).nullable(),
    })
    .strict()
    .refine(({ measures, cap }) => !measures.length || cap !== null),
  z.object({ action: z.literal('refresh') }).strict(),
]);
export type BillingAction = z.infer<typeof billingAction>;

type Subscription = {
  /** `manual` is a plan that the operator agreed with the business. The card service knows nothing of it. */
  source: 'stripe' | 'manual';
  customer_id: string;
  subscription_id: string | null;
  status: string;
  seats: number | null;
  price_id: string | null;
  period_end: Date | null;
  cancel_at: Date | null;
  late_since: Date | null;
  live: boolean;
  extras: Measure[];
  extra_cap: number | null;
  synced_at: Date | null;
};
export type Invoice = {
  id: string;
  number: string | null;
  status: string;
  currency: string;
  total: number;
  paid: number;
  refunded: number;
  created_at: string;
};

/** Plans agreed by hand have no price at the card service, so nobody can buy one there. */
export const handPrice = 'manual:';

/** A change of seats and a person joining must take the same lock, or both could use the last seat. */
export const lockCapacity = (tx: Transaction, workspace: string) =>
  tx.query('select pg_advisory_xact_lock(hashtextextended($1, 43712))', [workspace]);

export const seatsTaken = async (tx: Transaction, workspace: string, except = '') =>
  (
    await tx.query<{ count: number }>(
      'select count(*)::int count from memberships where workspace_id=$1 and revoked_at is null and user_id<>$2',
      [workspace, except],
    )
  ).rows[0].count;

/** `first` is the admin of a business that the operator prepared, who gets in even while its plan has ended. */
export async function assertInvitedSeat(tx: Transaction, workspace: string, actor: string, first = false) {
  await lockCapacity(tx, workspace);
  const { standing, seat_limit } = await accountOf(tx, workspace);
  if (standing === 'restricted' && !first) throw new ClientError(409, 'planEnded');
  if (seat_limit !== null && (await seatsTaken(tx, workspace, actor)) >= seat_limit)
    throw new ClientError(409, 'seatLimit');
}

/** Once the operator offers a plan, a new business starts on a trial. Before that, nobody is asked for anything. */
export const beginTrial = (tx: Transaction, workspace: string) =>
  tx.query(
    `insert into workspace_billing (workspace_id,seat_limit) select $1,3
     where exists (select 1 from platform_plans where offered) on conflict do nothing`,
    [workspace],
  );

const subscriptionOf = async (tx: Transaction) =>
  (
    await tx.query<Subscription>(
      `select source,customer_id,subscription_id,status,seats,price_id,period_end,cancel_at,late_since,live,extras,extra_cap,
         synced_at from subscriptions`,
    )
  ).rows[0];

/** A subscription at the card service that still runs. */
const running = (own?: Subscription) =>
  own?.source === 'stripe' && ['trialing', 'active', 'past_due'].includes(own.status);

/** While an agreed plan runs or is in its last days, only the operator changes it. */
async function refuseByHand(tx: Transaction, workspace: string, own?: Subscription) {
  if (own?.source === 'manual' && ['active', 'grace'].includes((await accountOf(tx, workspace)).standing))
    throw new ClientError(409, 'planByHand');
}

export type Term = {
  id: string;
  plan_name: string;
  seats: number;
  months: number;
  amount: number;
  currency: string;
  starts_at: string;
  ends_at: string;
  ended_at: string | null;
  paid_on: string | null;
  method: 'bank' | 'cash' | 'card' | 'online' | 'other' | null;
  reference: string | null;
  refunded: number;
};
export const termFields = `id,plan_name,seats,months,amount,currency::text currency,starts_at,ends_at,ended_at,
  paid_on::text paid_on,method,reference,refunded`;

/** From when the days of grace count. */
const lateFrom = (own: Subscription) =>
  own.source === 'manual' && !own.cancel_at && own.status === 'active' ? own.period_end : own.late_since;

async function viewOf(tx: Transaction, workspace: string) {
  const own = await subscriptionOf(tx);
  const account = await accountOf(tx, workspace);
  const { rows: plans } = await tx.query<Plan & { offered: boolean }>(
    `select ${planFields},p.offered from platform_plans p where p.offered or p.price_id=$1
     order by p.every='month' desc,p.seat_minor,p.id`,
    [own?.price_id ?? null],
  );
  const { rows: trials } = await tx.query<{ startedAt: string; endsAt: string; seatLimit: number }>(
    `select trial_started_at as "startedAt",trial_ends_at as "endsAt",seat_limit as "seatLimit" from workspace_billing`,
  );
  const { rows: invoices } = await tx.query<Invoice>(
    `select id,number,status,currency,total,paid,refunded,created_at from platform_invoices
     where source='stripe' order by created_at desc,id limit 24`,
  );
  const { rows: terms } = await tx.query<Term>(
    `select ${termFields} from subscription_terms order by starts_at desc,recorded_at desc limit 24`,
  );
  const { rows: caps } = await tx.query<{
    seats: number | null;
    channels: number | null;
    numbers: number | null;
  }>('select seats,channels,numbers from workspace_limits');
  const { rows: detail } = await tx.query<{ tokens: number; audio_seconds: number }>(
    `select coalesce(sum(input_tokens+output_tokens),0)::float8 tokens,coalesce(sum(audio_seconds),0)::float8 audio_seconds
     from ai_usage where started_at>=$1::timestamptz and started_at<$2::timestamptz and state<>'failed'`,
    [account.starts_at.toISOString(), account.ends_at.toISOString()],
  );
  const { starts_at, ends_at, plan } = account;
  const whole = ends_at.getTime() - starts_at.getTime();
  const passed = Date.now() - starts_at.getTime();
  // Two days of use say too little about a month to turn into a number an owner might act on.
  const known = passed >= Math.min(3 * 86_400_000, whole / 4);
  const settings = stripeSettings();
  const byHand = own?.source === 'manual';
  const shown = ({ price_id: _price, extras, ...rest }: Plan & { offered?: boolean }) => ({
    ...rest,
    extras: Object.fromEntries(
      Object.entries(extras).map(([measure, { unit }]) => [measure, unit]),
    ) as Partial<Record<Measure, string>>,
  });
  return {
    standing: account.standing,
    payments: settings ? (settings.live ? ('live' as const) : ('test' as const)) : ('off' as const),
    seatsUsed: await seatsTaken(tx, workspace),
    seatLimit: account.seat_limit,
    trial: trials[0]
      ? {
          ...trials[0],
          status: Date.parse(trials[0].endsAt) > Date.now() ? ('active' as const) : ('ended' as const),
        }
      : null,
    plans: plans.map(shown),
    subscription:
      own && own.status !== 'none'
        ? {
            /** Agreed with the operator, so there is no card and nothing to change here. */
            byHand,
            status: own.status,
            plan: plans.find(({ price_id }) => price_id === own.price_id)?.id ?? null,
            seats: own.seats,
            periodEnd: own.period_end,
            cancelAt: own.cancel_at,
            graceUntil: lateFrom(own) && new Date(lateFrom(own)!.getTime() + graceDays * 86_400_000),
            extras: own.extras,
            extraCap: own.extra_cap,
          }
        : null,
    window: { start: starts_at, end: ends_at },
    use: (await countUse(tx, workspace, account)).map(({ measure, used, allowance, payable, spent }) => ({
      measure,
      used,
      allowance,
      payable,
      cost: Math.round(payable * +(plan?.extras[measure]?.unit ?? 0)),
      spent,
      forecast: known ? Math.max(used, Math.round((used / passed) * whole)) : null,
    })),
    channels: { used: await openChannels(tx, workspace), allowance: account.channel_limit },
    numbers: { used: await openNumbers(tx, workspace), allowance: account.number_limit },
    /** What the operator set for this business. Nobody in it can go beyond these. */
    caps: caps[0] ?? null,
    terms,
    storage: {
      used: await storedBytes(tx, workspace),
      allowance: plan?.storage_mb ? plan.storage_mb * 1_048_576 : null,
    },
    detail: detail[0],
    invoices,
  };
}
export type BillingView = Awaited<ReturnType<typeof viewOf>>;

async function requireOwner(tx: Transaction, workspace: string, actor: string) {
  if ((await membership(tx, workspace, actor)).role !== 'owner') throw new ClientError(403, 'denied');
}

export const readBilling = (actor: string, workspace: string) =>
  scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      return viewOf(tx, workspace);
    },
    'billing.view',
  );

/** How long before its end a plan by hand is spoken of: a month if the last agreed period is long, or else a week. */
export const noticeOf = (own: string) =>
  `case when (select t.months from subscription_terms t where t.workspace_id=${own}.workspace_id and t.ended_at is null
    order by t.ends_at desc limit 1)>3 then interval '30 days' else interval '7 days' end`;

/** What an owner opens the app to find out: only what needs their attention, and nothing when all is well. */
export async function planNotice(tx: Transaction, workspace: string) {
  const { rows } = await tx.query<{
    standing: Standing;
    until: Date | null;
    by_hand: boolean;
    ends: Date | null;
  }>(
    `select workspace_standing(w.id) standing,coalesce(s.source='manual',false) by_hand,
       case when s.source='manual' and s.status='active' and s.period_end<now()+${noticeOf('s')} then s.period_end end ends,
       case workspace_standing(w.id) when 'grace' then
           case when s.source='manual' then s.period_end else s.late_since end+interval '${graceDays} days'
         when 'trial' then b.trial_ends_at end until
     from workspaces w left join workspace_billing b on b.workspace_id=w.id
       left join subscriptions s on s.workspace_id=w.id where w.id=$1`,
    [workspace],
  );
  const { standing, until, by_hand: byHand, ends } = rows[0];
  const priced = (await tx.query('select 1 from platform_plans where offered limit 1')).rows.length > 0;
  if (standing === 'restricted' || standing === 'grace') return { standing, until, byHand };
  if (standing === 'active' && ends) return { standing: 'ending' as const, until: ends, byHand };
  if (standing === 'trial' && priced && until!.getTime() - Date.now() < 3 * 86_400_000)
    return { standing, until, byHand };
  return null;
}

const seconds = (at: number | null | undefined) => (at ? new Date(at * 1000).toISOString() : null);
const seatItem = (subscription: Stripe.Subscription) =>
  subscription.items.data.find(({ price }) => price.recurring?.usage_type !== 'metered');

/**
 * Reads the truth from the payment provider and stores it. Events only say that something changed, so late, repeated
 * and out-of-order ones all end in the same place.
 */
export async function syncBilling(workspace: string) {
  const own = await scoped('', workspace, subscriptionOf);
  if (!own || own.source === 'manual') return;
  const started = new Date().toISOString();
  const stripe = stripeClient();
  const customer = own.customer_id;
  const [subscriptions, invoices, charges] = await asking(() =>
    Promise.all([
      stripe.subscriptions.list({ customer, status: 'all', limit: 20 }),
      stripe.invoices.list({ customer, limit: 100, expand: ['data.payments'] }),
      stripe.charges.list({ customer, limit: 100 }),
    ]),
  );
  const over = ({ status }: Stripe.Subscription) => ['canceled', 'incomplete_expired'].includes(status);
  const [current] = subscriptions.data.sort((a, b) => +over(a) - +over(b) || b.created - a.created);
  const item = current && seatItem(current);
  await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ status: string; before: string }>(
      `update subscriptions s set subscription_id=$2,status=$3,price_id=$4,seats=$5,period_start=$6::timestamptz,
         period_end=$7::timestamptz,cancel_at=$8::timestamptz,
         late_since=case when $3='past_due' then coalesce(s.late_since,now()) end,
         extras=case when $3 in ('active','trialing','past_due') then s.extras else '{}' end,
         ended_at=$10::timestamptz,synced_at=$9::timestamptz
       from (select status from subscriptions where workspace_id=$1 for update) old
       where s.workspace_id=$1 and (s.synced_at is null or s.synced_at<=$9::timestamptz)
       returning s.status,old.status before`,
      [
        workspace,
        current?.id ?? null,
        current?.status ?? 'none',
        item?.price.id ?? null,
        item?.quantity ?? null,
        seconds(item?.current_period_start),
        seconds(item?.current_period_end),
        seconds(current?.cancel_at ?? (current?.cancel_at_period_end ? item?.current_period_end : null)),
        started,
        seconds(current?.ended_at),
      ],
    );
    if (!rows.length) return;
    for (const invoice of invoices.data) {
      if (!invoice.id || invoice.status === 'draft') continue;
      const paidBy = (invoice.payments?.data ?? []).map(({ payment }) => idOf(payment.payment_intent));
      const refunded = charges.data
        .filter(({ payment_intent }) => paidBy.includes(idOf(payment_intent) ?? ''))
        .reduce((sum, { amount_refunded }) => sum + amount_refunded, 0);
      await tx.query(
        `insert into platform_invoices (workspace_id,id,number,status,currency,total,paid,refunded,created_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9::timestamptz) on conflict (workspace_id,id) do update set
           number=excluded.number,status=excluded.status,total=excluded.total,paid=excluded.paid,refunded=excluded.refunded`,
        [
          workspace,
          invoice.id,
          invoice.number,
          invoice.status ?? 'open',
          invoice.currency.toUpperCase(),
          invoice.total,
          invoice.amount_paid,
          refunded,
          seconds(invoice.created),
        ],
      );
    }
    const { status, before } = rows[0];
    if (status === before) return;
    await audit(tx, workspace, 'system', `billing.${status}`, current?.id ?? customer, {
      before: { status: before },
      after: { status },
    });
    if (status === 'past_due') await enqueue(tx, workspace, 'billing.tell', 'late');
  });
}

export const syncJob = ({ workspace_id }: Job) => syncBilling(workspace_id);

/** Accepts a signed event and asks for a fresh look. A customer of another product on the same account is ignored. */
export async function receiveBilling(raw: string, signature: string) {
  const event = readEvent(raw, signature);
  // Every event is noted, and one that was dealt with is only acknowledged.
  if (!(await noteEvent(event))) return { received: true };
  const order = await orderEvent(event);
  if (order && order.why !== 'notAnOrder') {
    await settleEvent(event.id, order);
    return { received: true };
  }
  const about = event.data.object as { object?: string; id?: string; customer?: string | { id: string } };
  const customer = about.object === 'customer' ? about.id : idOf(about.customer);
  if (!customer) {
    await settleEvent(event.id, { result: 'ignored' });
    return { received: true };
  }
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ id: string | null }>('select billed_workspace($1) id', [customer]),
  );
  const workspace = rows[0].id;
  if (workspace) await scoped('', workspace, (tx) => enqueue(tx, workspace, 'billing.sync', workspace));
  await settleEvent(event.id, workspace ? { result: 'applied', business: workspace } : { result: 'ignored' });
  return { received: true };
}

/** An agreed plan that is over gives way to the card service. The database refuses this while the plan still runs. */
const toCards = (workspace: string, customer: string, live: boolean) =>
  scoped('', workspace, (tx) =>
    tx.query(
      `update subscriptions set source='stripe',customer_id=$2,live=$3,subscription_id=null,status='none',price_id=null,
         seats=null,period_start=null,period_end=null,cancel_at=null,synced_at=null,reminded=0
       where workspace_id=$1 and source='manual'`,
      [workspace, customer, live],
    ),
  );

async function customerFor(workspace: string, owner: { id: string; email: string }) {
  const known = await scoped('', workspace, subscriptionOf);
  // A business that had a plan by hand may have been a customer of the card service before.
  if (known && !known.customer_id.startsWith(handPrice)) {
    if (known.source === 'manual') await toCards(workspace, known.customer_id, known.live);
    return known.customer_id;
  }
  const { rows } = await scoped('', workspace, (tx) =>
    tx.query<{ name: string }>('select name from workspaces where id=$1', [workspace]),
  );
  const customer = await asking(() =>
    stripeClient().customers.create(
      { name: rows[0].name, email: owner.email, metadata: { workspace } },
      { idempotencyKey: `customer:${workspace}:${owner.id}` },
    ),
  );
  if (known) {
    await toCards(workspace, customer.id, customer.livemode);
    return customer.id;
  }
  return scoped('', workspace, async (tx) => {
    await tx.query(
      `insert into subscriptions (workspace_id,customer_id,live) values ($1,$2,$3) on conflict do nothing`,
      [workspace, customer.id, customer.livemode],
    );
    return (await subscriptionOf(tx)).customer_id;
  });
}

type Ready = { own: Subscription; cap: number | null; plan: Plan; used: number; home: string };

async function prepare(actor: string, workspace: string, action: BillingAction['action'], plan?: string) {
  return scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      const { rows } = await tx.query<Plan>(
        `select ${planFields} from platform_plans p left join subscriptions s on s.price_id=p.price_id
         where p.id=$1 and (p.offered or s.price_id is not null) and not starts_with(p.price_id,$2)`,
        [plan ?? null, handPrice],
      );
      if (plan && !rows[0]) throw new ClientError(409, 'planGone');
      const own = await subscriptionOf(tx);
      if (action !== 'refresh' && action !== 'invoice') await refuseByHand(tx, workspace, own);
      const { rows: caps } = await tx.query<{ seats: number | null }>('select seats from workspace_limits');
      return {
        own,
        cap: caps[0]?.seats ?? null,
        plan: rows[0],
        used: await seatsTaken(tx, workspace),
        home: await homeOf(tx),
      } as Ready;
    },
    'billing.change',
  );
}

const current = async (own?: Subscription) => {
  if (!running(own)) throw new ClientError(409, 'noSubscription');
  const subscription = await asking(() => stripeClient().subscriptions.retrieve(own!.subscription_id!));
  const item = seatItem(subscription);
  if (!item) throw new ClientError(409, 'noSubscription');
  return { subscription, item };
};

/** The provider works out what a change costs. More seats or a longer plan are paid now, fewer become a credit. */
async function price(own: Subscription, plan: Plan, seats: number, at: number) {
  const { subscription, item } = await current(own);
  const now = item.price.unit_amount ?? 0;
  const dearer =
    plan.every !== item.price.recurring?.interval || plan.seat_minor * seats > now * (item.quantity ?? 1);
  const metered = subscription.items.data.filter(({ price }) => price.recurring?.usage_type === 'metered');
  const kept = Object.values(plan.extras).map((extra) => extra.price);
  const gone = plan.price_id === item.price.id ? [] : metered.filter(({ price }) => !kept.includes(price.id));
  const items = [
    { id: item.id, price: plan.price_id, quantity: seats },
    ...gone.map(({ id }) => ({ id, deleted: true })),
  ];
  const proration = {
    proration_date: at,
    proration_behavior: dearer ? 'always_invoice' : 'create_prorations',
  } as const;
  const preview = await asking(() =>
    stripeClient().invoices.createPreview({
      customer: own.customer_id,
      subscription: subscription.id,
      subscription_details: { items, ...proration },
    }),
  );
  return {
    items,
    gone: gone.length > 0,
    proration,
    shown: {
      at,
      due: dearer ? preview.amount_due : 0,
      credit: dearer
        ? 0
        : -preview.lines.data
            .filter(({ parent }) => parent?.subscription_item_details?.proration)
            .reduce((sum, { amount }) => sum + amount, 0),
      renewal: plan.seat_minor * seats,
      currency: plan.currency,
      every: plan.every,
      renewsAt: plan.every === item.price.recurring?.interval ? seconds(item.current_period_end) : null,
    },
  };
}
export type ChangePreview = Awaited<ReturnType<typeof price>>['shown'];

async function settled(
  actor: string,
  workspace: string,
  action: string,
  after?: Record<string, string | number | null>,
) {
  await scoped('', workspace, (tx) =>
    audit(tx, workspace, actor, `billing.${action}`, workspace, after && { after }),
  );
  await syncBilling(workspace);
  return readBilling(actor, workspace);
}

export async function actBilling(
  owner: { id: string; email: string },
  workspace: string,
  action: BillingAction,
): Promise<unknown> {
  uuid.parse(workspace);
  const actor = owner.id;
  if (action.action === 'start' || action.action === 'seat-limit')
    return scoped(
      actor,
      workspace,
      async (tx) => {
        await requireOwner(tx, workspace, actor);
        await changeTrial(tx, workspace, actor, action);
        return viewOf(tx, workspace);
      },
      'billing.change',
    );
  await limit('lookup', actor);
  const { own, cap, plan, used, home } = await prepare(
    actor,
    workspace,
    action.action,
    'plan' in action ? action.plan : undefined,
  );
  if ('seats' in action && action.seats < used) throw new ClientError(409, 'seatLimit');
  if ('seats' in action && cap !== null && action.seats > cap) throw new ClientError(409, 'seatCap');
  switch (action.action) {
    case 'checkout': {
      const customer = await customerFor(workspace, owner);
      // Someone may have paid a moment ago in another tab, before the event reached this app.
      await syncBilling(workspace);
      const fresh = await scoped('', workspace, async (tx) => ({
        own: await subscriptionOf(tx),
        trial: (
          await tx.query<{ ends: Date }>(
            'select trial_ends_at ends from workspace_billing where trial_ends_at>now()',
          )
        ).rows[0]?.ends,
      }));
      if (running(fresh.own)) throw new ClientError(409, 'alreadySubscribed');
      const stripe = stripeClient();
      const page = `${home}/settings/plan`;
      // The provider refuses a trial that ends within two days, so those last hours are given up.
      const rest = fresh.trial && fresh.trial.getTime() - Date.now() > 49 * 3_600_000 ? fresh.trial : null;
      const session = await asking(async () => {
        const open = await stripe.checkout.sessions.list({ customer, status: 'open', limit: 20 });
        // Two open payment pages could start two subscriptions.
        for (const { id } of open.data) await stripe.checkout.sessions.expire(id).catch(() => {});
        return stripe.checkout.sessions.create({
          mode: 'subscription',
          customer,
          client_reference_id: workspace,
          line_items: [{ price: plan.price_id, quantity: action.seats }],
          subscription_data: {
            metadata: { workspace },
            ...(rest && { trial_end: Math.floor(rest.getTime() / 1000) }),
          },
          success_url: `${page}?paid=1`,
          cancel_url: page,
        });
      });
      await scoped('', workspace, (tx) =>
        audit(tx, workspace, actor, 'billing.checkout', session.id, {
          after: { seats: action.seats, plan: plan.name },
        }),
      );
      return { url: session.url };
    }
    case 'preview':
      return (await price(own, plan, action.seats, Math.floor(Date.now() / 1000))).shown;
    case 'change': {
      if (own?.cancel_at) throw new ClientError(409, 'resumeFirst');
      if (Math.abs(Date.now() / 1000 - action.at) > 900) throw new ClientError(409, 'costChanged');
      const { items, gone, proration, shown } = await price(own, plan, action.seats, action.at);
      if (shown.due !== action.due) throw new ClientError(409, 'costChanged');
      if (gone) await closeExtras(workspace);
      await scoped('', workspace, async (tx) => {
        // Nobody may join between this check and the smaller number of seats.
        await lockCapacity(tx, workspace);
        if ((await seatsTaken(tx, workspace)) > action.seats) throw new ClientError(409, 'seatLimit');
        await tx.query('update subscriptions set seats=least(seats,$2) where workspace_id=$1', [
          workspace,
          action.seats,
        ]);
      });
      try {
        await asking(() =>
          stripeClient().subscriptions.update(own.subscription_id!, {
            items,
            ...proration,
            payment_behavior: 'error_if_incomplete',
          }),
        );
      } catch (error) {
        await syncBilling(workspace);
        throw error;
      }
      return settled(actor, workspace, 'changed', { seats: action.seats, plan: plan.name });
    }
    case 'cancel': {
      const { subscription } = await current(own);
      await asking(() =>
        stripeClient().subscriptions.update(subscription.id, { cancel_at: 'min_period_end' }),
      );
      return settled(actor, workspace, 'cancelled');
    }
    case 'resume': {
      const { subscription } = await current(own);
      await asking(() =>
        stripeClient().subscriptions.update(
          subscription.id,
          subscription.cancel_at_period_end ? { cancel_at_period_end: false } : { cancel_at: '' },
        ),
      );
      return settled(actor, workspace, 'resumed');
    }
    case 'portal': {
      if (!own || own.customer_id.startsWith(handPrice)) throw new ClientError(409, 'noSubscription');
      const session = await asking(() =>
        stripeClient().billingPortal.sessions.create({
          customer: own.customer_id,
          return_url: `${home}/settings/plan`,
        }),
      );
      return { url: session.url };
    }
    case 'invoice': {
      const known = await scoped('', workspace, (tx) =>
        tx.query('select 1 from platform_invoices where id=$1', [action.id]),
      );
      if (!known.rows.length) throw new ClientError(404, 'missing');
      const invoice = await asking(() => stripeClient().invoices.retrieve(action.id));
      if (!invoice.hosted_invoice_url) throw new ClientError(409, 'noInvoicePage');
      return { url: invoice.hosted_invoice_url };
    }
    case 'extras':
      return changeExtras(actor, workspace, own, action.measures, action.cap);
    case 'refresh':
      if (own) await syncBilling(workspace);
      return readBilling(actor, workspace);
  }
}

async function changeTrial(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: Extract<BillingAction, { seatLimit: number }>,
) {
  await lockCapacity(tx, workspace);
  const own = await subscriptionOf(tx);
  await refuseByHand(tx, workspace, own);
  const { rows } = await tx.query<{ seat_limit: number }>('select seat_limit from workspace_billing');
  if (action.action === 'start' && rows[0]) return;
  if (action.action === 'seat-limit' && !rows[0]) throw new ClientError(409, 'trialRequired');
  if (running(own)) throw new ClientError(409, 'alreadySubscribed');
  // The operator's figure stands in place of this one, so a change here would do nothing.
  if ((await tx.query('select 1 from workspace_limits where seats is not null')).rows.length)
    throw new ClientError(409, 'seatCap');
  if (action.seatLimit < (await seatsTaken(tx, workspace))) throw new ClientError(409, 'seatLimit');
  if (action.seatLimit === rows[0]?.seat_limit) return;
  await tx.query(
    `insert into workspace_billing (workspace_id,seat_limit) values ($1,$2)
     on conflict (workspace_id) do update set seat_limit=excluded.seat_limit`,
    [workspace, action.seatLimit],
  );
  await audit(tx, workspace, actor, `billing.${action.action}`, workspace);
}

async function changeExtras(
  actor: string,
  workspace: string,
  own: Subscription,
  wanted: Measure[],
  cap: number | null,
) {
  const { subscription } = await current(own);
  const plan = await scoped('', workspace, async (tx) => (await accountOf(tx, workspace)).plan);
  const extras = wanted.map((measure) => plan?.extras[measure]);
  if (extras.some((extra) => !extra)) throw new ClientError(409, 'noExtra');
  const missing = extras.filter(
    (extra) => !subscription.items.data.some(({ price }) => price.id === extra!.price),
  );
  if (missing.length)
    await asking(() =>
      stripeClient().subscriptions.update(subscription.id, {
        items: missing.map((extra) => ({ price: extra!.price })),
        proration_behavior: 'none',
      }),
    );
  await scoped('', workspace, async (tx) => {
    // Settles what happened under the old choice first, so a new yes covers only what comes after it.
    await recordUse(tx, workspace, await accountOf(tx, workspace));
    await tx.query('update subscriptions set extras=$2::text[],extra_cap=$3 where workspace_id=$1', [
      workspace,
      wanted,
      wanted.length ? cap : null,
    ]);
  });
  return settled(actor, workspace, 'extras', { measures: wanted.join(', '), cap });
}

async function closeExtras(workspace: string) {
  await chargeExtras(workspace);
  await scoped('', workspace, (tx) =>
    tx.query("update subscriptions set extras='{}',extra_cap=null where workspace_id=$1", [workspace]),
  );
}

/**
 * Reports paid extra use. The batch is written down before it is sent and carries a fixed name, so a crash in between
 * sends the same batch again and the provider counts it once. `ended` is a period that closed a moment ago.
 */
export async function chargeExtras(workspace: string, ended?: { starts_at: Date; ends_at: Date }) {
  const own = await scoped('', workspace, subscriptionOf);
  if (!running(own) || !stripeSettings()) return;
  for (const measure of measures) {
    const batch = await scoped('', workspace, async (tx) => {
      const account = { ...(await accountOf(tx, workspace)), ...ended };
      await recordUse(tx, workspace, account);
      const extra = account.plan?.extras[measure];
      const from = account.starts_at.toISOString();
      const use = (await countUse(tx, workspace, account)).find((one) => one.measure === measure)!;
      const { rows } = await tx.query<{ charged: number; sending: number }>(
        `update usage_periods set sending=case when sending>0 then sending else greatest(0,$3::int-charged) end
         where measure=$1 and starts_at=$2::timestamptz returning charged,sending`,
        [measure, from, use.payable],
      );
      return extra && rows[0]?.sending ? { ...rows[0], extra, from, until: account.ends_at } : null;
    });
    if (!batch) continue;
    const { extra, from, until, charged, sending } = batch;
    try {
      await asking(() =>
        stripeClient().billing.meterEvents.create({
          event_name: extra.event,
          identifier: `${workspace}:${measure}:${Date.parse(from) / 1000}:${charged}`,
          timestamp: Math.floor(Math.min(Date.now(), until.getTime() - 1000) / 1000),
          payload: { [extra.customer]: own.customer_id, [extra.value]: String(sending) },
        }),
      );
    } catch (error) {
      // An answer that got lost earlier: the provider already has this batch.
      const { code, message = '' } = error as { code?: string; message?: string };
      if (code !== 'duplicate_meter_event' && !/already exists with identifier/i.test(message)) throw error;
    }
    await scoped('', workspace, (tx) =>
      tx.query(
        `update usage_periods set charged=charged+sending,sending=0
         where measure=$1 and starts_at=$2::timestamptz and charged=$3 and sending=$4`,
        [measure, from, charged, sending],
      ),
    );
  }
}
