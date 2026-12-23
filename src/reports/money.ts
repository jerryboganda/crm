import { currencyDigits } from '../money.ts';

/** One currency at one agreed rate. `rate` is null when nobody has agreed one for those days. */
export type Pile = { currency: string; rate: number | null; orders: number; gross: number; refunds: number };
export type Combined = {
  currency: string;
  grossMinor: number;
  refundsMinor: number;
  netMinor: number;
  /** Currencies left out of the combined figure, because no rate was agreed for the day they were paid. */
  missing: string[];
};

export const inHome = (minor: number, currency: string, rate: number, home: string) =>
  minor * rate * 10 ** (currencyDigits(home) - currencyDigits(currency));

export function combine(piles: Pile[], home: string): Combined {
  const known = piles.filter((pile): pile is Pile & { rate: number } => pile.rate !== null);
  const total = (field: 'gross' | 'refunds') =>
    Math.round(known.reduce((sum, pile) => sum + inHome(pile[field], pile.currency, pile.rate, home), 0));
  const [grossMinor, refundsMinor] = [total('gross'), total('refunds')];
  return {
    currency: home,
    grossMinor,
    refundsMinor,
    netMinor: grossMinor - refundsMinor,
    missing: [...new Set(piles.filter(({ rate }) => rate === null).map(({ currency }) => currency))].sort(),
  };
}
