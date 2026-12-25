import { createHash } from 'node:crypto';
import { z } from 'zod';
import { auditAll, membership } from './access.ts';
import { controls, readTable, separators, unsafeCell } from './csv.ts';
import {
  type ContactField,
  type CustomField,
  type FieldChange,
  type FieldValue,
  fieldsInUse,
  fieldsOf,
  ownColumns,
  readValue,
  same,
  writeValues,
} from './custom-fields.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import {
  insertLabels,
  type Label,
  labelsEach,
  labelsNamed,
  labelsOf,
  managesLabels,
  writeLabels,
} from './labels.ts';
import { terms } from './records.ts';
import { isZone } from './zones.ts';

export const importRows = 500;
export const importBytes = 200_000;
const csv = z.string().min(1).max(importBytes);
export const customerImportAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('preview'), csv }),
  z.strictObject({ action: z.literal('commit'), csv, revision: z.string().regex(/^[a-f0-9]{64}$/) }),
]);

/** The first column that is filled in on a row decides which customer it is about. */
const keys = ['customer_id', 'phone', 'email'] as const;
const details = ['name', 'country', 'language', 'time_zone', 'interests'] as const;
type Detail = (typeof details)[number];
const spellings: Record<string, string> = { phones: 'phone', emails: 'email' };

export type ImportIssue = {
  record?: number;
  column?: string;
  code:
    | 'malformed'
    | 'headers'
    | 'mapping'
    | 'empty'
    | 'limit'
    | 'noKey'
    | 'nothing'
    | 'unknown'
    | 'several'
    | 'duplicate'
    | 'formula'
    | 'value'
    | 'label';
};
export type ImportedRow = {
  record: number;
  name: string;
  /** What this row changes, under the heading the file uses. */
  changes: { column: string; to: string }[];
};
export type CustomerPreview =
  | { status: 'invalid'; ignored: string[]; issues: ImportIssue[] }
  | {
      status: 'ready';
      ignored: string[];
      rows: ImportedRow[];
      /** Names of the labels that saving this file would add to the business. */
      labels: string[];
      revision: string;
    };
type Committed = { status: 'committed'; changed: number };

