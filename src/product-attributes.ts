import { z } from 'zod';
import { audit, leadsAll, membership } from './access.ts';
import {
  choiceOf,
  type CustomField,
  define,
  type Definition,
  definitionAction,
  definitionColumns,
  fieldsInUse,
  optionLimit,
  readValue,
  stamp,
} from './custom-fields.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';

/** How an item's value compares with the customer's. `at_least` asks the item to have as much or more. */
export const rules = ['same', 'at_least', 'at_most'] as const;
export type ProductAttribute = Definition & {
  /** Whether an item may be ruled out because of it. */
  matters: boolean;
  /** The customer field it is matched with, while that field is in use. */
  field: string | null;
  rule: (typeof rules)[number];
};
/** A choice is a list, because one item can suit several. */
export type AttributeValue = string | number | string[] | null;
export type AttributeValues = Record<string, Exclude<AttributeValue, null>>;
/** What an item holds beyond its name, price and stock, as its row keeps it. */
export type Details = {
  attributes: AttributeValues;
  valid_for: string | null;
  link_en: string | null;
  link_ar: string | null;
};
export const detailColumns = 'attributes,valid_for,link_en,link_ar';
export const noDetails: Details = { attributes: {}, valid_for: null, link_en: null, link_ar: null };

/** Columns the catalogue file has of its own, which a field of the business may not take over. */
export const ownColumns = [
  'sku',
  'name',
  'price',
  'stock',
  'currency',
  'valid_for',
  'link_en',
  'link_ar',
] as const;

const settings = { matters: z.boolean(), field: uuid.nullable(), rule: z.enum(rules) };
export const productAttributeAction = z.union([
  definitionAction(settings),
  /** Names the customer date that what they buy has to last until, or none. */
  z.strictObject({ action: z.literal('cover'), field: uuid.nullable() }),
]);

