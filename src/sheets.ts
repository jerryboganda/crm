import { aboutThisFile, cell, csvLine } from './csv.ts';
import { currencyDigits } from './money.ts';

/** One cell. Its kind decides how each format writes it, so a total is a number everywhere it can be one. */
export type Value =
  | string
  | number
  | null
  /** In the smallest unit of the currency. */
  | { money: number; currency: string }
  /** In millionths of the currency, for what costs less than its smallest coin. */
  | { micros: number; currency: string }
  | { at: string }
  | { day: string }
  /** `exact` is told in hours and minutes, and any other length is rounded to be read at a glance. */
  | { seconds: number; exact?: true }
  /** Rounded down to a tenth of a percent, as on the screen, so that 99.96% never reads as all of them. */
  | { share: [part: number, whole: number] }
  /** What a program reads, and what a person reads. */
  | { code: string; word: string };
export type Column = {
  /** The name in a CSV file. It is the same in every language, because programs look for it. */
  key: string;
  label: string;
  /** Left off the printed page, which has no room for everything. */
  aside?: boolean;
};
export type Sheet = {
  title: string;
  columns: Column[];
  rows: Value[][];
  /** One row for each currency where there are several, because money of two kinds has no sum. */
  totals?: Value[][];
};
export type Report = {
  business: { id: string; name: string; logo: string | null };
  title: string;
  locale: 'en' | 'ar';
  zone: string;
  /** The business and the report by name, for a file that has no heading to say so. */
  names: [label: string, value: string][];
  /** Who made it, when, and what it was narrowed to. */
  about: [label: string, value: string][];
  sheets: Sheet[];
};

export const major = (minor: number, currency: string) =>
  (minor / 10 ** currencyDigits(currency)).toFixed(currencyDigits(currency));
export const shareOf = ([part, whole]: [number, number]) => Math.floor((part * 1000) / whole) / 1000;
/** The clock on the wall of the business, as `2026-03-09 14:05:00`. */
export const wallTime = (at: string, zone: string) =>
  Temporal.Instant.from(at)
    .toZonedDateTimeISO(zone)
    .toPlainDateTime()
    .toString({ smallestUnit: 'second' })
    .replace('T', ' ');

const plain = (value: Value, zone: string) => {
  if (value === null || typeof value !== 'object') return cell(value);
  if ('money' in value) return major(value.money, value.currency);
  if ('micros' in value) return (value.micros / 1_000_000).toFixed(6);
  if ('at' in value) return wallTime(value.at, zone);
  if ('day' in value) return value.day;
  if ('seconds' in value) return String(Math.round(value.seconds));
  if ('share' in value) return (value.share[0] / value.share[1]).toFixed(4);
  return cell(value.code);
};

/** What the file holds and every total stand above the table, so that its last line is still a line of the table. */
export function csvFile({ locale, zone, names, about, sheets }: Report) {
  const several = sheets.length > 1;
  const line = (values: Value[]) => values.map((value) => plain(value, zone)).join(',') + '\r\n';
  const totals = sheets.flatMap(({ title, columns, totals = [] }) =>
    totals.flatMap(([name, ...values]) =>
      values.flatMap((value, index) =>
        value === null
          ? []
          : [
              line([
                [several && title, name, columns[index + 1].label].filter(Boolean).join(' · '),
                value,
                ...(typeof value === 'object' && 'currency' in value ? [value.currency] : []),
              ]),
            ],
      ),
    ),
  );
  const tables = sheets.map(
    ({ title, columns, rows }) =>
      (several ? csvLine([title]) : '') + csvLine(columns.map(({ key }) => key)) + rows.map(line).join(''),
  );
  // The mark at the front is how Excel knows that Arabic names are in UTF-8.
  return Buffer.from(
    '\uFEFF' +
      csvLine([aboutThisFile[locale]]) +
      [...names, ...about].map(csvLine).join('') +
      totals.join('') +
      '\r\n' +
      tables.join('\r\n'),
    'utf8',
  );
}

/** The page to print is drawn in the browser, from the cells it has room for. */
export function pageFile({ names, ...report }: Report) {
  const sheets = report.sheets.map(({ columns, rows, totals, ...sheet }) => {
    const kept = columns.flatMap(({ aside }, place) => (aside ? [] : [place]));
    const only = <T>(cells: T[]) => kept.map((place) => cells[place]);
    return {
      ...sheet,
      columns: only(columns),
      rows: rows.map(only),
      // The word for the sum stands in the first column, also where that one is left off.
      totals: totals?.map((row) => only(row).map((value, place) => (place ? value : (value ?? row[0])))),
      // The currency is not missed, because each amount shows its own.
      more: columns.some(({ key, aside }) => aside && key !== 'currency'),
    };
  });
  return Buffer.from(JSON.stringify({ ...report, sheets } satisfies PageFile), 'utf8');
}
export type PageFile = Omit<Report, 'sheets' | 'names'> & {
  /** `more` when the workbook has columns that are not here. */
  sheets: (Sheet & { more: boolean })[];
};
