import { fileURLToPath } from 'node:url';
import { migrate } from '../src/migrations.ts';
import { localPostgresUrl, pgTransaction, poolFor } from '../src/postgres.ts';

export async function migratePostgres(connection) {
  const pool = poolFor(localPostgresUrl(connection).href, 1);
  try {
    await pgTransaction(pool, async (tx) => {
      await tx.query('select pg_advisory_xact_lock(517352981)');
      await migrate(tx);
    });
  } finally {
    await pool.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await migratePostgres(process.env.CRM_MIGRATION_DATABASE_URL);
    console.log('Applied outstanding migrations');
  } catch (error) {
    console.error('PostgreSQL migration failed', error.code ?? error.name);
    process.exitCode = 1;
  }
}
