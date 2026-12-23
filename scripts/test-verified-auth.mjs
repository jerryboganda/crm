import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const mailbox = await mkdtemp(join(tmpdir(), 'crm-verified-auth-'));
try {
  const args = process.env.CRM_TEST_ADMIN_URL
    ? ['scripts/test-postgres.mjs', ...process.argv.slice(2)]
    : ['node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(2)];
  const result = spawnSync(process.execPath, args, {
    stdio: 'inherit',
    env: { ...process.env, CRM_TEST_AUTH_MAIL_DIR: mailbox },
  });
  process.exitCode = result.status ?? 1;
} finally {
  for (const file of await readdir(mailbox)) {
    if (/^[0-9a-f-]{36}\.json$/.test(file)) await unlink(join(mailbox, file));
  }
  await rmdir(mailbox);
}
