import { z } from 'zod';
import { asOperator } from './common.ts';
import { costRates, margin, monthlyCost } from './costs.ts';
import { readSettings } from './policy.ts';
import { approvedPlans, planView } from './reads.ts';

const count = (most: number) => z.number().int().min(0).max(most).nullable().default(null);
export const quoteShape = z
  .object({
    seats: z.number().int().min(1).max(1000),
    channels: z.number().int().min(0).max(1000),
    whatsappNumbers: z.number().int().min(0).max(1000),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    /** What the client still has to confirm may be left out, and is then listed as open. */
    contacts: count(100_000_000),
    peakConcurrency: count(1000),
    storageMb: count(100_000_000),
    aiCallsPerMonth: count(100_000_000),
    messagesPerMonth: count(100_000_000),
  })
  .strict()
  .refine((quote) => quote.whatsappNumbers <= quote.channels, { path: ['whatsappNumbers'] });

/** Compares the plans a company fits, by currency. Reads only: nothing is saved, reserved or sent. */
export async function previewQuote(operator: string, wanted: z.infer<typeof quoteShape>) {
  const { plans, rates, floor } = await asOperator(operator, async (tx) => ({
    plans: await approvedPlans(tx),
    rates: await costRates(tx),
    floor: (await readSettings(tx)).marginFloorBps,
  }));
  const confirm = (
    ['contacts', 'peakConcurrency', 'storageMb', 'aiCallsPerMonth', 'messagesPerMonth'] as const
  ).filter((key) => wanted[key] === null);
  const options = plans
    .filter((plan) => !wanted.currency || plan.currency === wanted.currency)
    .map((plan) => {
      const reasons: string[] = [];
      if (plan.channels !== null && wanted.channels > plan.channels) reasons.push('channels');
      if (plan.storage_mb !== null && wanted.storageMb !== null && wanted.storageMb > plan.storage_mb)
        reasons.push('storage');
      const excess = (
        [
          ['messages', wanted.messagesPerMonth, plan.messages],
          ['ai', wanted.aiCallsPerMonth, plan.ai_calls],
        ] as const
      ).flatMap(([measure, expected, allowance]) => {
        if (expected === null || allowance === null || expected <= allowance) return [];
        const unit = plan.extras[measure]?.unit;
        if (unit === undefined) reasons.push(measure);
        return [
          {
            measure,
            units: expected - allowance,
            // Nothing beyond an allowance is charged before the client agreed a ceiling.
            monthlyMinor: unit === undefined ? null : Math.ceil((expected - allowance) * Number(unit)),
            needsAgreedCeiling: true,
          },
        ];
      });
      const perPeriod = plan.seat_minor * wanted.seats;
      const perMonth = plan.every === 'year' ? Math.round(perPeriod / 12) : perPeriod;
      const cost = monthlyCost(rates, plan.currency, {
        revenueMinor: perMonth,
        seats: wanted.seats,
        aiCalls: wanted.aiCallsPerMonth ?? plan.ai_calls,
        messages: wanted.messagesPerMonth ?? plan.messages,
      });
      return {
        plan: planView(plan),
        eligible: !reasons.length,
        doesNotFit: reasons,
        currency: plan.currency,
        perPeriodMinor: perPeriod,
        perMonthMinor: perMonth,
        perYearMinor: plan.every === 'year' ? perPeriod : perPeriod * 12,
        excess,
        costsPerMonth: cost.lines,
        missingCosts: cost.missing,
        marginPerMonth: margin(perMonth, cost.platformMinor, floor, cost.missing),
      };
    })
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        a.currency.localeCompare(b.currency) ||
        a.perYearMinor - b.perYearMinor,
    );
  const warnings: string[] = [];
  if (wanted.peakConcurrency !== null && wanted.peakConcurrency > wanted.seats)
    warnings.push('concurrencyAboveSeats');
  return { request: wanted, confirmWithClient: confirm, warnings, options, asOf: new Date().toISOString() };
}
