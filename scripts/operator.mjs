import { accountOf, makePasswordLink, mayHandOver, tellBusinesses } from '../src/password-link.ts';
import { pgTransaction, postgresUrl, poolFor } from '../src/postgres.ts';
import { digestOf, newToken } from '../src/tokens.ts';

const [command, email] = process.argv.slice(2);
const home = process.env.APP_ORIGIN;

async function change(pool, sql, problem) {
  const { rows } = await pool.query(sql, [email]);
  if (rows.length) return;
  console.error(problem);
  process.exitCode = 1;
}
async function list(pool) {
  const { rows } = await pool.query(
    'select u.email from operators o join "user" u on u.id=o.user_id order by u.email',
  );
  console.log(rows.length ? rows.map((row) => row.email).join('\n') : 'No operators');
}

const commands = {
  list,
  async add(pool) {
    // Without mail an address counts as proved only when this script made the link behind the account.
    await change(
      pool,
      `insert into operators (user_id) select id from "user" u where lower(email)=lower($1) and ("emailVerified"
         or exists (select 1 from owner_approvals where claimed_by=u.id and approved_by='console' and revoked_at is null))
       on conflict (user_id) do update set added_at=operators.added_at returning user_id`,
      'No verified account has that address',
    );
    await list(pool);
  },
  async remove(pool) {
    await change(
      pool,
      'delete from operators where user_id in (select id from "user" where lower(email)=lower($1)) returning user_id',
      'That address is not an operator',
    );
    await list(pool);
  },
  async invite(pool) {
    const token = newToken();
    await pool.query(
      `insert into owner_approvals (email,approved_by,link_digest) values (lower($1),'console',$2)
       on conflict (email) where used_at is null and revoked_at is null do update set created_at=now(),
         approved_by=excluded.approved_by,link_digest=excluded.link_digest,claimed_by=null`,
      [email, digestOf(token)],
    );
    console.log(`Opens one business, within 14 days, only for ${email}:\n${home}/today#owner=${token}`);
  },
  /** The same rule as in the console: owners and operators only, and each business the account opens is told. */
  async password(pool) {
    const answer = await pgTransaction(pool, async (tx) => {
      const person = await accountOf(tx, email);
      if (!person) return { problem: 'No account has that address' };
      await tx.query("select set_config('crm.actor',$1,true)", [person]);
      const { rows: opens } = await tx.query(
        `select workspace_id,role='owner' and not deputy owns,false mine from memberships where user_id=$1 and revoked_at is null`,
        [person],
      );
      const { rows } = await tx.query('select is_operator($1) operator', [person]);
      if (!mayHandOver(opens, rows[0].operator))
        return {
          problem: opens.length
            ? 'That person does not own a business. The owner of theirs makes the link in Settings'
            : 'That account is in no business. The person can join or register with another address',
        };
      await tellBusinesses(tx, 'console', person, opens);
      return { url: await makePasswordLink(tx, 'console', 'Made on the server', person, home) };
    });
    if (answer.url) return console.log(`Works once, for 24 hours:\n${answer.url}`);
    console.error(answer.problem);
    process.exitCode = 1;
  },
};

if (!Object.hasOwn(commands, command) || (command !== 'list' && !email)) {
  console.error('Usage: npm run operator -- add|remove|invite|password <email>, or list');
  process.exit(2);
}
if (['invite', 'password'].includes(command) && !home) {
  console.error('Set APP_ORIGIN to the public address of the app');
  process.exit(2);
}
const pool = poolFor(postgresUrl(process.env.CRM_MIGRATION_DATABASE_URL).href, 1);
try {
  await commands[command](pool);
} catch (error) {
  console.error('Nothing was changed', error.code ?? error.name);
  process.exitCode = 1;
} finally {
  await pool.end();
}
