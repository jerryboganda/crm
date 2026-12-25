export const targetPeriods = ['day', 'week', 'month'] as const;
export type TargetPeriod = (typeof targetPeriods)[number];

const dayMs = 86_400_000;
const text = (at: number) => new Date(at).toISOString().slice(0, 10);

/** The period a day lies in, or one so many before or after it. Weeks run from Monday to Sunday, as in the reports. */
export function periodOf(period: TargetPeriod, day: string, move = 0) {
  const at = new Date(`${day}T00:00:00Z`);
  if (period === 'month') {
    const [year, month] = [at.getUTCFullYear(), at.getUTCMonth() + move];
    return { from: text(Date.UTC(year, month, 1)), through: text(Date.UTC(year, month + 1, 0)) };
  }
  const length = period === 'week' ? 7 : 1;
  const start =
    at.getTime() - (period === 'week' ? ((at.getUTCDay() + 6) % 7) * dayMs : 0) + move * length * dayMs;
  return { from: text(start), through: text(start + (length - 1) * dayMs) };
}

/** In the smallest unit. A month of a whole business in a currency with small units runs into the billions. */
export const mostTarget = 1_000_000_000_000;
