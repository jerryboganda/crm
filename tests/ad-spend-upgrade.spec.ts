import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { becomeKeeper } from './table-keeper';
import { migrate } from '../src/migrations';

test('PH-T6 · costs from before stay as they were, and each import speaks for its first day to its last', async () => {
  test.setTimeout(120_000);
  const db = await PGlite.create();
  await db.exec('create table schema_migrations (id text primary key)');
  const older = readdirSync('migrations')
    .filter((file) => /^\d{3}-.+\.sql$/.test(file) && file < '153')
    .sort();
  for (const file of older) {
    await db.exec(readFileSync(`migrations/${file}`, 'utf8'));
    await db.query('insert into schema_migrations values ($1)', [file.slice(0, -4)]);
  }
  const [home, spring, search] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  await db.query(
    "insert into workspaces (id,name,locale,currency,time_zone) values ($1,'Older','en','GBP','Africa/Cairo')",
    [home],
  );
  for (const [id, family] of [
    [spring, 'meta'],
    [search, 'google'],
  ])
    await db.query('insert into campaigns (workspace_id,id,family,name) values ($1,$2,$3,$3)', [
      ...[home, id, family],
    ]);
  for (const [campaign, day, amount, at] of [
    [spring, '2026-03-01', 500, '2026-03-10T08:00:00Z'],
    [spring, '2026-03-03', 700, '2026-03-10T08:00:00Z'],
    [spring, '2026-03-20', 900, '2026-03-21T08:00:00Z'],
    [search, '2026-03-02', 100, '2026-03-10T08:00:00Z'],
  ])
    await db.query(
      `insert into ad_spend (workspace_id,campaign_id,day,currency,amount,updated_at,conversations)
       values ($1,$2,$3,'GBP',$4,$5,3)`,
      [home, campaign, day, amount, at],
    );
  await becomeKeeper(db);
  // Some functions read across businesses for operators, and making one needs that role as well.
  await db.exec(
    `reset role; grant crm_operator_reader to keeper with inherit false,set true;
     grant create on schema public to crm_operator_reader; set role keeper`,
  );
  await db.exec(readFileSync('migrations/153-ad-costs.sql', 'utf8'));
  await db.exec('reset role');
  await db.query("insert into schema_migrations values ('153-ad-costs')");
  await db.transaction(migrate);
  expect(
    (
      await db.query(
        `select day::text,amount::int,conversations,account_id,adset_id,ad_id,
           id=overlay(overlay(md5(concat_ws(' ',workspace_id,campaign_id,day,currency)) placing '3' from 13)
             placing '8' from 17)::uuid steady from ad_spend order by day`,
      )
    ).rows,
  ).toEqual(
    [
      ['2026-03-01', 500],
      ['2026-03-02', 100],
      ['2026-03-03', 700],
      ['2026-03-20', 900],
    ].map(([day, amount]) => ({
      ...{ day, amount, conversations: 3 },
      ...{ account_id: null, adset_id: null, ad_id: null, steady: true },
    })),
  );
  expect(
    (await db.query('select family,day::text,time_zone from ad_spend_days order by family,day')).rows,
  ).toEqual(
    [
      ['google', '2026-03-02'],
      ['meta', '2026-03-01'],
      ['meta', '2026-03-02'],
      ['meta', '2026-03-03'],
      ['meta', '2026-03-20'],
    ].map(([family, day]) => ({ family, day, time_zone: 'Africa/Cairo' })),
  );
  await db.close();
});