type Held = Record<Detail, string | string[] | null> & {
  id: string;
  updated_at: string;
  fields: ContactField[];
  labels: Label[];
};
const digits = (value: string) => value.replace(/\D/g, '').replace(/^00/, '');
/** The file this app writes puts a quote before text that a spreadsheet would run. */
const unquoted = (value: string) => (/^'(?=\s*[=+@\-＝＋＠－])/.test(value) ? value.slice(1) : value);
/** How this app writes a list in one cell. */
const joined = (value: string | string[] | null) => [value ?? []].flat().join(' / ');
const parts = (value: string) =>
  value
    .split(separators)
    .map((part) => unquoted(part.trim()))
    .filter(Boolean);

function columnsOf(headings: string[], fields: CustomField[]) {
  const mapping: Record<string, string> = {};
  const ignored: string[] = [];
  const twice: string[] = [];
  for (const heading of headings) {
    const plain = heading.toLowerCase().replace(/[\s-]+/g, '_');
    const own = spellings[plain] ?? plain;
    const field = fields.find(
      ({ key, en, ar }) =>
        key === plain || [en, ar].some((name) => name.toLowerCase() === heading.toLowerCase()),
    );
    const target = [...keys, ...details, 'labels'].some((name) => name === own)
      ? own
      : field && `field:${field.id}`;
    if (!target) ignored.push(heading);
    else if (mapping[target]) twice.push(heading);
    else mapping[target] = heading;
  }
  return { mapping, ignored, twice };
}

/** Undefined means that the cell does not fit. */
function detailFrom(column: Detail, text: string): string | string[] | undefined {
  switch (column) {
    case 'name':
      return text.length <= 200 && !controls.test(text) ? text : undefined;
    case 'country':
      return /^[a-z]{2}$/i.test(text) ? text.toUpperCase() : undefined;
    case 'language':
      return /^[a-z]{2,3}$/i.test(text) ? text.toLowerCase() : undefined;
    case 'time_zone': {
      const zone = Intl.supportedValuesOf('timeZone').find((one) => one.toLowerCase() === text.toLowerCase());
      return zone ?? (isZone(text) ? text : undefined);
    }
    default:
      return terms.safeParse(parts(text)).data;
  }
}

/** A sheet holds the names people read, so these come before the value that programs use. */
const choiceOf = ({ options }: CustomField, text: string) =>
  options.find(({ en, ar }) => same(en, text) || same(ar, text)) ??
  options.find(({ value }) => same(value, text));

async function findCustomers(tx: Transaction, rows: { cells: Record<string, string> }[]) {
  const ids = rows.flatMap(({ cells }) =>
    uuid.safeParse(cells.customer_id).success ? [cells.customer_id] : [],
  );
  const phones = rows.flatMap(({ cells }) => (cells.phone ? parts(cells.phone).map(digits) : []));
  const emails = rows.flatMap(({ cells }) => (cells.email ? parts(cells.email.toLowerCase()) : []));
  const { rows: points } = await tx.query<{ contact: string; kind: string; value: string }>(
    `select p.id contact,'customer_id' kind,p.id::text "value" from contacts p where p.erased_at is null and p.id=any($1::uuid[])
     union select i.contact_id,i.kind,case i.kind when 'phone' then regexp_replace(i.value,'\\D','','g') else i.value end
     from contact_identities i join contacts p on (p.workspace_id,p.id)=(i.workspace_id,i.contact_id) where p.erased_at is null
       and ((i.kind='phone' and regexp_replace(i.value,'\\D','','g')=any($2::text[])) or (i.kind='email' and i.value=any($3::text[])))`,
    [ids, phones.filter((value) => value.length >= 5), emails],
  );
  const holders = new Map<string, Set<string>>();
  for (const { contact, kind, value } of points) {
    const place = `${kind}:${value}`;
    holders.set(place, (holders.get(place) ?? new Set()).add(contact));
  }
  return (cells: Record<string, string>) => {
    const key = keys.find((name) => cells[name]);
    if (!key) return [];
    const wanted =
      key === 'customer_id'
        ? [cells[key].toLowerCase()]
        : key === 'phone'
          ? parts(cells[key]).map(digits)
          : parts(cells[key].toLowerCase());
    return [...new Set(wanted.flatMap((value) => [...(holders.get(`${key}:${value}`) ?? [])]))];
  };
}

/** Fills in what the business knows about customers it already talks to. An empty cell changes nothing. */
export function importCustomers(
  actor: string,
  workspace: string,
  request: z.infer<typeof customerImportAction>,
): Promise<CustomerPreview | Committed> {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { role } = await membership(tx, workspace, actor);
      if (role !== 'owner') throw new ClientError(403, 'denied');
      if (Buffer.byteLength(request.csv, 'utf8') > importBytes) throw new ClientError(413, 'tooLarge');
      // Held, so that a choice cannot be taken away between this check and the write.
      await tx.query('select 1 from custom_fields for share');
      const fields = await fieldsInUse(tx);
      const { columns, issues: refused } = readTable<string>(request.csv, {
        required: [],
        optional: [],
        limit: importRows,
      });
      const { mapping, ignored, twice } = columnsOf(columns, fields);
      const issues: ImportIssue[] = [
        ...refused,
        ...twice.map((column) => ({ column, code: 'headers' as const })),
      ];
      if (columns.length && !keys.some((key) => mapping[key])) issues.push({ code: 'noKey' });
      else if (
        columns.length &&
        !Object.keys(mapping).some((name) => !(keys as readonly string[]).includes(name))
      )
        issues.push({ code: 'nothing' });
      if (issues.length) return { status: 'invalid', ignored, issues };

      const table = readTable<string>(request.csv, {
        required: [],
        optional: Object.keys(mapping),
        limit: importRows,
        mapping,
      }).rows.map(({ record, cells }) => ({ record, cells: cells as Record<string, string> }));
      const customersAt = await findCustomers(tx, table);
      const chosen = table.map(({ cells }) => customersAt(cells));
      const { rows: held } = await tx.query<Held>(
        `select p.id,p.name,p.country,p.language,p.time_zone,p.interests,p.updated_at::text updated_at,
           ${labelsOf('p')} labels,${fieldsOf('p')} fields from contacts p where p.id=any($1::uuid[]) order by p.id for update of p`,
        [[...new Set(chosen.flat())]],
      );
      /** What each row asks for, where that is not what the customer has already. */
      const wanted = table.map(({ cells }, index) => {
        const has = held.find(({ id }) => id === chosen[index][0])?.labels ?? [];
        const text = unquoted(cells.labels ?? '');
        return text === joined(has.map(({ name }) => name)) ? [] : parts(text);
      });
      const names = [...new Set(wanted.flat())];
      const { found, fresh } = await labelsNamed(tx, workspace, names, await managesLabels(tx, role));
      const labelAt = new Map(names.map((name, index) => [name, found[index]]));
      const labelled: Parameters<typeof writeLabels>[2] = [];
      const seen = new Set<string>();
      const values: FieldChange[] = [];
      const updates: Record<string, unknown>[] = [];
      const rows: ImportedRow[] = [];
      for (const [index, { record, cells }] of table.entries()) {
        const refuse = (code: ImportIssue['code'], column?: string) => issues.push({ record, column, code });
        const contact = chosen[index].length === 1 && held.find(({ id }) => id === chosen[index][0]);
        if (!contact) {
          refuse(chosen[index].length > 1 ? 'several' : 'unknown');
          continue;
        }
        if (seen.has(contact.id)) refuse('duplicate');
        seen.add(contact.id);
        const changes: ImportedRow['changes'] = [];
        const update: Record<string, unknown> = {};
        for (const column of details) {
          const text = cells[column];
          if (!text || unquoted(text) === joined(contact[column])) continue;
          const to = detailFrom(column, unquoted(text));
          if (column === 'name' && unsafeCell(text)) refuse('formula', mapping[column]);
          else if (to === undefined) refuse('value', mapping[column]);
          else if (JSON.stringify(to) !== JSON.stringify(contact[column])) {
            update[column] = to;
            changes.push({ column: mapping[column], to: Array.isArray(to) ? to.join(' · ') : to });
          }
        }
        const named = [...new Set(wanted[index].map((name) => labelAt.get(name) ?? null))];
        const known = named.filter((label) => label !== null);
        if (known.length < named.length) refuse('label', mapping.labels);
        else if (known.length > labelsEach) refuse('value', mapping.labels);
        else if (
          known.length &&
          (known.length !== contact.labels.length ||
            known.some(({ id }) => !contact.labels.some((label) => label.id === id)))
        ) {
          labelled.push({ contact: contact.id, labels: known.map(({ id }) => id) });
          changes.push({ column: mapping.labels, to: known.map(({ name }) => name).join(' · ') });
        }
        for (const field of contact.fields) {
          const heading = mapping[`field:${field.id}`];
          const text = cells[`field:${field.id}`];
          if (!text) continue;
          const plain = unquoted(text);
          const option = field.type === 'choice' ? choiceOf(field, plain) : undefined;
          const value: FieldValue | undefined =
            field.type === 'choice' ? option?.value : readValue(field, plain);
          if (field.type === 'text' && unsafeCell(text)) refuse('formula', heading);
          else if (value === undefined || (option?.retired && value !== field.value))
            refuse('value', heading);
          else if (value !== null && value !== field.value) {
            values.push({ contact: contact.id, field, value });
            changes.push({ column: heading, to: option?.en ?? String(value) });
          }
        }
        if (!changes.length) continue;
        updates.push({ id: contact.id, ...update });
        rows.push({ record, name: contact.name as string, changes });
      }
      if (issues.length) return { status: 'invalid', ignored, issues: issues.slice(0, 50) };

      const added = fresh.map(({ name }) => name);
      const revision = createHash('sha256')
        .update(JSON.stringify([workspace, actor, request.csv, fields, held, added]))
        .digest('hex');
      if (request.action === 'preview') return { status: 'ready', ignored, rows, labels: added, revision };
      if (rows.length && request.revision !== revision) throw new ClientError(409, 'importChanged');
      await tx.query(
        `update contacts p set name=coalesce(x.name,p.name),country=coalesce(x.country,p.country),language=coalesce(x.language,p.language),
           time_zone=coalesce(x.time_zone,p.time_zone),interests=coalesce(x.interests,p.interests),
           updated_at=clock_timestamp()
         from jsonb_to_recordset($1::jsonb) x(id uuid,name text,country text,language text,time_zone text,interests text[])
         where p.id=x.id`,
        [JSON.stringify(updates)],
      );
      await writeValues(tx, workspace, values);
      await insertLabels(tx, workspace, actor, fresh);
      await writeLabels(tx, workspace, labelled);
      await auditAll(
        tx,
        workspace,
        actor,
        'contact.imported',
        updates.map(({ id }) => ({ subject: id as string, detail: {} })),
      );
      return { status: 'committed', changed: rows.length };
    },
    'contact.import',
  );
}
