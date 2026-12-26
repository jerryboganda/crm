import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { becomeKeeper } from './table-keeper';
import { migrate } from '../src/migrations';

test('PH-T2 · visits from before say which of their ids is an advert, and every business starts with 30 days', async () => {
  test.setTimeout(120_000);
  const db = await PGlite.create();
  await db.exec('create table schema_migrations (id text primary key)');
  const older = readdirSync('migrations')
    .filter((file) => /^\d{3}-.+\.sql$/.test(file) && file < '122')
    .sort();
  for (const file of older) {
    await db.exec(readFileSync(`migrations/${file}`, 'utf8'));
    await db.query('insert into schema_migrations values ($1)', [file.slice(0, -4)]);
  }
  const [home, contact, chat] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  await db.query("insert into workspaces (id,name,locale,currency) values ($1,'Older','en','GBP')", [home]);
  await db.query("insert into contacts (workspace_id,id,name) values ($1,$2,'Customer')", [home, contact]);
  await db.query("insert into conversations (workspace_id,id,contact_id,channel) values ($1,$2,$3,'Inbox')", [
    ...[home, chat, contact],
  ]);
  for (const [day, medium, ref, click, evidence] of [
    [1, 'ad', '1201', 'click-1', 'platform'],
    [2, 'post', '77', null, 'platform'],
    [3, 'ad', 'C-1', null, 'link'],
  ])
    await db.query(
      `insert into touches (workspace_id,conversation_id,source,medium,campaign_ref,click_id,evidence,occurred_at)
       values ($1,$2,'facebook',$3,$4,$5,$6,make_date(2026,1,$7))`,
      [home, chat, medium, ref, click, evidence, day],
    );
  await becomeKeeper(db);
  // Some functions read across businesses for operators, and replacing one needs that role as well.
  await db.exec(
    'reset role; grant crm_operator_reader to keeper with inherit false,set true; set role keeper',
  );
  await db.exec(readFileSync('migrations/122-attribution.sql', 'utf8'));
  await db.exec('reset role');
  await db.query("insert into schema_migrations values ('122-attribution')");
  await db.transaction(migrate);
  const { rows } = await db.query(
    'select campaign_ref,ad_id,click_kind,touch_kind(source,medium,evidence) kind from touches order by occurred_at',
  );
  expect(rows).toEqual([
    { campaign_ref: '1201', ad_id: '1201', click_kind: 'ctwa_clid', kind: 'facebook' },
    { campaign_ref: '77', ad_id: null, click_kind: null, kind: 'organic' },
    { campaign_ref: 'C-1', ad_id: null, click_kind: null, kind: 'facebook' },
  ]);
  expect((await db.query('select attribution_days from workspaces')).rows).toEqual([
    { attribution_days: 30 },
  ]);
  await db.close();
});
