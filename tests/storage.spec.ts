import { mkdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';

test('S2.09 · fixture records survive restart and restore with row security enabled', async ({}, testInfo) => {
  const location = testInfo.outputPath('fixture-pgdata');
  await mkdir(location, { recursive: true });
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  const migrated = await PGlite.create(location);
  try {
    await migrated.exec(await readFile('migrations/001-local.sql', 'utf8'));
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
  const archive = await reopened.dumpDataDir().finally(() => reopened.close());
  const restored = await PGlite.create({ loadDataDir: archive });
  try {
    await restored.transaction(async (tx) => {
      await tx.exec('set local role crm_runtime');
      expect((await tx.query('select amount from products')).rows).toEqual([]);
      await tx.query("select set_config('crm.workspace',$1,true)", [first]);
      expect((await tx.query('select amount from products')).rows).toEqual([{ amount: 10000 }]);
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
