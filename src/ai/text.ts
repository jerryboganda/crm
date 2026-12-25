import { currencyDigits } from '../money.ts';

/** Latin digits and plain separators, the same length as the original so positions still line up. */
export const plainDigits = (text: string) =>
  text
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replaceAll('٫', '.')
    .replaceAll('٬', ',')
    .replaceAll('٪', '%');

/** The same word however it was typed: no vowel marks, one form of alef, ya and ta marbuta, small letters. */
export const plainWords = (text: string) =>
  plainDigits(text)
    .normalize('NFKC')
    .replace(/[\u064b-\u065f\u0670\u0640\u200e\u200f\u2066-\u2069]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replaceAll('ى', 'ي')
    .replaceAll('ة', 'ه')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** A word can name more than one currency, so each one lists every currency it could mean. */
const currencyWords: [string, string[]][] = [
  ['جنيه (?:ا|إ)سترليني|sterling|gbp', ['GBP']],
  ['جنيه مصري|egyptian pounds?|egp|ج\\.م\\.?|l\\.e\\.?', ['EGP']],
  ['£|pounds?', ['GBP', 'EGP']],
  ['جنيهات|جنيها|جنيه', ['EGP', 'GBP']],
  ['usd|us\\$', ['USD']],
  ['\\$|dollars?|دولارات|دولار', ['USD', 'AUD', 'CAD', 'NZD', 'SGD']],
  ['€|euros?|eur|يورو', ['EUR']],
  ['aud', ['AUD']],
  ['cad', ['CAD']],
  ['sar|ر\\.س\\.?', ['SAR']],
  ['ريالات|ريال|riyals?', ['SAR', 'QAR', 'OMR', 'YER']],
  ['aed|د\\.ا\\.?|د\\.إ\\.?', ['AED']],
  ['دراهم|درهم|dirhams?', ['AED', 'MAD']],
  ['kwd|د\\.ك\\.?', ['KWD']],
  ['دنانير|دينار|dinars?', ['KWD', 'JOD', 'BHD', 'IQD', 'LYD', 'TND', 'DZD']],
];
const word = `(?:${currencyWords.map(([pattern]) => pattern).join('|')})`;
const number = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,3})?';
const times = '(?:\\s?(?:ألف|الف|آلاف|الاف|thousand|k(?![\\p{L}\\p{N}])))?';
const edge = '(?![\\p{L}\\p{N}])';
const before = '(?<![\\p{L}\\p{N}.,])';
const money = new RegExp(
  `(?:(?<![\\p{L}])(?<lead>${word})\\s?(?<first>${number}${times})(?![\\d%]))|(?:${before}(?<second>${number}${times})\\s?(?<tail>${word})${edge})`,
  'giu',
);
const percent = new RegExp(
  `${before}(?<value>${number})\\s?(?:%|percent${edge}|per cent${edge}|(?:في|ب)\\s?ال(?:مية|ميه|مئة|مائة|ماية)${edge})`,
  'giu',
);
/** A number on its own, but not half of a date, a time or a range. */
const bare = new RegExp(`(?<![\\p{L}\\p{N}.,:/-])${number}${times}${edge}`, 'giu');
const units =
  /^\s?(?:%|am\b|pm\b|x\b|st\b|nd\b|rd\b|th\b|days?|hours?|hrs?|weeks?|months?|years?|minutes?|mins?|sessions?|lessons?|classes|tests?|mocks?|pieces?|items?|times?|people|students?|kg|cm|mm|يوم|ايام|أيام|ساع|اسبوع|أسبوع|اسابيع|أسابيع|شهر|شهور|اشهر|أشهر|سنة|سنه|سنين|دقيق|دقايق|حص|مرة|مره|مرات|اختبار|امتحان|قطع|طلاب|jan|feb|mar(?:ch)?\b|apr|may\b|jun|jul|aug|sep|oct|nov|dec|يناير|فبراير|مارس|ابريل|أبريل|مايو|يونيو|يوليو|اغسطس|أغسطس|سبتمبر|اكتوبر|أكتوبر|نوفمبر|ديسمبر|[:/.-]\d)/i;
const priceWords =
  /\b(?:price|priced|cost|costs|fee|fees|pay|total)\b|سعر|ثمن|تمن|بكام|تكلف|التكلفة|المبلغ|الاجمالي|الإجمالي|تدفع|ادفع/i;

export const speaksOfPrice = (text: string) => priceWords.test(plainDigits(text));

export type Figure = {
  kind: 'money' | 'percent';
  value: number;
  /** Every currency the wording could mean. Empty when the sentence names none. */
  currencies: string[];
  excerpt: string;
  at: number;
};

const read = (text: string) => {
  const digits = /[\d.,]+/.exec(text)![0].replaceAll(',', '');
  return Number(digits) * (/[^\d.,\s]/.test(text) ? 1000 : 1);
};
const meant = (text: string) =>
  currencyWords.find(([pattern]) => new RegExp(`^(?:${pattern})$`, 'iu').test(text.trim()))?.[1] ?? [];

