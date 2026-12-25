import { plainWords } from './ai/text.ts';

/** How long something lasts once it is bought: a number of days, weeks, months or years, or without an end. */
export const unlimited = 'unlimited';
const written = /^P([1-9]\d{0,3})([DWMY])$/;
const units = { D: 'day', W: 'week', M: 'month', Y: 'year' } as const;
export type Unit = keyof typeof units;

const one: Record<Unit, string> = {
  D: 'days?|يوم|يوما|ايام',
  W: 'weeks?|اسبوع|اسبوعا|اسابيع',
  M: 'months?|شهر|شهرا|اشهر|شهور',
  Y: 'years?|سنه|سنوات|سنين|عام|عاما|اعوام',
};
const two: Record<Unit, string> = {
  D: 'يومان|يومين',
  W: 'اسبوعان|اسبوعين',
  M: 'شهران|شهرين',
  Y: 'سنتان|سنتين|عامان|عامين',
};
const endless =
  /^(?:unlimited|does not run out|no end(?: date)?|بلا انتهاء|بلا تاريخ انتهاء|بلا نهايه|غير محدود|لا تنتهي|لا ينتهي)$/;

export const partsOf = (period: string) => {
  const [, count, unit] = written.exec(period) ?? [];
  return unit ? { count: Number(count), unit: unit as Unit } : null;
};

/** Reads `P3M`, `3 months` or `٣ أشهر`. Undefined means that it is not a period. */
export function readPeriod(typed: string): string | undefined {
  const text = plainWords(typed);
  if (endless.test(text)) return unlimited;
  if (written.test(text.toUpperCase())) return text.toUpperCase();
  for (const unit of Object.keys(units) as Unit[]) {
    if (new RegExp(`^(?:${two[unit]})$`).test(text)) return `P2${unit}`;
    const [, count] = new RegExp(`^(?:([1-9]\\d{0,3}) ?)?(?:${one[unit]})$`).exec(text) ?? [];
    if (count || new RegExp(`^(?:${one[unit]})$`).test(text)) return `P${count ?? 1}${unit}`;
  }
}

/** The last day it still works when it starts on this day. Null when it has no end. */
export function lastDay(from: string, period: string): string | null {
  const parts = partsOf(period);
  if (!parts) return null;
  const { count, unit } = parts;
  const [year, month, day] = from.split('-').map(Number);
  if (unit === 'D' || unit === 'W')
    return dayOf(new Date(Date.UTC(year, month - 1, day + count * (unit === 'W' ? 7 : 1))));
  const months = month - 1 + count * (unit === 'Y' ? 12 : 1);
  // A month after 31 January is the last day of February.
  const last = new Date(Date.UTC(year, months + 1, 0)).getUTCDate();
  return dayOf(new Date(Date.UTC(year, months, Math.min(day, last))));
}
const dayOf = (at: Date) => at.toISOString().slice(0, 10);

/** `3 months` in the reader's language. The words for no end belong to the screen. */
export function periodText(period: string, locale: string) {
  const parts = partsOf(period);
  return parts
    ? new Intl.NumberFormat(locale, {
        ...{ style: 'unit', unit: units[parts.unit], unitDisplay: 'long' },
      }).format(parts.count)
    : period;
}
