import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { escapeLiteral } from 'pg';
import { migratePostgres } from './migrate-postgres.mjs';
import { postgresUrl, poolFor } from '../src/postgres.ts';

const adminUrl = process.env.CRM_TEST_ADMIN_URL;
const runtimePassword = process.env.CRM_TEST_RUNTIME_PASSWORD;
const identityPassword = process.env.CRM_TEST_IDENTITY_PASSWORD;
if (!adminUrl || !runtimePassword || !identityPassword || runtimePassword === identityPassword) {
  console.error(
    'Set CRM_TEST_ADMIN_URL and two distinct test login passwords for a disposable PostgreSQL cluster',
  );
  process.exit(2);
}
const admin = postgresUrl(adminUrl);
const base = new URL(admin);
const database = `crm_acceptance_${randomBytes(8).toString('hex')}`;
base.pathname = `/${database}`;
const pool = poolFor(admin.href, 1);
let created = false;

function login(name, password) {
  const url = new URL(base);
  url.username = name;
  url.password = encodeURIComponent(password);
  return url.href;
}

try {
  if (admin.pathname !== '/postgres') throw new Error('Test admin must use the local maintenance database');
  const roles = await pool.query('select rolname from pg_roles where rolname in ($1,$2)', [
    'crm_identity',
    'crm_runtime',
  ]);
  for (const [role, password] of [
    ['crm_runtime', runtimePassword],
    ['crm_identity', identityPassword],
  ]) {
    if (!roles.rows.some(({ rolname }) => rolname === role)) {
      await pool.query(`create role ${role} login noinherit nobypassrls password ${escapeLiteral(password)}`);
    }
  }
  await pool.query(`create database ${database} template template0`);
  created = true;
  await migratePostgres(base.href);
  await migratePostgres(base.href);
  const env = { ...process.env };
  for (const key of [
    'CRM_TEST_ADMIN_URL',
    'CRM_TEST_RUNTIME_PASSWORD',
    'CRM_TEST_IDENTITY_PASSWORD',
    'CRM_MIGRATION_DATABASE_URL',
    'PGPASSWORD',
  ])
    delete env[key];
  // Specs add operators through this, as the operator script does. The app never reads it.
  env.CRM_TEST_OWNER_URL = base.href;
  env.CRM_TEST_DATABASE_URL = login('crm_runtime', runtimePassword);
  env.CRM_TEST_AUTH_DATABASE_URL = login('crm_identity', identityPassword);
  console.log('Applied migrations twice on a fresh disposable database. Running the PostgreSQL test suite.');
  const result = spawnSync(
    process.execPath,
    ['node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(2)],
    { stdio: 'inherit', env },
  );
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error('Disposable PostgreSQL test setup failed', error.code ?? error.name);
  process.exitCode = 1;
} finally {
  try {
    if (created) await pool.query(`drop database ${database} with (force)`);
  } finally {
    await pool.end();
  }
}
