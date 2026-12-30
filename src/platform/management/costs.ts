import { z } from 'zod';
import type { Transaction } from '../../db.ts';
import { monthlyRevenue, paysNow, type Client } from '../plans.ts';
import { stripeSettings } from '../../config.ts';
import type { Plan } from '../usage.ts';
import { note } from './audit.ts';
import { costBases, costCategories, type CostCategory } from './lists.ts';

export { costBases, costCategories, type CostCategory };

export const costShape = z
  .object({
    currency: z.string().regex(/^[A-Z]{3}$/),
    category: z.enum(costCategories),
    /** `percent` is of the revenue, in hundredths of a percent. `per1000` is for each thousand calls or messages. */
    basis: z.enum(costBases),
    amount: z.number().int().min(0).max(2_000_000_000),
    paidBy: z.enum(['platform', 'client']),
    estimate: z.boolean(),
  })
  .strict();
export type CostRate = z.infer<typeof costShape>;

export const costRates = async (tx: Transaction) =>
  (
    await tx.query<CostRate>(
      `select currency::text currency,category,basis,amount,paid_by "paidBy",estimate from platform_cost_rates
         order by currency,category`,
    )
  ).rows;

export async function saveCost(tx: Transaction, operator: string, cost: CostRate) {
  await tx.query(
    `insert into platform_cost_rates (currency,category,basis,amount,paid_by,estimate,updated_by) values ($1,$2,$3,$4,$5,$6,$7)
     on conflict (currency,category) do update set basis=excluded.basis,amount=excluded.amount,paid_by=excluded.paid_by,
       estimate=excluded.estimate,updated_by=excluded.updated_by,updated_at=now()`,
    [cost.currency, cost.category, cost.basis, cost.amount, cost.paidBy, cost.estimate, operator],
  );
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'cost.saved',
    outcome: 'succeeded',
    after: cost,
  });
}

export async function removeCost(
  tx: Transaction,
  operator: string,
  currency: string,
  category: CostCategory,
) {
  await tx.query('delete from platform_cost_rates where currency=$1 and category=$2', [currency, category]);
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'cost.removed',
    outcome: 'succeeded',
    after: { currency, category },
  });
}

export type Volume = { revenueMinor: number; seats: number; aiCalls: number | null; messages: number | null };

/**
 * What one business costs a month, from the figures the operator entered. A figure that is missing is named and never
 * guessed, so a margin that rests on a gap says so.
 */
export function monthlyCost(rates: CostRate[], currency: string, volume: Volume) {
  const missing: string[] = [];
  const lines = costCategories.flatMap((category) => {
    const rate = rates.find((one) => one.currency === currency && one.category === category);
    if (!rate) {
      missing.push(category);
      return [];
    }
    const units =
      rate.basis === 'per1000'
        ? category === 'ai'
          ? volume.aiCalls
          : category === 'messaging'
            ? volume.messages
            : null
        : 0;
    if (units === null) {
      missing.push(`${category}Volume`);
      return [];
    }
    const amount = Math.round(
      rate.basis === 'business'
        ? rate.amount
        : rate.basis === 'seat'
          ? rate.amount * volume.seats
          : rate.basis === 'percent'
            ? (volume.revenueMinor * rate.amount) / 10_000
            : (units * rate.amount) / 1000,
    );
    return [{ category, amountMinor: amount, paidBy: rate.paidBy, estimate: rate.estimate }];
  });
  const platform = lines
    .filter((line) => line.paidBy === 'platform')
    .reduce((sum, line) => sum + line.amountMinor, 0);
  return { lines, platformMinor: platform, missing };
}

type Business = {
  id: string;
  name: string;
  seats_used: number;
  messages: number | null;
  ai: number | null;
};

/**
 * Revenue, cost and margin a month of every business that has a price, in its own currency. AI and messaging count what
 * was used so far in this period. A business without a price is named, so that nothing is left out unnoticed.
 */
export async function clientCosts(tx: Transaction, rates: CostRate[], floorBps: number) {
  const live = stripeSettings()?.live ?? false;
  const { rows: clients } = await tx.query<Client>('select * from operator_subscriptions()');
  const { rows: plans } = await tx.query<Plan>('select p.* from platform_plans p where acting_operator()');
  const { rows: businesses } = await tx.query<Business>(
    "select id,name,seats_used,messages,ai from operator_businesses('') order by lower(name),id",
  );
  const unpriced: string[] = [];
  const rows = businesses.flatMap((business) => {
    const client = clients.find((one) => one.workspace_id === business.id);
    const due = client && paysNow(client, live) ? monthlyRevenue(client, plans) : null;
    const currency = due?.currency ?? plans.find((one) => one.price_id === client?.price_id)?.currency;
    if (!currency) {
      unpriced.push(business.name);
      return [];
    }
    const revenueMinor = Math.round(due?.minor ?? 0);
    const cost = monthlyCost(rates, currency, {
      revenueMinor,
      seats: client?.seats ?? business.seats_used,
      aiCalls: business.ai ?? 0,
      messages: business.messages ?? 0,
    });
    return [
      {
        businessId: business.id,
        name: business.name,
        currency,
        revenueMinor,
        costs: cost.lines,
        margin: margin(revenueMinor, cost.platformMinor, floorBps, cost.missing),
        missing: cost.missing,
        estimate: cost.lines.some((line) => line.estimate),
      },
    ];
  });
  return { rows, unpriced };
}

export function margin(revenueMinor: number, costMinor: number, floorBps: number, missing: string[]) {
  const amountMinor = revenueMinor - costMinor;
  const bps = revenueMinor > 0 ? Math.floor((amountMinor * 10_000) / revenueMinor) : null;
  return {
    amountMinor,
    percentBps: bps,
    atRisk: missing.length > 0 || bps === null || bps < floorBps,
    incomplete: missing.length > 0,
  };
}
