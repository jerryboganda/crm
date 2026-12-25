import { expect, test } from '@playwright/test';
import { ar, en } from '../app/language';
import { redact } from '../src/ai/text';
import type { CustomField, FieldValue } from '../src/custom-fields';
import { lastDay, periodText, readPeriod } from '../src/period';
import type { ProductAttribute } from '../src/product-attributes';
import { recommend, type Item } from '../src/recommend';

const choice = (value: string, ar: string) => ({ value, en: value, ar });
const field = (id: string, type: CustomField['type'], options: CustomField['options'] = []): CustomField => ({
  ...{ id, key: id, en: id, ar: id, type, options, required: false },
});
const attribute = (id: string, more: Partial<ProductAttribute>): ProductAttribute => ({
  ...{ id, key: id, en: id, ar: id, type: 'choice', options: [], matters: true, field: null, rule: 'same' },
  ...more,
});
const levels = [choice('Beginner', 'مبتدئ'), choice('Advanced', 'متقدم')];
const fields = [
  field('level', 'choice', levels),
  field('height', 'number'),
  field('trip', 'date'),
  field('city', 'text'),
];
const attributes = [
  attribute('for-level', { options: levels, field: 'level' }),
  attribute('fits-up-to', { type: 'number', field: 'height', rule: 'at_least' }),
  attribute('town', { type: 'text', field: 'city', matters: false }),
  attribute('teacher', { options: [choice('Alone', 'وحدك'), choice('With a teacher', 'مع معلم')] }),
];
const item = (product: string, values: Item['attributes'], more: Partial<Item> = {}): Item => ({
  ...{ product, blocked: null, attributes: values, valid_for: null },
  ...more,
});
const ask = (items: Item[], known: Record<string, FieldValue>, more: object = {}) =>
  recommend(items, { attributes, fields, known, until: null, today: '2027-01-10', ...more });
const products = (rows: { product: string }[]) => rows.map(({ product }) => product);

test('PH-AI9 · an item suits when everything that matters agrees, and each answer says why', () => {
  const full = { level: 'Beginner', height: 172, city: 'Leeds' };
  const found = ask(
    [
      item('small', { 'for-level': ['Beginner'], 'fits-up-to': 160 }),
      item('any level', { 'for-level': ['Beginner', 'Advanced'], 'fits-up-to': 190 }),
      item('racer', { 'for-level': ['Advanced'], 'fits-up-to': 190 }),
      item('sold out', { 'for-level': ['Beginner'], 'fits-up-to': 190 }, { blocked: 'outOfStock' }),
      item('unlabelled', { 'fits-up-to': 172 }),
      item('local', { 'for-level': ['Beginner'], 'fits-up-to': 172, town: ' leeds ' }),
    ],
    full,
  );
  // The one from the customer's own town comes first, although the business listed it later.
  expect(products(found.suits)).toEqual(['local', 'any level']);
  expect(products(found.unsure)).toEqual(['unlabelled']);
  expect(products(found.ruledOut)).toEqual(['small', 'racer', 'sold out']);
  expect(found.ruledOut[0].reasons).toContainEqual({
    ...{ about: 'fits-up-to', result: 'differs', matters: true },
    ...{ item: 160, customer: 172, field: 'height' },
  });
  expect(found.ruledOut[2].reasons[0]).toMatchObject({ about: 'blocked', item: 'outOfStock' });
  expect(found.unsure[0].reasons).toContainEqual(
    expect.objectContaining({ about: 'for-level', result: 'itemUnknown', item: null }),
  );
  expect(found.suits[0].reasons.filter(({ result }) => result === 'fits')).toHaveLength(3);
  expect(found.ask).toEqual([]);
});

test('PH-AI9 · only facts that can still change the answer are asked for, in the order the business gave them', () => {
  const items = [
    item('one', { 'for-level': ['Beginner'], 'fits-up-to': 180, town: 'Leeds' }),
    item('two', { 'for-level': ['Advanced'], 'fits-up-to': 200 }),
  ];
  const first = ask(items, {});
  expect(first.ask).toEqual(['level', 'height']);
  expect(products(first.unsure)).toEqual(['one', 'two']);
  // What only orders the list is never a question.
  expect(first.ask).not.toContain('city');
  expect(ask(items, { height: 175 }).ask).toEqual(['level']);
  expect(ask(items, { level: 'Beginner', height: 175 }).ask).toEqual([]);
  // Nothing on sale depends on the height any more, so nobody is asked for it.
  expect(ask([item('one', { 'for-level': ['Beginner'] })], { level: 'Beginner' }).ask).toEqual([]);
  const gone = items.map((one) => ({ ...one, blocked: 'outOfStock' }));
  expect(ask(gone, {}).ask).toEqual([]);
});

