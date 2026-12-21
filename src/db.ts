import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { PGlite, type Transaction } from '@electric-sql/pglite';

export { type Transaction };
export const origin = process.env.APP_ORIGIN ?? 'http://127.0.0.1:3100';

async function boot() {
  if (process.env.NODE_ENV === 'production' || !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) {
    throw new Error('The fixture runtime requires a local development server');
  }
  await mkdir('.data', { recursive: true });
  let secret = process.env.AUTH_SECRET;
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
  const migration = await readFile('migrations/001-local.sql', 'utf8');
  await db.transaction(async (tx) => {
    await tx.exec('create table if not exists schema_migrations (id text primary key)');
    const applied = await tx.query("select 1 from schema_migrations where id = '001-local'");
    if (!applied.rows.length) {
      await tx.exec(migration);
      await tx.exec("insert into schema_migrations values ('001-local')");
    }
  });
  return { db, secret };
}

const shared = globalThis as typeof globalThis & { crmDatabase?: ReturnType<typeof boot> };
export const database = () => (shared.crmDatabase ??= boot());

export async function scoped<T>(actor: string, workspace: string, fn: (tx: Transaction) => Promise<T>) {
  const { db } = await database();
  return db.transaction(async (tx) => {
    await tx.exec('set local role crm_runtime');
    await tx.query("select set_config('crm.actor', $1, true), set_config('crm.workspace', $2, true)", [
      actor,
      workspace,
    ]);
    return fn(tx);
  });
}
