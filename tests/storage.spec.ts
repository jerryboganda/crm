import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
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
  expect((await reopened.query('select id from schema_migrations order by id')).rows).toEqual(
    // Every script in the folder ran, in order and once.
    readdirSync('migrations')
      .filter((name) => /^\d{3}-.+\.sql$/.test(name))
      .sort()
      .map((name) => ({ id: name.slice(0, -4) })),
  );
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

test('PH-H4 · the guide says how to go back from every migration since the last release', async () => {
  const guide = await readFile('docs/PRODUCTION.md', 'utf8');
  const missing = readdirSync('migrations')
    .filter((name) => /^\d{3}-.+\.sql$/.test(name) && Number(name.slice(0, 3)) > 34)
    .filter((name) => !guide.includes(`\`${name.slice(0, -4)}\``));
  expect(missing).toEqual([]);
});