test('PH-AI9 · choices meet by the names people read, whatever they were called at first', () => {
  const renamed = [
    { value: 'Beginner', en: 'New rider', ar: 'راكب جديد' },
    { value: 'Middle', en: 'Beginner', ar: 'مبتدئ' },
  ];
  const now = (options: ProductAttribute['options'], value: string, known: string, from = fields) =>
    recommend([item('one', { 'for-level': [value] })], {
      ...{ attributes: [attribute('for-level', { options, field: 'level' })], fields: from },
      ...{ known: { level: known }, until: null, today: '2027-01-10' },
    });
  // "Beginner" is what the second one is called today, so the first must not pass for it.
  expect(now(renamed, 'Middle', 'Beginner').suits).toHaveLength(1);
  expect(now(renamed, 'Beginner', 'Beginner').ruledOut).toHaveLength(1);
  // One name in either language is enough.
  expect(
    now([{ value: 'x', en: 'Starter', ar: 'مُبتدئ' }], 'x', 'Beginner').suits,
    'the Arabic names agree',
  ).toHaveLength(1);
  // The customer's detail may be plain words where the item has a list.
  const words = [field('level', 'text')];
  expect(now(levels, 'Advanced', 'متقدّم', words).suits).toHaveLength(1);
  expect(now(levels, 'Advanced', 'beginner', words).ruledOut).toHaveLength(1);
});

test('PH-AI9 · numbers and dates may be compared either way', () => {
  const rule = (
    kind: ProductAttribute['rule'],
    type: 'number' | 'date',
    has: FieldValue,
    wants: FieldValue,
  ) =>
    recommend([item('one', { limit: has })], {
      attributes: [attribute('limit', { type, field: 'need', rule: kind })],
      ...{ fields: [field('need', type)], known: { need: wants }, until: null, today: '2027-01-10' },
    }).suits.length;
  expect([rule('same', 'number', 3, 3), rule('same', 'number', 3, 4)]).toEqual([1, 0]);
  expect([rule('at_least', 'number', 9, 10), rule('at_least', 'number', 10, 10)]).toEqual([0, 1]);
  expect([rule('at_most', 'number', 9, 10), rule('at_most', 'number', 11, 10)]).toEqual([1, 0]);
  expect([
    rule('at_most', 'date', '2027-02-14', '2027-02-14'),
    rule('at_most', 'date', '2027-02-15', '2027-02-14'),
  ]).toEqual([1, 0]);
});

test('PH-AI9 · what is bought has to last until the day the customer needs it', () => {
  const items = [
    item('month', {}, { valid_for: 'P1M' }),
    item('season', {}, { valid_for: 'P90D' }),
    item('for good', {}, { valid_for: 'unlimited' }),
    item('unsaid', {}),
  ];
  const lasting = (trip: string | null) =>
    recommend(items, { attributes: [], fields, known: { trip }, until: 'trip', today: '2027-01-31' });
  const spring = lasting('2027-03-15');
  expect(products(spring.suits)).toEqual(['season', 'for good']);
  expect(products(spring.unsure)).toEqual(['unsaid']);
  expect(spring.ruledOut).toEqual([
    {
      product: 'month',
      reasons: [
        {
          ...{ about: 'validFor', result: 'differs', matters: true },
          ...{ item: '2027-02-28', customer: '2027-03-15', field: 'trip' },
        },
      ],
    },
  ]);
  // The last day itself still counts.
  expect(products(lasting('2027-02-28').suits)).toContain('month');
  expect(lasting(null).ask).toEqual(['trip']);
  // A day that is over says nothing about the next one.
  expect(lasting('2027-01-30').ask).toEqual(['trip']);
  expect(products(lasting('2027-01-30').suits)).toEqual(['for good']);
});

