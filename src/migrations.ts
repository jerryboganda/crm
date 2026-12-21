import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export type Transaction = {
  query<T = Record<string, unknown>>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
};

export async function migrate(tx: Transaction) {
  await tx.exec('create table if not exists schema_migrations (id text primary key)');
  const applied = new Set(
    (await tx.query<{ id: string }>('select id from schema_migrations')).rows.map(({ id }) => id),
  );
  const names = (await readdir('migrations')).filter((file) => /^\d{3}-.+\.sql$/.test(file)).sort();
  for (const name of names) {
    const id = name.replace(/\.sql$/, '');
    if (applied.has(id)) continue;
    await tx.exec(await readFile(join('migrations', name), 'utf8'));
    await tx.query('insert into schema_migrations (id) values ($1)', [id]);
  }
}
