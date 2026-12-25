import { plainWords } from './ai/text.ts';
import type { CustomField, FieldOption, FieldValue } from './custom-fields.ts';
import { lastDay, periodText, unlimited } from './period.ts';
import type { AttributeValue, ProductAttribute } from './product-attributes.ts';

export type Item = {
  product: string;
  /** Why it cannot be sold now, such as `outOfStock`. */
  blocked: string | null;
  /** By the id of the attribute. */
  attributes: Record<string, AttributeValue>;
  /** How long it lasts, as `P3M` or `unlimited`. */
  valid_for: string | null;
};
export type Reason = {
  /** The id of an attribute, or `validFor` or `blocked`. */
  about: string;
  result: 'fits' | 'differs' | 'itemUnknown' | 'customerUnknown';
  /** False when it only puts one item before another. */
  matters: boolean;
  /** What the item has. For `validFor` its last day if it were bought today, for `blocked` the reason. */
  item: AttributeValue;
  customer: FieldValue;
  /** The customer field it was compared with. */
  field: string | null;
};
export type Verdict = { product: string; reasons: Reason[] };
export type Advice = {
  /** The best match first. */
  suits: Verdict[];
  /** Nothing speaks against it, but the item or the customer leaves something open. */
  unsure: Verdict[];
  ruledOut: Verdict[];
  /** Customer fields worth asking for, in the order of the business. */
  ask: string[];
  /** Attributes that matter, are matched with nothing and set apart the items that are left. */
  differences: string[];
};
type Known = {
  attributes: ProductAttribute[];
  fields: CustomField[];
  /** What the customer's fields hold, by id. */
  known: Record<string, FieldValue>;
  /** The date field that what they buy has to last until. */
  until: string | null;
  /** The calendar day in the business's own time zone. */
  today: string;
};

/** What an item says about itself, in one language. Days stay as they are kept, year first. */
export const factsOf = (
  attributes: ProductAttribute[],
  held: Record<string, AttributeValue>,
  locale: 'en' | 'ar',
) =>
  attributes.flatMap((attribute) => {
    const value = held[attribute.id] ?? null;
    if (value === null) return [];
    const words = [value]
      .flat()
      .map((one) => attribute.options.find((option) => option.value === one)?.[locale] ?? String(one));
    return [{ attribute, name: attribute[locale], text: words.join(locale === 'ar' ? '، ' : ', ') }];
  });
export const lastsText = (period: string, locale: 'en' | 'ar') =>
  period === unlimited
    ? { en: 'no end date', ar: 'بلا تاريخ انتهاء' }[locale]
    : periodText(period, locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');

const names = (words: (string | undefined)[]) => words.filter((word) => word !== undefined).map(plainWords);
const labels = (option: FieldOption | undefined) => names([option?.en, option?.ar]);
const share = (some: string[], others: string[]) => some.some((word) => others.includes(word));

/**
 * The choice in another list that means the same as this one. The name it was first given decides only when no name
 * of today does, and when no other choice of its own list goes by that name now.
 */
export const counterpart = (option: FieldOption, own: FieldOption[], others: FieldOption[]) =>
  others.find((other) => share(labels(option), labels(other))) ??
  others.find(
    (other) =>
      plainWords(other.value) === plainWords(option.value) &&
      !own.some((one) => share(labels(one), labels(other))),
  );

function sameWords(attribute: ProductAttribute, has: string, field: CustomField, wants: string) {
  const mine = attribute.options.find(({ value }) => value === has);
  const theirs = field.options.find(({ value }) => value === wants);
  if (mine && theirs) return counterpart(mine, attribute.options, field.options)?.value === theirs.value;
  return share(mine ? labels(mine) : names([has]), theirs ? labels(theirs) : names([wants]));
}

function agrees(
  attribute: ProductAttribute,
  has: string | number | string[],
  field: CustomField,
  wants: string | number,
) {
  if (attribute.type === 'text' || attribute.type === 'choice')
    return [has].flat().some((one) => sameWords(attribute, String(one), field, String(wants)));
  // Days are written year first, so they compare like numbers.
  if (attribute.rule === 'at_least') return has >= wants;
  return attribute.rule === 'at_most' ? has <= wants : has === wants;
}

function compare(item: Item, { attributes, fields, known, until, today }: Known): Reason[] {
  const reasons: Reason[] = item.blocked
    ? [
        {
          about: 'blocked',
          result: 'differs',
          matters: true,
          item: item.blocked,
          customer: null,
          field: null,
        },
      ]
    : [];
  for (const attribute of attributes) {
    const field = fields.find(({ id }) => id === attribute.field);
    if (!field) continue;
    const has = item.attributes[attribute.id] ?? null;
    const wants = known[field.id] ?? null;
    reasons.push({
      about: attribute.id,
      result:
        has === null
          ? 'itemUnknown'
          : wants === null
            ? 'customerUnknown'
            : agrees(attribute, has, field, wants)
              ? 'fits'
              : 'differs',
      ...{ matters: attribute.matters, item: has, customer: wants, field: field.id },
    });
  }
  const lasting = fields.find(({ id }) => id === until);
  if (lasting) {
    const day = known[lasting.id] ?? null;
    const last = item.valid_for && lastDay(today, item.valid_for);
    reasons.push({
      about: 'validFor',
      result: !item.valid_for
        ? 'itemUnknown'
        : last === null
          ? 'fits'
          : // A day that has passed belongs to something that is over.
            day === null || String(day) < today
            ? 'customerUnknown'
            : last! >= String(day)
              ? 'fits'
              : 'differs',
      ...{ matters: true, item: last || null, customer: day, field: lasting.id },
    });
  }
  return reasons;
}

/**
 * Says which items suit a customer, which facts are missing, and why. It only compares what the business wrote down
 * about its items with what it knows about the customer, so the same facts always give the same answer.
 */
export function recommend(items: Item[], about: Known): Advice {
  const judged = items.map((item) => ({ product: item.product, reasons: compare(item, about) }));
  const has = ({ reasons }: Verdict, ...results: Reason['result'][]) =>
    reasons.some(({ matters, result }) => matters && results.includes(result));
  const extras = ({ reasons }: Verdict) =>
    reasons.filter(({ matters, result }) => !matters && result === 'fits').length;
  const best = (rows: Verdict[]) => rows.sort((one, other) => extras(other) - extras(one));
  const ruledOut = judged.filter((row) => has(row, 'differs'));
  const left = judged.filter((row) => !ruledOut.includes(row));
  const unsure = left.filter((row) => has(row, 'itemUnknown', 'customerUnknown'));
  const suits = left.filter((row) => !unsure.includes(row));
  const wanted = new Set(
    unsure.flatMap(({ reasons }) =>
      reasons
        .filter(({ matters, result }) => matters && result === 'customerUnknown')
        .map(({ field }) => field),
    ),
  );
  const compared = suits.length ? suits : left;
  const held = (id: string) =>
    new Set(
      compared.map(({ product }) =>
        JSON.stringify(items.find((item) => item.product === product)!.attributes[id] ?? null),
      ),
    );
  return {
    suits: best(suits),
    unsure: best(unsure),
    ruledOut,
    ask: about.fields.map(({ id }) => id).filter((id) => wanted.has(id)),
    differences: about.attributes
      .filter(({ id, matters, field }) => matters && !field && held(id).size > 1)
      .map(({ id }) => id),
  };
}
