import { createHash, randomUUID } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import { audit, membership } from './access.ts';
import { scoped } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { currencyDigits, minorUnits } from './money.ts';
import { actions } from './workspace.ts';

const fields = ['sku', 'name', 'price'] as const;
const mapping = z
  .object({
    sku: z.string().min(1).max(140),
    name: z.string().min(1).max(140),
    price: z.string().min(1).max(140),
  })
  .strict();
const input = z.object({ csv: z.string().min(1).max(24_576), mapping: mapping.optional() });
export const catalogueImportAction = z.discriminatedUnion('action', [
  input.extend({ action: z.literal('preview') }).strict(),
  input.extend({ action: z.literal('commit'), revision: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
]);

export type CatalogueMapping = z.infer<typeof mapping>;
export type CatalogueIssue = {
  record?: number;
  field?: keyof CatalogueMapping;
  code:
    'malformed' | 'headers' | 'mapping' | 'empty' | 'limit' | 'formula' | 'value' | 'duplicate' | 'currency';
};
type Product = { sku: string; name: string; amount: number };
type Existing = Product & { id: string; currency: string; active: boolean };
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

const unsafeCell = (value: string) => /^[=+\-@]/u.test(value.normalize('NFKC').trimStart());
const controls = /[\u0000-\u001f\u007f]/u;

function catalogueRows(csv: string, selected: CatalogueMapping | undefined, currency: string) {
  const issues: CatalogueIssue[] = [];
  const rows: Product[] = [];
  let records: string[][];
  try {
    records = parse(csv, { bom: true, skip_empty_lines: true, max_record_size: 8192 });
  } catch {
    return { columns: [], issues: [{ code: 'malformed' }] as CatalogueIssue[], rows };
  }
  const [header = [], ...data] = records;
  const columns = header.map((value) => value.trim());
  const lowered = columns.map((value) => value.toLowerCase());
  if (
    !columns.length ||
    columns.length > 25 ||
    columns.some((value) => !value || value.length > 140 || controls.test(value)) ||
    new Set(lowered).size !== columns.length
  ) {
    return { columns: [], issues: [{ code: 'headers' }] as CatalogueIssue[], rows };
  }
  const automatic = mapping.safeParse(
    Object.fromEntries(fields.map((field) => [field, columns[lowered.indexOf(field)]])),
  );
  const resolved = selected ?? (automatic.success ? automatic.data : undefined);
  if (
    !resolved ||
    fields.some((field) => !columns.includes(resolved[field])) ||
    new Set(Object.values(resolved)).size !== fields.length
  ) {
    return { columns, issues: [{ code: 'mapping' }] as CatalogueIssue[], rows };
  }
  if (!data.length || data.length > 100) {
    return {
      columns,
      mapping: resolved,
      issues: [{ code: data.length ? 'limit' : 'empty' }] as CatalogueIssue[],
      rows,
    };
  }

  const thresholds = fields.map((field) => columns.indexOf(resolved[field]));
  const currencyColumn = lowered.indexOf('currency');
  const digits = currencyDigits(currency);
  const seen = new Set<string>();
  for (const [index, entry] of data.entries()) {
    const record = index + 2;
    const [sku, name, amountText] = thresholds.map((column) => entry[column].trim());
    const selectedText = { sku, name };
    if (currencyColumn !== -1) {
      const sourceCurrency = entry[currencyColumn].trim().toUpperCase();
      if (sourceCurrency && sourceCurrency !== currency) issues.push({ record, code: 'currency' });
    }
    for (const field of ['sku', 'name'] as const) {
      if (unsafeCell(selectedText[field])) issues.push({ record, field, code: 'formula' });
      else if (controls.test(selectedText[field])) issues.push({ record, field, code: 'value' });
    }
    if (sku && seen.has(sku)) issues.push({ record, field: 'sku', code: 'duplicate' });
    seen.add(sku);
    const amount = minorUnits(amountText, digits) ?? NaN;
    const parsed = actions.safeParse({ action: 'product', sku, name, amount });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] === 'amount' ? 'price' : issue.path[0];
        if (field === 'sku' || field === 'name' || field === 'price')
          issues.push({ record, field, code: 'value' });
      }
    }
    rows.push({ sku, name, amount });
  }
  return { columns, mapping: resolved, rows, issues };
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
      const parsed = catalogueRows(request.csv, request.mapping, currency);
      if (parsed.issues.length || !parsed.mapping) {
        return {
          status: 'invalid',
          columns: parsed.columns,
          mapping: parsed.mapping,
          issues: parsed.issues,
          currency,
        };
      }

      const commit = request.action === 'commit';
      const { rows: existing } = await tx.query<Existing>(
        `select id,sku,name,amount,currency,active from products where workspace_id=$1 and sku=any($2::text[])
        order by sku ${commit ? 'for update' : ''}`,
        [tenant, parsed.rows.map(({ sku }) => sku)],
      );
      const bySku = new Map(existing.map((product) => [product.sku, product]));
      const issues: CatalogueIssue[] = [];
      const rows = parsed.rows.map((row, index): Change => {
        const old = bySku.get(row.sku);
        if (old && old.currency !== currency) issues.push({ record: index + 2, code: 'currency' });
        return {
          ...row,
          change: !old ? 'add' : old.name === row.name && old.amount === row.amount ? 'unchanged' : 'update',
        };
      });
      if (issues.length) {
        return { status: 'invalid', columns: parsed.columns, mapping: parsed.mapping, issues, currency };
      }
      const revision = createHash('sha256')
        .update(
          JSON.stringify([
            tenant,
            actor,
            currency,
            request.csv,
            fields.map((key) => parsed.mapping[key]),
            existing,
          ]),
        )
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
        const result =
          row.change === 'add'
            ? await tx.query(
                `insert into products (workspace_id,id,sku,name,amount,currency)
            values ($1,$2,$3,$4,$5,$6) on conflict (workspace_id,sku) do nothing returning id`,
                [tenant, randomUUID(), row.sku, row.name, row.amount, currency],
              )
            : await tx.query(
                `update products set name=$3,amount=$4,updated_at=now()
            where workspace_id=$1 and sku=$2 and currency=$5 returning id`,
                [tenant, row.sku, row.name, row.amount, currency],
              );
        if (!result.rows.length) throw new ClientError(409, 'catalogueChanged');
      }
      if (changes.length) await audit(tx, tenant, actor, 'catalogue.csv_import', revision);
      return { status: 'committed', changed: changes.length };
    },
    'catalogue.import',
  );
}