test('PH-AI9 · between items that suit, what sets them apart is named', () => {
  const both = { level: 'Beginner', height: 170 };
  const base = { 'for-level': ['Beginner'], 'fits-up-to': 190 };
  const alone = item('alone', { ...base, teacher: ['Alone'] });
  const guided = item('guided', { ...base, teacher: ['With a teacher'] });
  expect(ask([alone, guided], both).differences).toEqual(['teacher']);
  expect(ask([alone, { ...alone, product: 'same' }], both).differences).toEqual([]);
  expect(ask([alone, { ...guided, blocked: 'outOfStock' }], both).differences).toEqual([]);
  // It rules nothing out by itself.
  expect(products(ask([alone, guided], both).suits)).toEqual(['alone', 'guided']);
});

test('PH-AI9 · a matched customer field that is gone counts as no match, and an empty business gets an empty answer', () => {
  const left = recommend([item('one', { 'for-level': ['Beginner'] })], {
    ...{ attributes, fields: [], known: {}, until: 'trip', today: '2027-01-10' },
  });
  expect(left).toMatchObject({ suits: [{ product: 'one', reasons: [] }], ask: [], ruledOut: [], unsure: [] });
  expect(ask([], {})).toEqual({ suits: [], unsure: [], ruledOut: [], ask: [], differences: [] });
});

test('PH-AI9 · a period is read as people write it and ends on a real day', () => {
  for (const [typed, period] of [
    ['P3M', 'P3M'],
    ['3 months', 'P3M'],
    ['90 days', 'P90D'],
    ['1 Year', 'P1Y'],
    ['٦ أشهر', 'P6M'],
    ['أسبوعين', 'P2W'],
    ['سنة', 'P1Y'],
    ['30 يومًا', 'P30D'],
    ['Unlimited', 'unlimited'],
    ['بلا انتهاء', 'unlimited'],
    // As the app itself puts it.
    [en.noEndDate, 'unlimited'],
    [ar.noEndDate, 'unlimited'],
  ])
    expect(readPeriod(typed), typed).toBe(period);
  for (const typed of ['', '3', 'P0M', '0 days', 'soon', '3 months or so', 'P12345D', '-3 days'])
    expect(readPeriod(typed), typed).toBeUndefined();
  expect(lastDay('2027-01-31', 'P1M')).toBe('2027-02-28');
  expect(lastDay('2028-02-29', 'P1Y')).toBe('2029-02-28');
  expect(lastDay('2027-12-20', 'P2W')).toBe('2028-01-03');
  expect(lastDay('2027-01-10', 'unlimited')).toBeNull();
  expect(periodText('P3M', 'en')).toBe('3 months');
  expect(periodText('P1W', 'en')).toBe('1 week');
  expect(periodText('P2W', 'ar')).toContain('أسبوع');
});

test('PH-AI9 · a date a customer writes stays readable, and a phone, card or account number never does', () => {
  const names = { customer: 'Sam Example', staff: [] };
  const clean = (text: string) => redact(text, names);
  for (const kept of [
    'I travel on 2027-02-14',
    'I travel on 14.02.2027, is that enough?',
    '14/02/2027',
    '14-2-2027',
    '02/14/2027',
    '14.02.27 at 9',
    'on 2027-02-14 10:30',
    '2027-02-14T10:30',
    '14 / 02 / 2027',
    'from 14.02.2027 to 20.02.2027',
    '14.02.2027 20.02.2027',
    '14/02/2027 1030',
    'level 350 on 14.02.2027',
    'at 10:00 14.02.2027',
  ])
    expect(clean(kept), kept).toBe(kept);
  expect(clean('السفر يوم ١٤/٠٢/٢٠٢٧')).toBe('السفر يوم 14/02/2027');
  expect(clean('14.02.2027 01012345678')).toBe('14.02.2027 [number]');
  expect(clean('01012345678 14/02/2027')).toBe('[number] 14/02/2027');
  // An area code on its own names nobody.
  for (const gone of [
    '+20 101 234 5678',
    '01012345678',
    '4111 1111 1111 1111',
    '4111-1111-1111-1111',
    '20270214',
    '14022027',
    '12-10-2027-5543',
    '4000-12-10-2027',
    '+20 12-10-2027',
    '(02) 12-10-2027',
    '010 12-10-2027',
    '966 55 12-10-2027',
    '1.12.10.2027',
    '31.02.2027',
    '99-99-2027',
    '12-10-1234',
    '2027-13-40',
  ])
    expect(clean(`my number is ${gone}`), gone).not.toMatch(/\d{3}/);
  // A mark that this step uses itself changes nothing.
  expect(clean('\uE000 14.02.2027')).toBe(' 14.02.2027');
});
