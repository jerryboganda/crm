import { parse } from 'csv-parse/sync';

export const unsafeCell = (value: string) => /^[=+\-@]/u.test(value.normalize('NFKC').trimStart());
export const controls = /[\u0000-\u001f\u007f]/u;
/** What stands between the parts of one cell, in the files this app writes and in those people make. */
export const separators = /\s+\/\s+|\s*[,،]\s*/;

export type TableIssue<Field extends string> = {
  record?: number;
  field?: Field;
  code: 'malformed' | 'headers' | 'mapping' | 'empty' | 'limit';
};
type Table<Field extends string> = {
  columns: string[];
  mapping?: Partial<Record<Field, string>>;
  issues: TableIssue<Field>[];
  /** Trimmed cells by field, with the line number a person sees in their sheet. */
  rows: { record: number; cells: Partial<Record<Field, string>> }[];
};

/** Reads a sheet and finds the column for each field, by its own name unless the person chose another. */
export function readTable<Field extends string>(
  csv: string,
  {
    required,
    optional,
    noticed = [],
    named,
    limit,
    mapping,
  }: {
    required: readonly Field[];
    optional: readonly Field[];
    /** Read by their own name even when the person chose the other columns, so a check cannot be mapped away. */
    noticed?: readonly Field[];
    /** Which field a column is for when it is not called by the field's own name. */
    named?: (column: string) => Field | undefined;
    limit: number;
    mapping?: Partial<Record<Field, string>>;
  },
): Table<Field> {
  const refuse = (code: TableIssue<Field>['code'], columns: string[] = []): Table<Field> => ({
    columns,
    issues: [{ code }],
    rows: [],
    ...(mapping && { mapping }),
  });
  const { text, above } = tableIn(csv);
  let records: string[][];
  try {
    records = parse(text, { bom: true, skip_empty_lines: true, max_record_size: 8192 });
  } catch {
    return refuse('malformed');
  }
  const [header = [], ...data] = records;
  const columns = header.map((value) => value.trim());
  const lowered = columns.map((value) => value.toLowerCase());
  if (
    !columns.length ||
    columns.length > 60 ||
    columns.some((value) => !value || value.length > 140 || controls.test(value)) ||
    new Set(lowered).size !== columns.length
  )
    return refuse('headers');
  const fields = [...required, ...optional];
  const found = columns.flatMap((column, place) => {
    const field = fields.find((one) => one === lowered[place]) ?? named?.(column);
    return field === undefined ? [] : [[field, column] as const];
  });
  // Two columns for one field leave nobody sure which of them counts.
  if (!mapping && new Set(found.map(([field]) => field)).size !== found.length)
    return refuse('mapping', columns);
  const chosen = mapping ?? (Object.fromEntries(found) as Partial<Record<Field, string>>);
  const used = Object.values<string | undefined>(chosen).filter((column) => column !== undefined);
  if (
    required.some((field) => !chosen[field]) ||
    used.some((column) => !columns.includes(column)) ||
    new Set(used).size !== used.length
  )
    return refuse('mapping', columns);
  if (!data.length || data.length > limit)
    return { ...refuse(data.length ? 'limit' : 'empty', columns), mapping: chosen };
  const places = (Object.entries(chosen) as [Field, string | undefined][]).flatMap(([field, column]) =>
    column === undefined ? [] : [[field, columns.indexOf(column)] as const],
  );
  for (const field of noticed)
    if (lowered.includes(field)) places.push([field, lowered.indexOf(field)] as const);
  return {
    columns,
    mapping: chosen,
    issues: [],
    rows: data.map((entry, index) => ({
      record: index + 2 + above,
      cells: Object.fromEntries(places.map(([field, place]) => [field, entry[place].trim()])) as Partial<
        Record<Field, string>
      >,
    })),
  };
}

const risky = '[=+@\\-＝＋＠－]';
const starts = new RegExp(`^[\\s\\uFEFF]*${risky}|^[\\t\\r\\n]`, 'u');
/** Where Excel uses the semicolon between cells, what follows one inside a text starts a cell of its own. */
const within = new RegExp(`([;\\t\\r\\n]\\s*)(?=${risky})`, 'gu');
const quotedStart = new RegExp(`^'(?=[\\s\\uFEFF]*${risky}|[\\t\\r\\n])`, 'u');
const quotedWithin = new RegExp(`([;\\t\\r\\n]\\s*)'(?=${risky})`, 'gu');

/** A name that starts like a formula would run in a spreadsheet, so it is written as plain text. */
export const cell = (value: string | number | null | undefined) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  const text = (starts.test(value) ? `'${value}` : value).replace(within, "$1'");
  return /[",;\t\r\n]/.test(text) || text !== text.trim() ? `"${text.replaceAll('"', '""')}"` : text;
};
/** The text as it was before `cell` put a quote in front of what a spreadsheet would run. */
export const unquoted = (value: string) => value.replace(quotedWithin, '$1').replace(quotedStart, '');
export const csvLine = (values: (string | number | null | undefined)[]) =>
  values.map(cell).join(',') + '\r\n';

/** The first words of a file that says what it holds before its table begins. An empty line ends that part. */
export const aboutThisFile = { en: 'About this file', ar: 'عن هذا الملف' } as const;
/** The table of a file, and how many lines stand above it. */
export function tableIn(csv: string) {
  const text = csv.replace(/^\uFEFF/, '');
  if (!Object.values(aboutThisFile).some((words) => text.startsWith(words) || text.startsWith(`"${words}`)))
    return { text: csv, above: 0 };
  // A spreadsheet that saves the file again fills the empty line with commas.
  const end = /\r?\n[,;]*\r?\n/.exec(text);
  if (!end) return { text: csv, above: 0 };
  const rest = text.slice(end.index + end[0].length);
  return { text: rest, above: text.slice(0, end.index + end[0].length).split('\n').length - 1 };
}
