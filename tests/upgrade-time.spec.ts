import { expect, test } from '@playwright/test';
import { Client } from 'pg';
import { oldBusiness, oldPerson, oldSchema, type Staff } from './old-release';
import './people';
import { migratePostgres } from '../scripts/migrate-postgres.mjs';

/**
 * Times the upgrade of a full database of the last release, on a database of its own that is removed afterwards.
 * CRM_TEST_UPGRADE_COPIES says how full: each copy adds 15 customers and about 100 messages. docs/POSTGRES.md has the
 * numbers of the last run. A plain test run uses a few copies, which only proves that the filled upgrade works.
 */
const copies = Number(process.env.CRM_TEST_UPGRADE_COPIES ?? 20);
const owner = process.env.CRM_TEST_OWNER_URL;
test.skip(!owner, 'only native PostgreSQL gives a time that means something');

// Every table that grows with the business, and the columns with a number or a text that may exist once only.
const grown: Record<string, { times?: number; own?: Record<string, string> }> = {
  contacts: {},
  contact_identities: { own: { value: "r.value||'-'||n" } },
  contact_sources: { own: { external_id: 'r.external_id+n*1000000::bigint' } },
  conversations: { own: { external_id: 'r.external_id+n*1000000::bigint' } },
  messages: {
    times: 3,
    own: {
      external_id: 'r.external_id+n*1000000::bigint',
      source_id: "r.source_id||'-'||n",
      request_id: 'case when r.request_id is null then null else gen_random_uuid() end',
      outreach_id: 'null',
    },
  },
  opportunities: {},
  quotes: {},
  quote_lines: {},
  orders: { own: { ref: "r.ref||'-'||n", provider_ref: "r.provider_ref||'-'||n", parent_ref: 'null' } },
  tasks: {},
  tenant_audit: {},
};

test('PH-H6b · a full database of the last release is brought up to date in one go, and it keeps every row', async () => {
  test.setTimeout(3_600_000);
  const name = `crm_test_upgrade_${crypto.randomUUID().replaceAll('-', '')}`;
  const url = new URL(owner!);
  const maintenance = new Client({ connectionString: owner });
  await maintenance.connect();
  await maintenance.query(`create database ${name} template template0`);
  url.pathname = `/${name}`;
  const db = new Client({ connectionString: url.href });
  await db.connect();
  try {
    const old = { query: db.query.bind(db), exec: (sql: string) => db.query(sql) } as never;
    await oldSchema(old);
    const staff = {} as Staff;
    for (const part of ['owner', 'manager', 'lead', 'agent', 'colleague', 'finance', 'gone'] as const)
      staff[part] = await oldPerson(old, `Full ${part}`);
    await oldBusiness(old, {
      ...{ name: 'Full bicycles', locale: 'en', currency: 'GBP', zone: 'UTC', staff },
      words: { professions: ['rider', 'mechanic'], customer: 'Customer', item: 'Bicycle' },
    });

    // Copies come in bulk, so the triggers that follow one message at a time stay out of it.
    await db.query('set session_replication_role=replica');
    const tables = Object.keys(grown);
    for (const [table, { times = 1, own = {} }] of Object.entries(grown)) {
      const { rows } = await db.query<{ name: string; follows: boolean }>(
        `select a.attname name,a.attname='id' or exists(select 1 from pg_constraint k where k.contype='f'
             and k.conrelid=a.attrelid and a.attnum=any(k.conkey) and k.confrelid::regclass::text=any($2)) follows
         from pg_attribute a where a.attrelid=$1::regclass and a.attnum>0 and not a.attisdropped
           and a.attgenerated='' and a.attidentity='' and format_type(a.atttypid,null)='uuid' and a.attname<>'workspace_id'
         union all
         select a.attname,false from pg_attribute a where a.attrelid=$1::regclass and a.attnum>0 and not a.attisdropped
           and a.attgenerated='' and a.attidentity='' and (format_type(a.atttypid,null)<>'uuid' or a.attname='workspace_id')`,
        [table, tables],
      );
      const lone = times > 1;
      const values = rows.map(({ name: column, follows }) => {
        if (own[column]) return own[column];
        // Rows that exist several times in one copy need ids of their own and still belong to the same chat.
        const round = lone && column !== 'id' ? `(n%${copies}+1)` : 'n';
        return follows ? `md5(r."${column}"::text||${round})::uuid` : `r."${column}"`;
      });
      await db.query(
        `insert into "${table}" (${rows.map((row) => `"${row.name}"`).join()})
         select ${values.join()} from "${table}" r,generate_series(1,${copies * times}) n`,
      );
    }
    await db.query('set session_replication_role=origin');
    await db.query('analyze');
    const counted = async () => {
      const found: Record<string, number> = {};
      for (const table of tables)
        found[table] = Number((await db.query(`select count(*) from "${table}"`)).rows[0].count);
      return found;
    };
    const before = await counted();
    const size = (await db.query('select pg_size_pretty(pg_database_size(current_database())) size')).rows[0];

    const started = Date.now();
    await migratePostgres(url.href);
    const seconds = (Date.now() - started) / 1000;
    console.log(JSON.stringify({ seconds, ...size, rows: before }));

    expect(await counted()).toEqual(before);
    const { rows: done } = await db.query('select max(id) id from schema_migrations');
    expect(done[0].id > '169').toBe(true);
    // One transaction: whatever fails, the old version is still there.
    const { rows: moments } = await db.query(
      "select count(distinct xmin::text)::int count from schema_migrations where id>'035'",
    );
    expect(moments[0].count).toBe(1);
  } finally {
    await db.end();
    await maintenance.query(`drop database if exists ${name} with (force)`);
    await maintenance.end();
  }
});
