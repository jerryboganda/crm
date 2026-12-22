import { spawnSync } from 'node:child_process';

const env = { ...process.env, CRM_DIST_DIR: '.next-production', CRM_TEST_PRODUCTION: '1' };
delete env.STARTUP_DB;
for (const args of [
  ['node_modules/next/dist/bin/next', 'build'],
  ['scripts/test-postgres.mjs', ...process.argv.slice(2)],
]) {
  const { status } = spawnSync(process.execPath, args, { stdio: 'inherit', env });
  if (status !== 0) process.exit(status ?? 1);
}
