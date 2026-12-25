import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { audit, membership } from './access.ts';
import { controls, readTable, unsafeCell } from './csv.ts';
import { headed } from './custom-fields.ts';
import { scoped } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { currencyDigits, minorUnits } from './money.ts';
import { readPeriod } from './period.ts';
import {
  approvedLink,
  attributeFromCell,
  attributesInUse,
  changedDetails,
  type Details,
  type GivenDetails,
  noDetails,
  ownColumns,
  type ProductAttribute,
  withDetails,
} from './product-attributes.ts';
import { actions } from './workspace.ts';

const fields = ['sku', 'name', 'price'] as const;
const optional = ['stock', 'valid_for', 'link_en', 'link_ar'] as const;
const column = z.string().min(1).max(140);
const mapping = z
  .object({
    sku: column,
    name: column,
    price: column,
    /** Optional, like all below it. A sheet without it leaves every count as it is. */
    stock: column.optional(),
    valid_for: column.optional(),
    link_en: column.optional(),
    link_ar: column.optional(),
    /** The column for each attribute, by its id. */
    attributes: z.record(uuid, column).optional(),
  })
  .strict();
const input = z.object({
  csv: z.string().min(1).max(24_576),
  mapping: mapping.optional(),
});
export const catalogueImportAction = z.discriminatedUnion('action', [
  input.extend({ action: z.literal('preview') }).strict(),
  input
    .extend({
      action: z.literal('commit'),
      revision: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .strict(),
]);

export type CatalogueMapping = z.infer<typeof mapping>;
type Column = Exclude<keyof CatalogueMapping, 'attributes'>;
export type CatalogueIssue = {
  record?: number;
  field?: Column;
  /** The id of an attribute, when its value is what is wrong. */
  attribute?: string;
  code:
    | 'malformed'
    | 'headers'
    | 'mapping'
    | 'empty'
    | 'limit'
    | 'formula'
    | 'value'
    | 'duplicate'
    | 'currency'
    | 'managed';
};
type Product = { sku: string; name: string; amount: number; stock?: number; details: GivenDetails };
type Existing = Omit<Product, 'stock' | 'details'> &
  Details & {
    id: string;
    currency: string;
    active: boolean;
    stock: number | null;
    managed: boolean;
  };
type Change = Product & { change: 'add' | 'update' | 'unchanged' };
export type CataloguePreview =
  | {
      status: 'invalid';
      columns: string[];
      mapping?: CatalogueMapping;
      issues: CatalogueIssue[];
      currency: string;
    }
  | {
      status: 'ready';
      columns: string[];
      mapping: CatalogueMapping;
      rows: Change[];
      currency: string;
      revision: string;
    };

const mark = 'attribute:';
type Found = Column | `${typeof mark}${string}`;
const flat = ({ attributes = {}, ...own }: CatalogueMapping): Partial<Record<Found, string>> => ({
  ...own,
  ...Object.fromEntries(Object.entries(attributes).map(([id, name]) => [mark + id, name])),
});
function grouped(found: Partial<Record<Found, string>> = {}) {
  const entries = Object.entries(found);
  const own = entries.filter(([field]) => !field.startsWith(mark));
  const rest = entries.flatMap(([field, name]) =>
    field.startsWith(mark) ? [[field.slice(mark.length), name]] : [],
  );
  return mapping.safeParse({
    ...Object.fromEntries(own),
    ...(rest.length && { attributes: Object.fromEntries(rest) }),
  }).data;
}

/** Reads what a row says about its item. An empty cell says nothing, so whatever the item has stays. */
function detailsIn(
  cells: Partial<Record<Found, string>>,
  attributes: ProductAttribute[],
  refuse: (issue: Omit<CatalogueIssue, 'record'>) => unknown,
): GivenDetails {
  const values: NonNullable<GivenDetails['attributes']> = {};
  for (const attribute of attributes) {
    const text = cells[`${mark}${attribute.id}`];
    if (!text) continue;
    const written = attribute.type === 'text' || attribute.type === 'choice';
    if (written && unsafeCell(text)) refuse({ attribute: attribute.id, code: 'formula' });
    else {
      const value = attributeFromCell(attribute, text);
      if (value === undefined) refuse({ attribute: attribute.id, code: 'value' });
      else values[attribute.id] = value;
    }
  }
  const validFor = cells.valid_for ? readPeriod(cells.valid_for) : undefined;
  if (cells.valid_for && !validFor) refuse({ field: 'valid_for', code: 'value' });
  const links: NonNullable<GivenDetails['links']> = {};
  for (const locale of ['en', 'ar'] as const) {
    const text = cells[`link_${locale}`];
    if (!text) continue;
    if (approvedLink.safeParse(text).success) links[locale] = text;
    else refuse({ field: `link_${locale}`, code: 'value' });
  }
  return {
    ...(Object.keys(values).length && { attributes: values }),
    ...(validFor && { validFor }),
    ...(Object.keys(links).length && { links }),
  };
}

function catalogueRows(
  csv: string,
  selected: CatalogueMapping | undefined,
  currency: string,
  attributes: ProductAttribute[],
) {
  const known = attributes.map(({ id }): Found => `${mark}${id}`);
  const table = readTable<Found | 'currency'>(csv, {
    required: fields,
    optional: [...optional, ...known],
    noticed: ['currency'],
    limit: 100,
    mapping: selected && flat(selected),
    named(heading) {
      const plain = heading.toLowerCase().replace(/[\s-]+/g, '_');
      if (ownColumns.some((name) => name === plain)) return optional.find((name) => name === plain);
      const attribute = headed(attributes, heading);
      return attribute && `${mark}${attribute.id}`;
    },
  });
  const resolved = grouped(table.mapping);
  if (Object.keys(resolved?.attributes ?? {}).some((id) => !attributes.some((one) => one.id === id)))
    throw new ClientError(409, 'fieldChanged');
  const issues = table.issues as CatalogueIssue[];
  const rows: Product[] = [];
  const digits = currencyDigits(currency);
  const seen = new Set<string>();
  for (const { record, cells } of table.rows) {
    const { sku = '', name = '', price = '', stock: count = '' } = cells;
    const selectedText = { sku, name };
    if (cells.currency && cells.currency.toUpperCase() !== currency)
      issues.push({ record, code: 'currency' });
    for (const field of ['sku', 'name'] as const) {
      if (unsafeCell(selectedText[field])) issues.push({ record, field, code: 'formula' });
      else if (controls.test(selectedText[field])) issues.push({ record, field, code: 'value' });
    }
    if (sku && seen.has(sku)) issues.push({ record, field: 'sku', code: 'duplicate' });
    seen.add(sku);
    const amount = minorUnits(price, digits) ?? NaN;
    const parsed = actions.safeParse({ action: 'product', sku, name, amount });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] === 'amount' ? 'price' : issue.path[0];
        if (field === 'sku' || field === 'name' || field === 'price')
          issues.push({ record, field, code: 'value' });
      }
    }
    // An empty cell says nothing about stock, so it must not turn into a count of zero.
    if (count && !/^\d{1,9}$/.test(count)) issues.push({ record, field: 'stock', code: 'value' });
    const details = detailsIn(cells, attributes, (issue) => issues.push({ record, ...issue }));
    rows.push({ sku, name, amount, ...(count && { stock: Number(count) }), details });
  }
  return { columns: table.columns, mapping: resolved, rows, issues };
}