export const period = z.union([z.literal('unlimited'), z.string().regex(/^P[1-9][0-9]{0,3}[DWMY]$/)]);
export const approvedLink = z
  .url({ protocol: /^https$/ })
  .max(500)
  // A space ends a link in a chat. An invisible mark or a name before the address can make it read as another one.
  .regex(/^https:\/\/[^\s\p{Cf}\\/?#@]+(?:[/?#][^\s\p{Cf}\\]*)?$/u);
const attributeValue = z
  .union([z.string().max(500), z.number(), z.string().max(70).array().max(optionLimit)])
  .nullable();
/** What somebody may say about the details of an item. Whatever is left out stays as it is, and null empties it. */
export const detailsInput = {
  attributes: z.record(z.string().max(60), attributeValue).optional(),
  validFor: period.nullable().optional(),
  links: z.strictObject({ en: approvedLink.nullable(), ar: approvedLink.nullable() }).partial().optional(),
};
export type GivenDetails = z.infer<z.ZodObject<typeof detailsInput>>;

const attributeColumns = `${definitionColumns},f.matters,f.rule,(select c.id from custom_fields c
  where (c.workspace_id,c.id)=(f.workspace_id,f.field_id) and c.archived_at is null) field`;

/** `hold` keeps a choice from being taken away between a check and the write that relies on it. */
export const attributesInUse = async (tx: Transaction, hold = false) =>
  (
    await tx.query<ProductAttribute>(
      `select ${attributeColumns} from product_attributes f where f.archived_at is null
       order by f.position,f.id ${hold ? 'for share of f' : ''}`,
    )
  ).rows;

/** The date field that what a customer buys has to last until. */
export const coveredField = async (tx: Transaction) =>
  (await tx.query<{ id: string }>('select id from custom_fields where must_cover and archived_at is null'))
    .rows[0]?.id ?? null;

/** Reads what somebody gave for an attribute. Undefined means that it does not fit. */
export function readAttribute(attribute: Definition, given: unknown): AttributeValue | undefined {
  if (attribute.type !== 'choice') return Array.isArray(given) ? undefined : readValue(attribute, given);
  if (given === null) return null;
  const asked = [given].flat();
  const found = asked.map((one) =>
    typeof one === 'string'
      ? (attribute.options.find(({ value }) => value === one) ?? choiceOf(attribute, one.trim()))
      : undefined,
  );
  if (found.includes(undefined)) return undefined;
  const values = attribute.options.filter((option) => found.includes(option)).map(({ value }) => value);
  return values.length ? values : null;
}

/** The details an item has once somebody gives new ones. `wrong` names the attributes whose value does not fit. */
export function withDetails(
  attributes: ProductAttribute[],
  held: Details,
  given: GivenDetails | { attributes?: Record<string, unknown> },
  by: 'id' | 'key',
) {
  const details: Details = { ...held, attributes: { ...held.attributes } };
  const wrong: string[] = [];
  const unknown: string[] = [];
  for (const [name, asked] of Object.entries(given.attributes ?? {})) {
    const attribute = attributes.find((one) => one[by] === name);
    if (!attribute) {
      unknown.push(name);
      continue;
    }
    const old = held.attributes[attribute.id] ?? null;
    // What it already holds may stay, even where the rules would not take it today.
    const value = JSON.stringify(asked) === JSON.stringify(old) ? old : readAttribute(attribute, asked);
    const retired = attribute.options.some(
      (option) =>
        option.retired &&
        [value].flat().includes(option.value) &&
        !(old as string[] | null)?.includes(option.value),
    );
    if (value === undefined || retired) wrong.push(attribute.key);
    else if (value === null) delete details.attributes[attribute.id];
    else details.attributes[attribute.id] = value;
  }
  if ('validFor' in given && given.validFor !== undefined) details.valid_for = given.validFor;
  if ('links' in given && given.links?.en !== undefined) details.link_en = given.links.en;
  if ('links' in given && given.links?.ar !== undefined) details.link_ar = given.links.ar;
  return { details, wrong, unknown };
}

/**
 * Reads what a website says about one of its items. A part that does not fit is named and leaves what was known, so a
 * wrong detail never takes an item or its price away.
 */
export function siteDetails(
  attributes: ProductAttribute[],
  held: Details,
  item: { attributes?: unknown; validFor?: unknown; links?: unknown },
) {
  let details: Details = { ...held };
  const wrong: string[] = [];
  const sets: string[] = [];
  const parts = (given: unknown, name: string) => {
    if (given === undefined || given === null) return {};
    const read = z.record(z.string(), z.unknown()).safeParse(given);
    if (!read.success) wrong.push(name);
    return read.data ?? {};
  };
  const given = parts(item.attributes, 'attributes');
  const read = withDetails(attributes, details, { attributes: given }, 'key');
  details = read.details;
  wrong.push(...read.wrong);
  sets.push(...attributes.filter(({ key }) => Object.hasOwn(given, key)).map(({ id }) => id));
  const one = (
    name: 'valid_for' | 'link_en' | 'link_ar',
    about: string,
    schema: z.ZodType<string>,
    said: unknown,
  ) => {
    if (said === undefined) return;
    sets.push(name);
    const value = schema.nullable().safeParse(said);
    if (value.success) details[name] = value.data;
    else wrong.push(about);
  };
  one('valid_for', 'validFor', period, item.validFor);
  const links = parts(item.links, 'links');
  one('link_en', 'links.en', approvedLink, links.en);
  one('link_ar', 'links.ar', approvedLink, links.ar);
  return { details, wrong, sets };
}

/** Reads a cell of a sheet, which can name several choices with a slash or a comma between them. */
export function attributeFromCell(attribute: Definition, text: string): AttributeValue | undefined {
  if (attribute.type !== 'choice') return readValue(attribute, text);
  const whole = choiceOf(attribute, text);
  const found = whole ? [whole] : text.split(/[/,،;]/).map((part) => choiceOf(attribute, part.trim()));
  if (found.includes(undefined)) return undefined;
  return attribute.options.filter((option) => found.includes(option)).map(({ value }) => value);
}

/** The details without the values of attributes that are in the archive. */
export const inUse = <Item extends Details>(attributes: ProductAttribute[], item: Item): Item => ({
  ...item,
  attributes: Object.fromEntries(
    Object.entries(item.attributes).filter(([id]) => attributes.some((one) => one.id === id)),
  ),
});

/** Which details differ, named as `site_sets` names them. */
export const changedDetails = (one: Details, other: Details) => [
  ...[...new Set([...Object.keys(one.attributes), ...Object.keys(other.attributes)])].filter(
    (id) => JSON.stringify(one.attributes[id]) !== JSON.stringify(other.attributes[id]),
  ),
  ...(['valid_for', 'link_en', 'link_ar'] as const).filter((name) => one[name] !== other[name]),
];

/** Reads what a form gave. An attribute that was archived while it stood open has nowhere to show, so it is left alone. */
export async function detailsFromForm(tx: Transaction, held: Details, given: GivenDetails) {
  const { details, wrong } = withDetails(await attributesInUse(tx, true), held, given, 'id');
  if (wrong.length) throw new ClientError(400, 'fieldValue');
  return details;
}

export const detailsAction = z.strictObject({
  action: z.literal('product-details'),
  product: uuid,
  ...detailsInput,
});
/** Fills in what an item is like. An item from the website keeps what the website says about it. */
export async function saveDetails(
  tx: Transaction,
  workspace: string,
  actor: string,
  { product, attributes, validFor, links }: z.infer<typeof detailsAction>,
) {
  const { rows } = await tx.query<Details & { locked: string[] }>(
    `select ${detailColumns},case when source_id is null then '{}' else site_sets end locked
     from products where id=$1 and active for update`,
    [product],
  );
  if (!rows[0]) throw new ClientError(404, 'missing', { subject: product });
  const { locked, ...held } = rows[0];
  const details = await detailsFromForm(tx, held, { attributes, validFor, links });
  const changed = changedDetails(held, details);
  if (changed.some((name) => locked.includes(name))) throw new ClientError(409, 'managedOnSite');
  if (!changed.length) return;
  await tx.query(
    'update products set attributes=$2::jsonb,valid_for=$3,link_en=$4,link_ar=$5,updated_at=now() where id=$1',
    [product, JSON.stringify(details.attributes), details.valid_for, details.link_en, details.link_ar],
  );
  await audit(tx, workspace, actor, 'product', product);
}

export type AttributeRow = ProductAttribute & {
  archived: boolean;
  revision: string;
  /** How many items on sale say something about it. */
  used: number;
};
export type ProductAttributes = {
  rows: AttributeRow[];
  /** The customer fields an attribute may be matched with. Empty for those who may not change anything. */
  fields: CustomField[];
  /** The customer date that what they buy has to last until. */
  cover: string | null;
  mayEdit: boolean;
};

const alike = (one: Definition['type'], other: Definition['type']) => {
  const words = ['text', 'choice'];
  return one === other || (words.includes(one) && words.includes(other));
};

async function requireMatch(
  tx: Transaction,
  { id, type, field, rule }: { id?: string; type?: Definition['type']; field: string | null; rule: string },
) {
  if (rule !== 'same' && !field) throw new ClientError(400, 'invalid');
  if (!field) return;
  const own =
    type ??
    (await tx.query<Pick<Definition, 'type'>>('select type from product_attributes where id=$1', [id]))
      .rows[0]?.type;
  // One that does not exist is refused by the change itself.
  if (!own) return;
  const other = (await fieldsInUse(tx)).find((one) => one.id === field);
  if (!other) throw new ClientError(409, 'fieldChanged');
  if (!alike(own, other.type) || (rule !== 'same' && !['number', 'date'].includes(own)))
    throw new ClientError(400, 'invalid');
}

async function setCover(tx: Transaction, workspace: string, actor: string, field: string | null) {
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1,480048))', [workspace]);
  const before = await coveredField(tx);
  if (before === field) return;
  const dates = (await fieldsInUse(tx)).filter(({ type }) => type === 'date');
  if (field && !dates.some(({ id }) => id === field)) throw new ClientError(409, 'fieldChanged');
  await tx.query('update custom_fields set must_cover=false where must_cover');
  if (field) await tx.query('update custom_fields set must_cover=true where id=$1', [field]);
  await audit(tx, workspace, actor, 'attribute.cover', field ?? workspace, {
    before: { field: before },
    after: { field },
  });
}

