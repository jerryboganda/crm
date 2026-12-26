import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, test } from '@playwright/test';
import { becomeKeeper } from './table-keeper';

/** A business from before its test conversations and the approval of its website changed, in a database of its own. */
async function older() {
  const db = await PGlite.create();
  await db.exec('create table schema_migrations (id text primary key)');
  for (const name of readdirSync('migrations')
    .filter((file) => /^\d{3}-.+\.sql$/.test(file) && file < '176')
    .sort()) {
    await db.exec(readFileSync(`migrations/${name}`, 'utf8'));
    await db.query('insert into schema_migrations values ($1)', [name.slice(0, -4)]);
  }
  const home = crypto.randomUUID();
  await db.query("insert into workspaces (id,name,locale,currency) values ($1,'Older','en','GBP')", [home]);
  for (const name of ['first', 'second']) {
    await db.query(
      `insert into "user" (id,name,email,"createdAt","updatedAt") values ($1,$1,$1||'@example.test',now(),now())`,
      [name],
    );
    await db.query("insert into memberships (workspace_id,user_id,role,name) values ($1,$2,'owner',$2)", [
      ...[home, name],
    ]);
  }
  const upgrade = async (number: string) => {
    const file = readdirSync('migrations').find((name) => name.startsWith(number))!;
    await db.exec(readFileSync(`migrations/${file}`, 'utf8'));
  };
  return { db, home, upgrade };
}

test('PH-Q4 · the log tells who approved a website and what came from it before that was kept', async () => {
  const { db, home, upgrade } = await older();
  try {
    const [site, item] = [crypto.randomUUID(), crypto.randomUUID()];
    await db.query(
      "insert into integrations (workspace_id,id,kind,endpoint) values ($1,$2,'commerce','https://shop.example.test/crm')",
      [home, site],
    );
    const saved = (actor: string, website: string | null, at: string) =>
      db.query(
        `insert into tenant_audit (workspace_id,id,actor,action,subject,detail,occurred_at)
         values ($1,gen_random_uuid(),$2,'integration.site_saved',$3,$4::jsonb,$5)`,
        [home, actor, site, JSON.stringify({ after: { website } }), at],
      );
    await saved('first', 'https://shop.example.test/crm', '2026-02-01');
    await saved('second', 'https://shop.example.test/crm', '2026-04-01');
    // Taking the website away approves nothing.
    await saved('first', null, '2026-05-01');
    await db.query(
      "insert into products (workspace_id,id,name,sku,amount,currency,source_id) values ($1,$2,'Road bike','ROAD',40000,'GBP',$3)",
      [home, item, site],
    );
    for (const at of ['2026-01-01', '2026-03-01', '2026-04-02'])
      await db.query(
        `insert into product_versions (workspace_id,product_id,name,amount,currency,active,inclusions,seen_at,version,source,language)
         select $1,$2,'Road bike',40000,'GBP',true,'{}',$3,max(version)+1,'site','en' from product_versions`,
        [home, item, at],
      );
    await becomeKeeper(db);
    await upgrade('177');
    await db.exec('reset role');
    const { rows: who } = await db.query('select confirmed_by,confirmed_at from integrations');
    expect(who).toEqual([{ confirmed_by: 'second', confirmed_at: new Date('2026-04-01T00:00:00Z') }]);
    const { rows } = await db.query<{ approved_by: string | null }>(
      "select approved_by from product_versions where seen_at<'2026-05-01' order by seen_at",
    );
    expect(rows.map((row) => row.approved_by)).toEqual([null, 'first', 'second']);
  } finally {
    await db.close();
  }
});
