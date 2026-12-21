import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { migrate, type Transaction } from './migrations';
import { openPostgres, pgTransaction } from './postgres';

export { type Transaction };
export const origin = process.env.APP_ORIGIN ?? 'http://127.0.0.1:3100';

async function boot() {
  if (process.env.NODE_ENV === 'production' || !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) {
    throw new Error('The current product runtime requires a local development server');
  }
  let secret = process.env.AUTH_SECRET;
  const crmUrl = process.env.CRM_DATABASE_URL;
  const authUrl = process.env.CRM_AUTH_DATABASE_URL;
  if (crmUrl || authUrl) {
    if (!crmUrl || !authUrl || !secret || secret.length < 32) {
      throw new Error('PostgreSQL integration requires both restricted URLs and an explicit local secret');
    }
    return { mode: 'postgres-fixture' as const, ...(await openPostgres(crmUrl, authUrl)), secret };
  }
  await mkdir('.data', { recursive: true });
  if (!secret) {
    try {
      await writeFile('.data/auth-secret', randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    secret = (await readFile('.data/auth-secret', 'utf8')).trim();
  }
  if (secret.length < 32) throw new Error('Fixture secret is too short');
  const location = process.env.STARTUP_DB ?? '.data/postgres';
  const db = await PGlite.create(location);
  await db.transaction(migrate);
  return { mode: 'fixture' as const, db, secret };
}

const shared = globalThis as typeof globalThis & { crmDatabase?: ReturnType<typeof boot> };
export const database = () => (shared.crmDatabase ??= boot());

export async function scoped<T>(actor: string, workspace: string, fn: (tx: Transaction) => Promise<T>) {
  const connection = await database();
  const apply = async (tx: Transaction) => {
    await tx.query("select set_config('crm.actor', $1, true), set_config('crm.workspace', $2, true)", [
      actor,
      workspace,
    ]);
    return fn(tx);
  };
  if (connection.mode === 'postgres-fixture') return pgTransaction(connection.db, apply);
  return connection.db.transaction(async (tx) => {
    await tx.exec('set local role crm_runtime');
    return apply(tx);
  });
}