/** What the business says about its items, with the change just made to it. Everyone who sees the catalogue may read. */
export function productAttributes(
  actor: string,
  workspace: string,
  action?: z.infer<typeof productAttributeAction>,
) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx): Promise<ProductAttributes> => {
      const member = await membership(tx, workspace, actor);
      const mayEdit = leadsAll(member);
      if (action) {
        if (!mayEdit) throw new ClientError(403, 'denied');
        if (action.action === 'cover') await setCover(tx, workspace, actor, action.field);
        else {
          if (action.action === 'create' || action.action === 'change') await requireMatch(tx, action);
          await define(tx, workspace, actor, action, {
            ...{ table: 'product_attributes', log: 'attribute', own: ownColumns },
            settings: { matters: 'matters', field: 'field_id', rule: 'rule' },
            held: `select distinct x.value from products p cross join lateral jsonb_array_elements_text(
              case jsonb_typeof(p.attributes->($1::uuid)::text) when 'array' then p.attributes->($1::uuid)::text else '[]' end) x`,
          });
        }
      }
      const { rows } = await tx.query<AttributeRow>(
        `select ${attributeColumns},f.archived_at is not null archived,${stamp} revision,
           (select count(*)::int from products p where p.active and p.attributes ? f.id::text) used
         from product_attributes f order by f.position,f.id`,
      );
      return {
        rows,
        fields: mayEdit ? await fieldsInUse(tx) : [],
        cover: await coveredField(tx),
        mayEdit,
      };
    },
    action ? `attribute.${action.action}` : 'attribute.view',
  );
}
