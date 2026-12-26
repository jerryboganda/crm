import type { Transaction } from './migrations.ts';

/** What a backup says it holds. A copy that comes back with other numbers is not the backup it claims to be. */
export type Counts = Record<string, number>;
export type BackupList = {
  stamp: string;
  /** One entry for each dump, counted at the very moment that the dump shows. */
  dumps: Record<string, Counts>;
  files: { name: string; bytes: number }[];
};

const tables = {
  'crm.dump': {
    messages: 'messages',
    conversations: 'conversations',
    customers: 'contacts',
    orders: 'orders',
    payments: `merchant_events where payload->>'event'='payment'`,
    refunds: 'refunds',
    'payments by hand': 'manual_payments',
  },
  'chat.dump': { messages: 'messages', conversations: 'conversations', customers: 'contacts' },
} as const;
export type Dump = keyof typeof tables;

/** One statement whose only answer is the numbers as JSON, so `psql` can ask it as well. */
export const countsQuery = (dump: Dump) =>
  `select json_build_object(${Object.entries(tables[dump])
    .map(([name, from]) => `'${name}',(select count(*) from ${from})`)
    .join(',')})::text counts`;

/** In words, each number that differs. Empty means that the copy holds what the list says. */
export function differences(listed: Counts, found: Counts) {
  return [...new Set([...Object.keys(listed), ...Object.keys(found)])]
    .filter((name) => listed[name] !== found[name])
    .map(
      (name) => `${name}: ${listed[name] ?? 'not listed'} in the list, ${found[name] ?? 'none'} came back`,
    );
}

/**
 * Counts and lets `dump` run on one unchanging view of the database, however much arrives meanwhile. `pg_dump` joins
 * that view by its name.
 */
export async function countedWith(
  tx: Transaction,
  name: Dump,
  dump: (snapshot: string) => Promise<unknown>,
): Promise<Counts> {
  await tx.exec('set transaction isolation level repeatable read, read only');
  // The dump of a full database takes as long as it takes, and this connection only waits for it.
  await tx.exec('set local statement_timeout=0');
  await tx.exec('set local idle_in_transaction_session_timeout=0');
  // A login that may see one business only would count nothing and call it right.
  await tx.exec('set local row_security=off');
  const { rows } = await tx.query<{ snapshot: string }>('select pg_export_snapshot() snapshot');
  const { rows: counted } = await tx.query<{ counts: string }>(countsQuery(name));
  await dump(rows[0].snapshot);
  return JSON.parse(counted[0].counts);
}

/** What is wrong with the newest copy where it was put: a file that is not there, or that has another size. */
export function missingFrom(list: Pick<BackupList, 'files'>, found: { Name: string; Size: number }[]) {
  return list.files
    .filter(({ name, bytes }) => !found.some((one) => one.Name === name && one.Size === bytes))
    .map(({ name }) => name);
}
