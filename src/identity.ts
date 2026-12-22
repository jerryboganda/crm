import { database, type Transaction } from './db.ts';
import { pgTransaction } from './postgres.ts';

/** Runs on the accounts login, which can read people but no business data. */
export async function identity<T>(fn: (tx: Transaction) => Promise<T>) {
  const connection = await database();
  if (connection.mode === 'postgres') return pgTransaction(connection.identityDb, fn);
  return connection.db.transaction(async (tx) => {
    await tx.exec('set local role crm_identity');
    return fn(tx);
  });
}

export const addressesOf = (people: string[]) =>
  identity(async (tx) =>
    (
      await tx.query<{ email: string }>('select email from "user" where id=any($1::text[]) order by email', [
        people,
      ])
    ).rows.map(({ email }) => email),
  );
