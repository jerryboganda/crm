import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.AUTH_SECRET ??= 'local-test-only-fixed-random-looking-31ef8a8b';
process.env.STARTUP_DB = 'memory://';
if (process.env.CRM_TEST_DATABASE_URL) {
  process.env.CRM_DATABASE_URL = process.env.CRM_TEST_DATABASE_URL;
  process.env.CRM_AUTH_DATABASE_URL = process.env.CRM_TEST_AUTH_DATABASE_URL;
}

export type User = { id: string; name: string; email: string; mfaVerified: boolean; mfaEnrolled: boolean };

/** Adds a signed-up person for specs that call the services in process. */
export async function person(name: string): Promise<User> {
  const { database } = await import('../src/db');
  const id = crypto.randomUUID();
  const email = `${name.toLowerCase().replaceAll(' ', '-')}-${id}@example.test`;
  const connection = await database();
  const sql = `insert into "user" (id,name,email,"createdAt","updatedAt") values ($1,$2,$3,now(),now())`;
  if (connection.mode === 'postgres') await connection.identityDb.query(sql, [id, name, email]);
  else await connection.db.query(sql, [id, name, email]);
  return { id, name, email, mfaVerified: true, mfaEnrolled: true };
}

/** Runs as the database owner, which the app itself never does. */
export async function asOwner(sql: string, args: unknown[] = []) {
  const { database } = await import('../src/db');
  const connection = await database();
  if (connection.mode !== 'postgres') return connection.db.query(sql, args);
  const { poolFor } = await import('../src/postgres');
  const pool = poolFor(process.env.CRM_TEST_OWNER_URL!, 1);
  try {
    return await pool.query(sql, args);
  } finally {
    await pool.end();
  }
}

/**
 * Specs that run queued work share one queue on PostgreSQL, where they run side by side and would take each
 * other's jobs. Each waits here for its turn. A worker that dies lets go of it.
 */
export function takesTurns(test: typeof import('@playwright/test').test, turn = 7201) {
  const url = process.env.CRM_TEST_OWNER_URL;
  if (!url) return;
  let client: import('pg').Client;
  test.beforeAll(async () => {
    test.setTimeout(600_000);
    const { Client } = await import('pg');
    client = new Client({ connectionString: url });
    await client.connect();
    await client.query('select pg_advisory_lock($1)', [turn]);
  });
  test.afterAll(() => client.end());
}

/** The platform's AI accounts serve every business, so a spec that connects some takes them away again. */
export async function emptyPlatformPool() {
  await asOwner('delete from ai_usage where platform_account_id is not null');
  await asOwner('delete from platform_ai_accounts');
  await asOwner('delete from platform_ai_sign_ins');
  await asOwner(
    'update platform_ai_settings set default_provider=null,default_model_id=null,default_effort=null',
  );
}

export async function operator(name: string) {
  const user = await person(name);
  await asOwner('insert into operators (user_id) values ($1)', [user.id]);
  return user;
}

/** Runs `work` as a server that cannot send mail, whatever an earlier spec left behind. */
export async function withoutMail<Result>(work: () => Promise<Result>) {
  const { CRM_LOCAL_AUTH: accounts, CRM_LOCAL_AUTH_MAIL_DIR: mail } = process.env;
  process.env.CRM_LOCAL_AUTH = 'links';
  delete process.env.CRM_LOCAL_AUTH_MAIL_DIR;
  try {
    return await work();
  } finally {
    if (accounts === undefined) delete process.env.CRM_LOCAL_AUTH;
    else process.env.CRM_LOCAL_AUTH = accounts;
    if (mail !== undefined) process.env.CRM_LOCAL_AUTH_MAIL_DIR = mail;
  }
}

/** Runs `work` as a server that sends mail, into a folder nobody reads. */
export async function withMail<Result>(work: () => Promise<Result>) {
  const { mkdtemp } = await import('node:fs/promises');
  const before = process.env.CRM_LOCAL_AUTH_MAIL_DIR;
  process.env.CRM_LOCAL_AUTH_MAIL_DIR = await mkdtemp(join(tmpdir(), 'crm-mail-'));
  try {
    return await work();
  } finally {
    if (before === undefined) delete process.env.CRM_LOCAL_AUTH_MAIL_DIR;
    else process.env.CRM_LOCAL_AUTH_MAIL_DIR = before;
  }
}

export const nameTurn = 7202;
/**
 * The service has one name on a shared server. A spec that changes it, or that reads it off a page, holds it until it
 * calls what this returns. The time spent waiting for the turn does not count against the test.
 */
export async function holdName(info: import('@playwright/test').TestInfo) {
  const url = process.env.CRM_TEST_OWNER_URL;
  if (!url) return async () => {};
  const [allowed, asked] = [info.timeout, Date.now()];
  info.setTimeout(allowed + 180_000);
  const { Client } = await import('pg');
  const client = new Client({ connectionString: url });
  await client.connect();
  await client.query('select pg_advisory_lock($1)', [nameTurn]);
  info.setTimeout(allowed + Date.now() - asked);
  return () => client.end();
}
