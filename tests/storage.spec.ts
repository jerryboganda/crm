import { execFileSync } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { migrate } from '../src/migrations';

test('S2.09 · fixture records survive restart and restore with row security enabled', async ({}, testInfo) => {
  const location = testInfo.outputPath('fixture-pgdata');
  await mkdir(location, { recursive: true });
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  const migrated = await PGlite.create(location);
  try {
    await migrated.exec(await readFile('migrations/001-local.sql', 'utf8'));
    await migrated.exec(`create table schema_migrations (id text primary key);
      insert into schema_migrations values ('001-local')`);
    await migrated.query(
      `insert into workspaces (id,name,locale,currency) values ($1,'One','en','GBP'),($2,'Two','ar','GBP')`,
      [first, second],
    );
    await migrated.query(
      `insert into products (workspace_id,id,sku,name,amount,currency)
      values ($1,$3,'SAME','One sample',10000,'GBP'),($2,$4,'SAME','Two sample',2500,'GBP')`,
      [first, second, crypto.randomUUID(), crypto.randomUUID()],
    );
  } finally {
    await migrated.close();
  }
  const reopened = await PGlite.create(location);
  await reopened.transaction(migrate);
  await reopened.transaction(migrate);
  expect((await reopened.query('select id from schema_migrations order by id')).rows).toEqual([
    { id: '001-local' },
    { id: '002-identity-role' },
    { id: '003-staff-reminders' },
    { id: '004-workspace-time-zone' },
    { id: '005-private-attachments' },
    { id: '006-chatwoot-events' },
    { id: '007-opportunity-losses' },
    { id: '008-workspace-trial' },
    { id: '009-saved-replies' },
    { id: '010-conversation-consent' },
    { id: '011-inbox-escalations' },
    { id: '012-privileged-mfa' },
    { id: '013-completion-stage' },
    { id: '014-contacts-and-teams' },
    { id: '015-integrations' },
    { id: '016-request-limits' },
    { id: '017-contact-profile' },
    { id: '018-jobs' },
    { id: '019-invitations-and-setup' },
    { id: '020-chatwoot-provisioning' },
    { id: '021-branding-and-addresses' },
    { id: '022-operators-and-support' },
    { id: '023-messaging' },
    { id: '024-live-access' },
    { id: '025-sales-and-connectors' },
    { id: '026-outreach' },
    { id: '027-ai' },
    { id: '028-reports' },
    { id: '029-platform-billing' },
    { id: '030-developer-access' },
    { id: '031-care-and-closure' },
    { id: '032-operations' },
    { id: '033-broadcasts' },
    { id: '034-sign-up-links' },
    { id: '038-sessions-end-with-access' },
    { id: '039-password-link-notices' },
    { id: '040-every-message-arrives' },
  ]);
  const archive = await reopened.dumpDataDir().finally(() => reopened.close());
  const restored = await PGlite.create({ loadDataDir: archive });
  try {
    await restored.transaction(async (tx) => {
      await tx.exec('set local role crm_runtime');
      expect((await tx.query('select amount from products')).rows).toEqual([]);
      await tx.query("select set_config('crm.workspace',$1,true)", [first]);
      expect((await tx.query('select amount from products')).rows).toEqual([{ amount: 10000 }]);
      expect((await tx.query('select escalation_policy from workspaces')).rows).toEqual([
        {
          escalation_policy: {
            hours: [1, 2, 3, 4, 5].map((day) => ({ day, opens: '09:00', closes: '17:00' })),
            holidays: [],
            warningMinutes: 5,
            escalationMinutes: 10,
          },
        },
      ]);
    });
    await restored.transaction(async (tx) => {
      await tx.exec('set local role crm_runtime');
      expect((await tx.query('select amount from products')).rows).toEqual([]);
      await tx.query("select set_config('crm.workspace',$1,true)", [second]);
      expect((await tx.query('select amount from products')).rows).toEqual([{ amount: 2500 }]);
    });
  } finally {
    await restored.close();
  }
});

test('B.102 · the table reference matches the migrations', () => {
  execFileSync(process.execPath, ['scripts/schema.mjs', 'check'], { stdio: 'pipe' });
});
