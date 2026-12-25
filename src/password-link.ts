import { randomBytes } from 'node:crypto';
import { audit } from './access.ts';
import type { Transaction } from './db.ts';

type Queries = { query: (sql: string, args: unknown[]) => Promise<{ rows: any[] }> };

export const accountOf = async (tx: Queries, email: string): Promise<string | undefined> =>
  (await tx.query('select id from "user" where lower(email)=lower($1)', [email])).rows[0]?.id;

/** Works once, for a day. The row is the one Better Auth looks for when someone saves a new password. */
export async function makePasswordLink(
  tx: Queries,
  by: string,
  reason: string,
  person: string,
  home: string,
): Promise<string> {
  // A newer link replaces the older ones, so only the last person given one can use it.
  await tx.query("delete from verification where value=$1 and identifier like 'reset-password:%'", [person]);
  const token = randomBytes(24).toString('hex');
  await tx.query(
    `insert into verification (id,identifier,value,"expiresAt","createdAt","updatedAt")
     values ($1,$2,$3,now()+interval '24 hours',now(),now())`,
    [crypto.randomUUID(), `reset-password:${token}`, person],
  );
  await tx.query('insert into password_links (user_id,made_by,reason) values ($1,$2,$3)', [
    person,
    by,
    reason,
  ]);
  return `${home}/today?reset=1&token=${token}`;
}

/** A business that an account opens. `mine` when the operator who asks owns it. */
export type Opens = { workspace_id: string; owns: boolean; mine: boolean };

/**
 * An operator's link is the last resort for owners. Staff get theirs from their own owner, and an operator who owns a
 * business may help its staff as any owner may: only someone who works nowhere else.
 */
export const mayHandOver = (opens: Opens[], operator: boolean) =>
  operator || opens.some(({ owns }) => owns) || (opens.length === 1 && opens[0].mine);

/** Comes before the link itself, so no link exists that a business was not told about. */
export async function tellBusinesses(
  tx: Transaction,
  by: string,
  person: string,
  opens: Opens[],
  reason?: string,
) {
  for (const { workspace_id: workspace } of opens) {
    await tx.query("select set_config('crm.workspace',$1,true)", [workspace]);
    await audit(tx, workspace, by, 'operator.password_link', person, reason ? { reason } : null);
    await tx.query(
      `select pg_notify('crm_live',json_build_object('w',workspace_id,'k','notice','u',user_id)::text)
       from memberships where workspace_id=$1 and role='owner' and revoked_at is null and user_id<>$2`,
      [workspace, by],
    );
  }
}
