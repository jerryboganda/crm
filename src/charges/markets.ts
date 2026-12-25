import type { Language } from '../outreach-text.ts';

export const categories = ['marketing', 'utility', 'authentication', 'service'] as const;
export type Category = (typeof categories)[number];
/** `unknown` is a delivered message whose kind nobody reported, so nobody can price it. */
export type CountedCategory = Category | 'unknown';

/**
 * How WhatsApp groups the countries it gives no price of their own. A price for a group reaches these countries only,
 * and a country named in no group falls to the price for everywhere else.
 */
export const regions = {
  northamerica: ['US', 'CA'],
  latinamerica: 'BO CR DO EC GT HN HT JM NI PA PR PY SV UY VE'.split(' '),
  westeurope: 'AT BE CH DK FI IE NO PT SE'.split(' '),
  easteurope: 'AL AM AZ BG BY CZ EE GE GR HR LT LV MD MK RS SI SK'.split(' '),
  middleeast: 'BH JO LB YE'.split(' '),
  africa:
    'AO BF BI BJ BW CD CG CI CM DZ ER ET GA GH GM GN GW KE LR LS LY MG ML MR MW MZ NA NE RW SD SL SN SO SS SZ TD TG TN TZ UG ZM ZW'.split(
      ' ',
    ),
  asia: 'AF AU CN JP KH LA MN NZ PG PH TH TJ TM TW UZ VN'.split(' '),
} as const satisfies Record<string, readonly string[]>;
export type Region = keyof typeof regions;
/** Every country that belongs to a group, for the query that finds its price. */
export const regionOf: Record<string, Region> = Object.fromEntries(
  (Object.keys(regions) as Region[]).flatMap((region) => regions[region].map((country) => [country, region])),
);

const names: Record<Region | '*' | 'unknown', Record<Language, string>> = {
  northamerica: { en: 'North America', ar: 'أمريكا الشمالية' },
  latinamerica: { en: 'Rest of Latin America', ar: 'باقي أمريكا اللاتينية' },
  westeurope: { en: 'Rest of Western Europe', ar: 'باقي أوروبا الغربية' },
  easteurope: { en: 'Rest of Central and Eastern Europe', ar: 'باقي أوروبا الوسطى والشرقية' },
  middleeast: { en: 'Rest of the Middle East', ar: 'باقي الشرق الأوسط' },
  africa: { en: 'Rest of Africa', ar: 'باقي أفريقيا' },
  asia: { en: 'Rest of Asia Pacific', ar: 'باقي آسيا والمحيط الهادئ' },
  '*': { en: 'Everywhere else', ar: 'باقي الدول' },
  unknown: { en: 'Country not known', ar: 'دولة غير معروفة' },
};
export const groupMarkets = [...(Object.keys(regions) as Region[]), '*'] as const;

/** Codes that name a group, an outlying test area or nothing at all. */
const notCountries = new Set(['EU', 'EZ', 'QO', 'UN', 'XA', 'XB', 'ZZ']);
const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const shown = new Map<string, Intl.DisplayNames>();
const countryNames = (language: Language) => {
  if (!shown.has(language))
    shown.set(language, new Intl.DisplayNames(language, { type: 'region', fallback: 'none' }));
  return shown.get(language)!;
};
const isCountry = (code: string) => !notCountries.has(code) && !!countryNames('en').of(code);
export const countries = () =>
  letters.flatMap((first) => letters.map((second) => first + second)).filter(isCountry);

export const marketName = (market: string, language: Language) =>
  names[market as Region]?.[language] ?? countryNames(language).of(market) ?? market;

const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/^the |^rest of (the )?|^باقي /u, '')
    .replace(/[^\p{L}\p{N}*]+/gu, ' ')
    .trim();
/** Names that price lists use and the language tables do not. */
const others: Record<string, string> = {
  uae: 'AE',
  uk: 'GB',
  usa: 'US',
  turkey: 'TR',
  'czech republic': 'CZ',
  'hong kong': 'HK',
  'ivory coast': 'CI',
  'viet nam': 'VN',
  other: '*',
  'all other countries': '*',
  'latin america and the caribbean': 'latinamerica',
  'central eastern europe': 'easteurope',
  'eastern europe': 'easteurope',
  apac: 'asia',
  أخرى: '*',
};
let known: Map<string, string> | undefined;
/** The market a sheet means, by its code or its name in either language. */
export function marketFrom(text: string) {
  const value = text.trim();
  if (/^[a-z]{2}$/i.test(value) && isCountry(value.toUpperCase())) return value.toUpperCase();
  known ??= new Map([
    ...countries().flatMap((code) =>
      (['en', 'ar'] as const).map((language) => [plain(marketName(code, language)), code] as const),
    ),
    ...groupMarkets.flatMap((market) => [
      [market, market] as const,
      ...(['en', 'ar'] as const).map((language) => [plain(names[market][language]), market] as const),
    ]),
    ...Object.entries(others).map(([name, market]) => [plain(name), market] as const),
  ]);
  return known.get(plain(value));
}

export const isMarket = (market: string) =>
  (groupMarkets as readonly string[]).includes(market) || (/^[A-Z]{2}$/.test(market) && isCountry(market));

/** The line of a price list or an invoice that a country falls under: its own, then its group's, then the last one. */
export const nearest = (country: string | null, has: (market: string) => boolean) =>
  [country, country && regionOf[country], '*'].find((market): market is string => !!market && has(market));

const western = (text: string) =>
  text
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace('٫', '.')
    .replaceAll('٬', ',');
const millionths = 1_000_000;
/** Reads a price of one message as people write it, in millionths of the currency. Zero is a price too. */
export function microsFrom(text: string) {
  const match = western(text).match(/^(\d{1,9})(?:\.(\d{1,12}))?$/);
  if (!match) return;
  const decimals = (match[2] ?? '').replace(/0+$/, '');
  if (decimals.length > 6) return;
  return Number(match[1]) * millionths + Number(decimals.padEnd(6, '0'));
}

/** A number on an invoice, where a comma may only stand between thousands. Anything else could mean another amount. */
/** The most one line of an invoice may hold. */
export const mostMessages = 1_000_000_000;
export const mostAmount = 1_000_000_000 * millionths;
const figure = /^(?:\d{1,12}|\d{1,3}(?:,\d{3}){1,3})(?:\.\d{1,12})?$/;
export function amountFrom(text: string) {
  const value = western(text)
    .replace(/^(?:US\$|[A-Z]{3}|[$€£])\s*|\s*(?:[A-Z]{3}|[$€£])$/g, '')
    .trim();
  if (!figure.test(value)) return;
  const amount = Math.round(Number(value.replaceAll(',', '')) * millionths);
  return amount <= mostAmount ? amount : undefined;
}
export function quantityFrom(text: string) {
  const value = western(text);
  const quantity = Number(value.replaceAll(',', ''));
  return figure.test(value) && Number.isInteger(quantity) && quantity <= mostMessages ? quantity : undefined;
}

/** The kind of message an invoice line names. Providers add words such as "lite" or "international" behind it. */
const kinds: [string, Category][] = [
  ['marketing', 'marketing'],
  ['utility', 'utility'],
  ['auth', 'authentication'],
  ['service', 'service'],
  ['repl', 'service'],
  ['تسويق', 'marketing'],
  ['خدمات', 'utility'],
  ['خدم', 'service'],
  ['تحقق', 'authentication'],
  ['مصادق', 'authentication'],
  ['رد', 'service'],
];
export function categoryFrom(text: string) {
  const value = plain(text).replace(/^ال/u, '');
  return kinds.find(([name]) => value.startsWith(name))?.[1];
}
