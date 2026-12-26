import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { isProduction, productionProblems } from './config.ts';
import { ClientError, uuid } from './http.ts';
import { migrate, type Transaction } from './migrations.ts';
import { openPostgres, pgTransaction } from './postgres.ts';

export { type Transaction };
export const origin = process.env.APP_ORIGIN ?? 'http://127.0.0.1:3100';

async function boot() {
  if (isProduction()) {
    const problems = productionProblems(process.env);
    if (problems.length)
      throw new Error(`Production settings are missing or invalid: ${problems.join(', ')}`);
  } else if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) {
    throw new Error('Development requires a loopback origin');
  }
  let secret = process.env.AUTH_SECRET;
  const crmUrl = process.env.CRM_DATABASE_URL;
  const authUrl = process.env.CRM_AUTH_DATABASE_URL;
  if (crmUrl || authUrl) {
    if (!crmUrl || !authUrl || !secret || secret.length < 32) {
      throw new Error('PostgreSQL integration requires both restricted URLs and an explicit local secret');
    }
    return { mode: 'postgres' as const, ...(await openPostgres(crmUrl, authUrl)), secret };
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
export function database() {
  // A database that is still starting must not leave the process failed until someone restarts it.
  shared.crmDatabase ??= boot().catch((error) => {
    shared.crmDatabase = undefined;
    throw error;
  });
  return shared.crmDatabase;
}

/** Runs as one person in one workspace. A refusal is recorded under `attempt` in that workspace's audit log. */
export async function scoped<T>(
  actor: string,
  workspace: string,
  fn: (tx: Transaction) => Promise<T>,
  attempt = 'read',
  keep = false,
) {
  try {
    return await transact(actor, workspace, fn, keep);
  } catch (error) {
    if (
      actor &&
      uuid.safeParse(workspace).success &&
      error instanceof ClientError &&
      (error.status === 403 || error.detail.subject)
    )
      await recordDenial(actor, workspace, [attempt, error.detail.subject].filter(Boolean).join(':'));
    throw error;
  }
}

/** The same for what every open screen asks all day. See `keep` at `pgTransaction`. */
export const reading = <T>(
  actor: string,
  workspace: string,
  fn: (tx: Transaction) => Promise<T>,
  attempt?: string,
) => scoped(actor, workspace, fn, attempt, true);

async function recordDenial(actor: string, workspace: string, subject: string) {
  try {
    // The cap stops one refused account from filling another business's audit log.
    await transact(actor, workspace, (tx) =>
      tx.query(
        `insert into tenant_audit (workspace_id,id,actor,action,subject)
         select w.id,$2,$3,'access.denied',$4 from workspaces w where w.id=$1 and (
           select count(*) from tenant_audit where workspace_id=$1 and actor=$3
             and action='access.denied' and occurred_at>now()-interval '1 hour') < 100`,
        [workspace, crypto.randomUUID(), actor, subject],
      ),
    );
  } catch (error) {
    console.error('A refusal was not recorded', error instanceof Error ? error.name : 'unknown');
  }
}

async function transact<T>(
  actor: string,
  workspace: string,
  fn: (tx: Transaction) => Promise<T>,
  keep = false,
) {
  const connection = await database();
  const apply = async (tx: Transaction) => {
    await tx.query("select set_config('crm.actor', $1, true), set_config('crm.workspace', $2, true)", [
      actor,
      workspace,
    ]);
    return fn(tx);
  };
  if (connection.mode === 'postgres') return pgTransaction(connection.db, apply, keep);
  return connection.db.transaction(async (tx) => {
    await tx.exec('set local role crm_runtime');
    return apply(tx);
  });
}
