import type Stripe from 'stripe';
import { z } from 'zod';
import { stripeSettings } from '../config.ts';
import { scoped } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { handPrice, type Term, termFields } from '../billing.ts';
import { actByHand, handActions } from './by-hand.ts';
import { asking, stripeClient } from './stripe.ts';
import type { Extra, Measure, Plan, Standing } from './usage.ts';

const priceId = z
  .string()
  .trim()
  .regex(/^price_\w{4,200}$/);
const allowance = (least: number) => z.number().int().min(least).max(100_000_000).nullable();
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const planAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('save-plan'),
      price: priceId,
      channels: allowance(1),
      messages: allowance(1),
      aiCalls: allowance(0),
      storageMb: allowance(1),
      extraMessages: priceId.nullable(),
      extraAi: priceId.nullable(),
      offered: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal('save-cost'),
      month,
      supplier: z.string().trim().min(1).max(120),
      /** Zero takes the entry away. */
      amount: z.number().int().min(0).max(2_000_000_000),
      currency: z.string().regex(/^[A-Z]{3}$/),
    })
    .strict(),
  z.object({ action: z.literal('open-billing'), workspace: uuid }).strict(),
  ...handActions,
]);

const unfit = () => new ClientError(409, 'priceUnfit');

async function find<T>(work: () => Promise<T>) {
  try {
    return await asking(work);
  } catch (error) {
    if ((error as { code?: string }).code === 'resource_missing') throw new ClientError(404, 'priceMissing');
    throw error;
  }
}

/** Names and amounts come from the payment provider and are never typed here, so the page cannot promise another price. */
async function seatPrice(id: string) {
  const price = await find(() => stripeClient().prices.retrieve(id, { expand: ['product'] }));
  const { recurring, unit_amount, product } = price;
  if (
    !price.active ||
    price.billing_scheme !== 'per_unit' ||
    price.transform_quantity ||
    unit_amount === null ||
    recurring?.usage_type !== 'licensed' ||
    recurring.interval_count !== 1 ||
    !['month', 'year'].includes(recurring.interval) ||
    typeof product === 'string' ||
    product.deleted
  )
    throw unfit();
  return { price, name: product.name, every: recurring.interval, minor: unit_amount };
}

async function extraPrice(id: string, base: Stripe.Price): Promise<Extra> {
  const stripe = stripeClient();
  const price = await find(() => stripe.prices.retrieve(id));
  const { recurring } = price;
  if (
    !price.active ||
    price.billing_scheme !== 'per_unit' ||
    price.transform_quantity ||
    recurring?.usage_type !== 'metered' ||
    !recurring.meter ||
    recurring.interval !== base.recurring?.interval ||
    recurring.interval_count !== 1 ||
    price.currency !== base.currency ||
    !Number(price.unit_amount_decimal)
  )
    throw unfit();
  const meter = await find(() => stripe.billing.meters.retrieve(recurring.meter!));
  if (meter.status !== 'active' || meter.default_aggregation.formula !== 'sum') throw unfit();
  return {
    price: id,
    event: meter.event_name,
    customer: meter.customer_mapping.event_payload_key,
    value: meter.value_settings.event_payload_key,
    unit: String(price.unit_amount_decimal),
  };
}

export async function actPlans(operator: { id: string }, action: z.infer<typeof planAction>) {
  if (action.action !== 'save-plan' && action.action !== 'save-cost' && action.action !== 'open-billing')
    return actByHand(operator.id, action);
  if (action.action === 'open-billing') {
    const { rows } = await scoped(operator.id, action.workspace, (tx) =>
      tx.query<{ customer_id: string }>('select customer_id from subscriptions'),
    );
    if (!rows[0] || rows[0].customer_id.startsWith(handPrice)) throw new ClientError(404, 'missing');
    const mode = stripeSettings()?.live ? '' : 'test/';
    return { url: `https://dashboard.stripe.com/${mode}customers/${rows[0].customer_id}` };
  }
  if (action.action === 'save-cost') {
    const { rows } = await scoped(operator.id, '', (tx) =>
      tx.query<{ saved: boolean }>('select save_cost($1,$2,$3,$4) saved', [
        `${action.month}-01`,
        action.supplier,
        action.amount,
        action.currency,
      ]),
    );
    if (!rows[0].saved) throw new ClientError(404, 'missing');
    return { saved: true };
  }
  const { price, name, every, minor } = await seatPrice(action.price);
  const extras: Partial<Record<Measure, Extra>> = {};
  if (action.extraMessages) extras.messages = await extraPrice(action.extraMessages, price);
  if (action.extraAi) extras.ai = await extraPrice(action.extraAi, price);
  // Without an allowance there is nothing to go beyond.
  if ((extras.messages && !action.messages) || (extras.ai && action.aiCalls === null))
    throw new ClientError(409, 'extraWithoutLimit');
  if (extras.messages && extras.messages.event === extras.ai?.event) throw unfit();
  const { rows } = await scoped(operator.id, '', (tx) =>
    tx.query<{ id: string }>('select save_plan($1::jsonb) id', [
      JSON.stringify({
        price_id: price.id,
        name: name.slice(0, 200),
        currency: price.currency.toUpperCase(),
        seat_minor: minor,
        every,
        live: price.livemode,
        channels: action.channels,
        messages: action.messages,
        ai_calls: action.aiCalls,
        storage_mb: action.storageMb,
        extras,
        offered: action.offered,
      }),
    ]),
  );
  if (!rows[0]) throw new ClientError(404, 'missing');
  return { id: rows[0].id };
}