type Committed = { status: 'committed'; changed: number };

export async function importCatalogue(
  actor: string,
  workspace: string,
  request: z.infer<typeof catalogueImportAction>,
): Promise<CataloguePreview | Committed> {
  const tenant = uuid.parse(workspace).toLowerCase();
  return scoped(
    actor,
    tenant,
    async (tx) => {
      const { role, currency } = await membership(tx, tenant, actor);
      if (role !== 'owner') throw new ClientError(403, 'denied');
      if (Buffer.byteLength(request.csv, 'utf8') > 24_576) throw new ClientError(413, 'tooLarge');
      const commit = request.action === 'commit';
      const attributes = await attributesInUse(tx, commit);
      const parsed = catalogueRows(request.csv, request.mapping, currency, attributes);
      const refused = (issues: CatalogueIssue[]): CataloguePreview => ({
        status: 'invalid',
        columns: parsed.columns,
        mapping: parsed.mapping,
        issues,
        currency,
      });
      if (parsed.issues.length || !parsed.mapping) return refused(parsed.issues);

      const { rows: existing } = await tx.query<Existing>(
        `select id,sku,name,amount,currency,active,stock,source_id is not null and active managed,
          attributes,valid_for,link_en,link_ar from products where workspace_id=$1 and sku=any($2::text[])
        order by sku ${commit ? 'for update' : ''}`,
        [tenant, parsed.rows.map(({ sku }) => sku)],
      );
      const bySku = new Map(existing.map((product) => [product.sku, product]));
      const managed = parsed.rows.flatMap(({ sku }, index) => (bySku.get(sku)?.managed ? [index + 2] : []));
      if (managed.length)
        return refused(managed.map((record) => ({ record, field: 'sku', code: 'managed' })));
      const merged = parsed.rows.map(({ sku, details }) =>
        withDetails(attributes, bySku.get(sku) ?? noDetails, details, 'id'),
      );
      // A choice that was taken away stays with the items that have it, and no other item can get it.
      const gone = merged.flatMap(({ wrong }, index): CatalogueIssue[] =>
        attributes
          .filter(({ key }) => wrong.includes(key))
          .map(({ id }) => ({ record: index + 2, attribute: id, code: 'value' })),
      );
      if (gone.length) return refused(gone);
      const detailsBySku = new Map(parsed.rows.map(({ sku }, index) => [sku, merged[index].details]));
      const rows = parsed.rows.map((row): Change => {
        const old = bySku.get(row.sku);
        return {
          ...row,
          change: !old
            ? 'add'
            : old.name === row.name &&
                old.amount === row.amount &&
                old.currency === currency &&
                old.active &&
                (row.stock === undefined || row.stock === old.stock) &&
                !changedDetails(old, detailsBySku.get(row.sku)!).length
              ? 'unchanged'
              : 'update',
        };
      });
      const revision = createHash('sha256')
        .update(JSON.stringify([tenant, actor, currency, request.csv, parsed.mapping, parsed.rows, existing]))
        .digest('hex');
      if (!commit)
        return {
          status: 'ready',
          columns: parsed.columns,
          mapping: parsed.mapping,
          rows,
          currency,
          revision,
        };

      const changes = rows.filter(({ change }) => change !== 'unchanged');
      if (changes.length && request.revision !== revision) throw new ClientError(409, 'catalogueChanged');
      for (const row of changes.sort((left, right) => left.sku.localeCompare(right.sku))) {
        const { attributes: values, valid_for, link_en, link_ar } = detailsBySku.get(row.sku)!;
        const said = [JSON.stringify(values), valid_for, link_en, link_ar];
        const result =
          row.change === 'add'
            ? await tx.query(
                `insert into products (workspace_id,id,sku,name,amount,currency,stock,attributes,valid_for,link_en,link_ar)
            values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11) on conflict (workspace_id,sku) do nothing returning id`,
                [tenant, randomUUID(), row.sku, row.name, row.amount, currency, row.stock ?? null, ...said],
              )
            : await tx.query(
                `update products set name=$3,amount=$4,currency=$5,stock=coalesce($6,stock),active=true,source_id=null,
              attributes=$7::jsonb,valid_for=$8,link_en=$9,link_ar=$10,updated_at=now() where workspace_id=$1 and sku=$2 returning id`,
                [tenant, row.sku, row.name, row.amount, currency, row.stock ?? null, ...said],
              );
        if (!result.rows.length) throw new ClientError(409, 'catalogueChanged');
        const moved = row.stock === undefined ? 0 : row.stock - (bySku.get(row.sku)?.stock ?? 0);
        if (moved)
          await tx.query(
            "insert into stock_moves (workspace_id,product_id,change,reason,actor) values ($1,$2,$3,'counted',$4)",
            [tenant, (result.rows[0] as { id: string }).id, moved, actor],
          );
      }
      if (changes.length) await audit(tx, tenant, actor, 'catalogue.csv_import', revision);
      return { status: 'committed', changed: changes.length };
    },
    'catalogue.import',
  );
}