/** Every price and percentage in a message, in either language and either set of digits. */
export function figuresIn(original: string): Figure[] {
  const text = plainDigits(original);
  const found: Figure[] = [];
  const taken = (at: number) => found.some((one) => at >= one.at && at < one.at + one.excerpt.length);
  const add = (match: RegExpMatchArray, figure: Pick<Figure, 'kind' | 'value' | 'currencies'>) =>
    found.push({
      ...figure,
      at: match.index!,
      excerpt: original.slice(match.index!, match.index! + match[0].length),
    });
  for (const match of text.matchAll(percent))
    add(match, { kind: 'percent', value: Number(match.groups!.value.replaceAll(',', '')), currencies: [] });
  for (const match of text.matchAll(money)) {
    const { lead, first, second, tail } = match.groups!;
    if (!taken(match.index!))
      add(match, { kind: 'money', value: read(first ?? second), currencies: meant(lead ?? tail) });
  }
  if (priceWords.test(text))
    for (const match of text.matchAll(bare)) {
      const value = read(match[0]);
      if (
        value < 10 ||
        value >= 10_000_000 ||
        taken(match.index!) ||
        units.test(text.slice(match.index! + match[0].length))
      )
        continue;
      add(match, { kind: 'money', value, currencies: [] });
    }
  return found.sort((a, b) => a.at - b.at);
}

export const sameMoney = (figure: Figure, amount: number, currency: string) =>
  figure.kind === 'money' && Math.round(figure.value * 10 ** currencyDigits(currency)) === amount;

const address = /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>().,،]+/gu;
const link = /\b(?:https?:\/\/|www\.)[^\s<>]+/giu;
/** Phone, card and account numbers. A price with thousands separators is shorter or has a currency beside it. */
const long = /(?<![\p{L}\p{N}])\+?\d(?:[ ().-]?\d){6,}(?![\p{L}\p{N}])/gu;
/** Day first, month first or year first, with one separator all through. What looks like part of a longer number is not a date. */
const date =
  /(?<![\p{L}\p{N}]|\d[().\/-]|\d{2,4} \d{2,4} |(?<![\d:])(?:\+\d{0,3}|\(?0\d{0,4}\)?)[ -]?)(?:(\d{4})( ?([-./]) ?)(\d{1,2})\2(\d{1,2})|(\d{1,2})( ?([-./]) ?)(\d{1,2})\7(\d{4}|\d{2}))(?!\p{N}|(?!T\d\d:)\p{L}|[().\/-]\d)/gu;
const isDay = (year: number, month: number, day: number) =>
  month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
/** Stands in for a date while longer numbers are taken out. No keyboard types it. */
const kept = '\uE000';

/** Takes out phone, card and account numbers, and leaves days on a calendar for whoever has to plan with them. */
function hideNumbers(text: string) {
  const dates: string[] = [];
  const marked = text.replaceAll(kept, '').replace(date, (found, ...part) => {
    const [year, , , month, day, first, , , second, end] = part.map(Number);
    const full = year || (end < 100 ? 2000 + end : end);
    const real = year ? isDay(year, month, day) : isDay(full, second, first) || isDay(full, first, second);
    if (!real || full < 1900 || full > 2099) return found;
    dates.push(found);
    return kept;
  });
  return marked.replace(long, '[number]').replaceAll(kept, () => dates.shift()!);
}

/** Whether a text holds an email address, or a phone, card or account number. */
export const namesPerson = (text: string) => {
  const plain = plainDigits(text);
  return plain.search(address) >= 0 || plain.search(long) >= 0;
};

/**
 * Takes out what could identify a person before the text goes to an outside service. Names are swapped only where
 * this business already knows them.
 */
export function redact(text: string, names: { customer: string; staff: string[] }) {
  let safe = hideNumbers(plainDigits(text).replace(address, '[email]').replace(link, '[link]'));
  const swap = (name: string, mark: string) => {
    const parts = [name, ...name.split(/\s+/)].filter(
      (part) => /\p{L}/u.test(part) && (part.length > 2 || /^\p{L}{2}$/u.test(part)),
    );
    for (const part of [...new Set(parts)])
      safe = safe.replace(
        new RegExp(
          `(?<![\\p{L}\\p{N}])${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`,
          // Two letters are often a word as well, and then only the capital tells the name.
          part.length > 2 ? 'giu' : 'gu',
        ),
        mark,
      );
  };
  swap(names.customer, '[customer]');
  for (const name of names.staff) swap(name, '[colleague]');
  return safe;
}

/** Any word or sign for a currency, which a draft may carry only inside a price it was given. */
export const namesMoney = (text: string) =>
  new RegExp(`(?<![\\p{L}])${word}${edge}|[£$€]`, 'iu').test(plainDigits(text));
export const numbersIn = (text: string) => plainDigits(text).match(/\d+(?:[.,]\d+)*/g) ?? [];
