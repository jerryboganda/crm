import { postgresUrl, poolFor } from '../src/postgres.ts';

const [command, email] = process.argv.slice(2);
if (!['add', 'remove', 'list'].includes(command) || (command !== 'list' && !email)) {
  console.error('Usage: npm run operator -- add|remove <email>, or list');
  process.exit(2);
}
const pool = poolFor(postgresUrl(process.env.CRM_MIGRATION_DATABASE_URL).href, 1);
const statements = {
  add: `insert into operators (user_id) select id from "user" where lower(email)=lower($1) and "emailVerified"
    on conflict (user_id) do update set added_at=operators.added_at returning user_id`,
  remove:
    'delete from operators where user_id in (select id from "user" where lower(email)=lower($1)) returning user_id',
};
try {
  if (command !== 'list') {
    const { rows } = await pool.query(statements[command], [email]);
    if (!rows.length) {
      console.error(
        command === 'add' ? 'No verified account has that address' : 'That address is not an operator',
      );
      process.exitCode = 1;
    }
  }
  const { rows } = await pool.query(
    'select u.email from operators o join "user" u on u.id=o.user_id order by u.email',
  );
  console.log(rows.length ? rows.map((row) => row.email).join('\n') : 'No operators');
} catch (error) {
  console.error('The operator list was not changed', error.code ?? error.name);
  process.exitCode = 1;
} finally {
  await pool.end();
}
