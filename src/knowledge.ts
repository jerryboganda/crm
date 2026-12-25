import { z } from 'zod';
import type { Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';

/** What answers, links and pictures share: a source, a language, dates, an approver and a version for each change. */
export type Approved = {
  id: string;
  version: number;
  language: 'en' | 'ar' | 'both';
  /** Null when the person who approved it wrote it. */
  source: string | null;
  valid_from: string;
  valid_until: string | null;
  /** Set for a version whose successor has been approved and starts at that moment. */
  retired_at: string | null;
  approved_at: string;
  approved_by: string;
};

export const printable = (value: string) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
export const words = (most: number) => z.string().trim().min(1).max(most).refine(printable);
const moment = z.iso.datetime({ offset: true }).nullable().default(null);
export const approval = {
  /** Left out, the words themselves show it. */
  language: z.enum(['en', 'ar', 'both']).optional(),
  source: words(200).nullable().default(null),
  /** Null starts now. */
  validFrom: moment,
  validUntil: moment,
};

const tables = {
  approved_answers: 'answer_id',
  approved_links: 'link_id',
  media_assets: 'asset_id',
} as const;
type Table = keyof typeof tables;

export const approvedFields = (row: string, member: string) =>
  `${row}.id,${row}.version,${row}.language,${row}.source,${row}.valid_from,${row}.valid_until,${row}.retired_at,${row}.approved_at,${member}.name approved_by`;

/** The newest version of everything, and the present one beside it when the newest has still to begin. */
export const listed = (row: string) => `(${row}.retired_at is null or ${row}.retired_at>clock_timestamp())`;

/** True for the version of `row` that counts at one moment. A later one that has not begun does not hide it. */
export const inForce = (row: string, at = 'clock_timestamp()') =>
  `${row}.approved_at<=${at} and ${row}.valid_from<=${at} and (${row}.retired_at is null or ${row}.retired_at>${at})
   and (${row}.valid_until is null or ${row}.valid_until>${at})`;

export function writtenIn(text: string): Approved['language'] {
  if (!/[\u0621-\u064a]/.test(text)) return 'en';
  return /[A-Za-z]/.test(text) ? 'both' : 'ar';
}

/** One change at a time in each list, so two people cannot both write the next version. */
export const takeTurn = (tx: Transaction, workspace: string) =>
  tx.query('select pg_advisory_xact_lock(hashtextextended($1,230028))', [workspace]);

/**
 * Ends the version in force when the next one begins, and says which number that one gets. A version that starts
 * later leaves the present one in use until then, and takes the place of one that has not begun.
 */
export async function endVersion(tx: Transaction, table: Table, id: string, next: string | null = null) {
  // A dropped version keeps its number, so the next one counts on from the highest.
  const { rows } = await tx.query<{ version: number }>(
    `select max(version) version from ${table} where ${tables[table]}=$1 having bool_or(retired_at is null)`,
    [id],
  );
  if (!rows[0]) throw new ClientError(404, 'missing', { subject: id });
  await tx.query(
    `update ${table} set retired_at=case when valid_from>clock_timestamp() then clock_timestamp()
         else greatest(clock_timestamp(),$2::timestamptz) end
     where ${tables[table]}=$1 and (retired_at is null or retired_at>clock_timestamp())`,
    [id, next],
  );
  return rows[0].version + 1;
}

/**
 * Takes the newest version out of use. One that has not begun is only dropped, so the version before it, which would
 * have ended then, stays.
 */
export async function retire(tx: Transaction, table: Table, id: string) {
  const { rows: dropped } = await tx.query(
    `update ${table} set retired_at=clock_timestamp()
     where ${tables[table]}=$1 and retired_at is null and valid_from>clock_timestamp() returning id`,
    [id],
  );
  if (!dropped.length) return void (await endVersion(tx, table, id));
  await tx.query(
    `update ${table} set retired_at=null where ${tables[table]}=$1 and retired_at>clock_timestamp()`,
    [id],
  );
}

export async function requireSpace(tx: Transaction, table: Table, most: number, code: string) {
  const { rows } = await tx.query<{ count: number }>(
    `select count(*)::int count from ${table} where retired_at is null`,
  );
  if (rows[0].count >= most) throw new ClientError(409, code);
}

export function requireOrder({
  validFrom,
  validUntil,
}: {
  validFrom: string | null;
  validUntil: string | null;
}) {
  if (validFrom && validUntil && Date.parse(validFrom) >= Date.parse(validUntil))
    throw new ClientError(400, 'datesCrossed');
}

export async function requireProducts(tx: Transaction, wanted: string[]) {
  const { rows } = await tx.query<{ id: string }>('select id from products where id=any($1::uuid[])', [
    wanted,
  ]);
  const gone = wanted.find((id) => !rows.some((row) => row.id === id));
  if (gone) throw new ClientError(404, 'missing', { subject: gone });
}

export const productField = uuid.nullable().default(null);
export const pictureKey = (workspace: string, file: string) => `${workspace}/library-${file}`;