export type Client = {
  workspace_id: string;
  name: string;
  standing: Standing;
  trial_ends_at: string | null;
  status: string | null;
  price_id: string | null;
  seats: number | null;
  period_end: string | null;
  cancel_at: string | null;
  late_since: string | null;
  live: boolean | null;
  source: 'stripe' | 'manual' | null;
  /** What was agreed for the period that runs now, on a plan by hand. */
  amount: number | null;
  currency: string | null;
  months: number | null;
};
type Income = {
  month: string;
  workspace_id: string;
  currency: string;
  live: boolean;
  /** Paid outside the card service. */
  manual: boolean;
  paid: number;
  refunded: number;
};
type Cost = { month: string; supplier: string; amount: number; currency: string };
type Delivered = {
  workspace_id: string;
  name: string;
  month: string;
  messages: number;
  followups: number;
  /** Free because an advert began the chat or the phone app sent it. */
  exempt: number;
};

/** What a paying business is agreed to pay a month, in minor units, or nothing when no price is known. */
export function monthlyRevenue(client: Client, plans: Plan[]) {
  if (client.source === 'manual')
    return client.amount === null
      ? null
      : { currency: client.currency!, minor: client.amount / client.months! };
  const plan = plans.find((one) => one.price_id === client.price_id);
  return plan
    ? {
        currency: plan.currency,
        minor: (plan.seat_minor * (client.seats ?? 0)) / (plan.every === 'year' ? 12 : 1),
      }
    : null;
}

/** A plan by hand is real money, whatever mode the card service is in. */
export const paysNow = ({ status, live: own, source, standing }: Client, live: boolean) =>
  source === 'manual'
    ? standing === 'active' || standing === 'grace'
    : own === live && ['active', 'past_due'].includes(status ?? '');

/** What the service earns and what it costs, one currency at a time. A test payment never counts as income. */
export async function readPlans(operator: string) {
  const settings = stripeSettings();
  const live = settings?.live ?? false;
  const { plans, clients, businesses, terms, income, costs, cancelled, messages } = await scoped(
    operator,
    '',
    async (tx) => ({
      plans: (
        await tx.query<Plan & { offered: boolean; saved_at: string }>(
          'select p.* from platform_plans p where acting_operator() order by p.offered desc,p.saved_at desc',
        )
      ).rows,
      clients: (await tx.query<Client>('select * from operator_subscriptions()')).rows,
      /** Every business, because one without any plan can be given an agreed one. */
      businesses: (
        await tx.query<{ id: string; name: string }>(
          'select id,name from operator_workspaces() order by lower(name),id',
        )
      ).rows,
      terms: (
        await tx.query<Term & { workspace_id: string; time_zone: string }>(
          `select workspace_id,time_zone,${termFields} from operator_terms() order by starts_at desc,recorded_at desc`,
        )
      ).rows,
      income: (
        await tx.query<Income>(
          `select to_char(month,'YYYY-MM') "month",workspace_id,currency,live,manual,paid::float8 paid,refunded::float8 refunded
         from operator_income()`,
        )
      ).rows,
      costs: (
        await tx.query<Cost>(
          `select to_char(month,'YYYY-MM') "month",supplier,amount,currency::text currency from operator_costs()`,
        )
      ).rows,
      cancelled: (await tx.query<{ count: number }>('select operator_churn() count')).rows[0].count,
      messages: (
        await tx.query<Delivered>(
          `select workspace_id,name,to_char(month,'YYYY-MM') "month",messages,followups,exempt from operator_message_counts()`,
        )
      ).rows,
    }),
  );
  const paying = clients.filter((client) => paysNow(client, live));
  const byCurrency = new Map<
    string,
    { currency: string; monthly: number; income: number; refunds: number; costs: number }
  >();
  const bucket = (currency: string) => {
    if (!byCurrency.has(currency))
      byCurrency.set(currency, { currency, monthly: 0, income: 0, refunds: 0, costs: 0 });
    return byCurrency.get(currency)!;
  };
  for (const client of paying) {
    const due = monthlyRevenue(client, plans);
    if (due) bucket(due.currency).monthly += due.minor;
  }
  const counts = (row: Income) => row.manual || row.live === live;
  const now = new Date().toISOString().slice(0, 7);
  for (const row of income)
    if (row.month === now && counts(row)) {
      bucket(row.currency).income += row.paid;
      bucket(row.currency).refunds += row.refunded;
    }
  for (const row of costs) if (row.month === now) bucket(row.currency).costs += row.amount;
  return {
    payments: settings ? (live ? ('live' as const) : ('test' as const)) : ('off' as const),
    month: now,
    plans,
    clients,
    businesses,
    terms,
    income: income.filter(counts),
    costs,
    /** WhatsApp messages delivered for each business. What they cost is between it and its provider. */
    messages,
    totals: {
      trials: clients.filter(({ standing }) => standing === 'trial').length,
      paying: paying.length,
      late: clients.filter(({ late_since }) => late_since).length,
      ended: clients.filter(({ standing }) => standing === 'restricted').length,
      /** Paid subscriptions that ended in the last 30 days. */
      cancelled,
    },
    money: [...byCurrency.values()].map((row) => ({ ...row, monthly: Math.round(row.monthly) })),
  };
}
export type PlansView = Awaited<ReturnType<typeof readPlans>>;
