import { randomBytes } from 'node:crypto';

type Queries = { query: (sql: string, args: unknown[]) => Promise<{ rows: any[] }> };

/** Works once, for a day. The row is the one Better Auth looks for when someone saves a new password. */
export async function makePasswordLink(
  tx: Queries,
  by: string,
  reason: string,
  email: string,
  home: string,
): Promise<string | undefined> {
  const { rows } = await tx.query('select id from "user" where lower(email)=lower($1)', [email]);
  if (!rows[0]) return;
  // A newer link replaces the older ones, so only the last person given one can use it.
  await tx.query("delete from verification where value=$1 and identifier like 'reset-password:%'", [
    rows[0].id,
  ]);
  const token = randomBytes(24).toString('hex');
  await tx.query(
    `insert into verification (id,identifier,value,"expiresAt","createdAt","updatedAt")
     values ($1,$2,$3,now()+interval '24 hours',now(),now())`,
    [crypto.randomUUID(), `reset-password:${token}`, rows[0].id],
  );
  await tx.query('insert into password_links (user_id,made_by,reason) values ($1,$2,$3)', [
    rows[0].id,
    by,
    reason,
  ]);
  return `${home}/today?reset=1&token=${token}`;
}
