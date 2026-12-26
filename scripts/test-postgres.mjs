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
  console.log('Applied migrations twice on a fresh disposable database.');
  const run = (args, billing) =>
    spawnSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', ...args], {
      stdio: 'inherit',
      env: { ...env, CRM_TEST_BILLING: billing ? '1' : '' },
    }).status ?? 1;
  const args = process.argv.slice(2);
  const named = args.filter((arg) => arg.includes('.spec'));
  const paid = (spec) => /platform|billing-screens/.test(spec);
  if (args[0] === 'load') {
    // Stopping it from the keyboard ends the child, and this process still has the database to remove.
    process.on('SIGINT', () => {});
    process.exitCode =
      spawnSync(process.execPath, ['scripts/load-test.mjs', ...args.slice(1)], { stdio: 'inherit', env })
        .status ?? 1;
  } else if (named.length || process.env.CRM_TEST_PRODUCTION || process.env.CRM_TEST_AUTH_MAIL_DIR)
    process.exitCode = run(args, named.length > 0 && named.every(paid));
  // A plan on offer changes what every new business gets, so the paid specs wait until the others are done.
  else process.exitCode = run(args, false) || run(['--output', 'test-results/postgres-billing'], true);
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
