import { z } from 'zod';
import type { Transaction } from '../../db.ts';
import { uuid } from '../../http.ts';
import { digestOf, newToken } from '../../tokens.ts';
import { note } from './audit.ts';
import {
  actions,
  conflict,
  environment,
  invalid,
  missing,
  roles,
  roleScopes,
  scopes,
  writeScopes,
  type Action,
  type Role,
  type Scope,
} from './common.ts';
import { holdOperations } from './policy.ts';

export type Identity = {
  id: string;
  client_id: string;
  name: string;
  role: Role;
  connection: 'oauth' | 'server';
  environment: string;
  owner_id: string;
  secret_digest: string;
  secret_rotated_at: string;
  redirect_uris: string[];
  scopes: Scope[];
  actions: Action[];
  companies: string[] | null;
  shared: boolean;
  created_at: string;
  revoked_at: string | null;
  stopped_at: string | null;
  stop_reason: string | null;
  last_used_at: string | null;
};

/** A page a browser may be sent back to: https, or this computer for a program that runs on it. */
const redirect = z
  .string()
  .trim()
  .max(500)
  .refine((value) => {
    try {
      const url = new URL(value);
      if (url.hash || url.username || url.password) return false;
      return (
        url.protocol === 'https:' ||
        (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
      );
    } catch {
      return false;
    }
  });
const companies = z.array(uuid).max(200).nullable();
export const identityShape = z
  .object({
    name: z.string().trim().min(1).max(60),
    role: z.enum(roles),
    connection: z.enum(['oauth', 'server']),
    redirectUris: z.array(redirect).max(5),
    companies,
    shared: z.boolean(),
  })
  .strict();
export const rightsShape = z
  .object({
    id: uuid,
    name: z.string().trim().min(1).max(60),
    scopes: z.array(z.enum(scopes)).max(scopes.length),
    actions: z.array(z.enum(actions)).max(actions.length),
    companies,
    redirectUris: z.array(redirect).max(5),
    shared: z.boolean(),
  })
  .strict();

const secretFor = () => {
  const secret = `crms_${newToken()}`;
  return { secret, digest: digestOf(secret) };
};
const clientId = () => `crmc_${newToken().slice(0, 32)}`;

export async function identityOf(tx: Transaction, id: string, lock = '') {
  const { rows } = await tx.query<Identity>(`select * from platform_identities where id=$1 ${lock}`, [id]);
  if (!rows[0]) throw missing();
  return rows[0];
}
export const liveIdentities = async (tx: Transaction) =>
  (
    await tx.query<Identity>(
      'select * from platform_identities order by revoked_at nulls first,created_at desc',
    )
  ).rows;

function fit(role: Role, wanted: Scope[], shared: boolean, connection: string, redirects: string[]) {
  if (wanted.some((scope) => !roleScopes[role].includes(scope))) throw invalid('scopes');
  if (shared && wanted.some((scope) => writeScopes.includes(scope))) throw conflict('sharedReadOnly');
  if (connection === 'oauth' && !redirects.length) throw invalid('redirectUris');
  if (connection === 'server' && redirects.length) throw invalid('redirectUris');
}

/** A new program starts with what it may read and nothing it may do. The secret is shown this once. */
export async function createIdentity(
  tx: Transaction,
  operator: string,
  input: z.infer<typeof identityShape>,
) {
  const wanted = roleScopes[input.role].filter((scope) => !writeScopes.includes(scope));
  fit(input.role, [...wanted], input.shared, input.connection, input.redirectUris);
  const { secret, digest } = secretFor();
  const { rows } = await tx.query<{ id: string; client_id: string }>(
    `insert into platform_identities (client_id,name,role,connection,environment,owner_id,secret_digest,redirect_uris,scopes,
       companies,shared) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id,client_id`,
    [
      clientId(),
      input.name,
      input.role,
      input.connection,
      environment(),
      operator,
      digest,
      input.redirectUris,
      wanted,
      input.companies,
      input.shared,
    ],
  );
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'identity.created',
    outcome: 'succeeded',
    after: { identity: rows[0].id, role: input.role, scopes: wanted, shared: input.shared },
  });
  return { id: rows[0].id, clientId: rows[0].client_id, secret };
}

export async function saveRights(tx: Transaction, operator: string, input: z.infer<typeof rightsShape>) {
  const before = await identityOf(tx, input.id, 'for update');
  if (before.revoked_at) throw conflict('revoked');
  fit(before.role, input.scopes, input.shared, before.connection, input.redirectUris);
  if (before.role === 'reviewer' && input.actions.length) throw invalid('actions');
  if (input.scopes.includes('operations.execute')) {
    const { rows } = await tx.query(
      `select 1 from platform_identities where revoked_at is null and environment=$1 and id<>$2
         and 'operations.execute'=any(scopes)`,
      [before.environment, input.id],
    );
    if (rows.length) throw conflict('oneExecutor');
  }
  await tx.query(
    'update platform_identities set name=$2,scopes=$3,actions=$4,companies=$5,redirect_uris=$6,shared=$7 where id=$1',
    [input.id, input.name, input.scopes, input.actions, input.companies, input.redirectUris, input.shared],
  );
  // A token never keeps a right that was taken away.
  await tx.query('update platform_tokens set revoked_at=now() where identity_id=$1 and revoked_at is null', [
    input.id,
  ]);
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'identity.rights',
    outcome: 'succeeded',
    before: {
      identity: input.id,
      scopes: before.scopes,
      actions: before.actions,
      companies: before.companies,
    },
    after: { identity: input.id, scopes: input.scopes, actions: input.actions, companies: input.companies },
  });
}

export async function rotateSecret(tx: Transaction, operator: string, id: string) {
  const before = await identityOf(tx, id, 'for update');
  if (before.revoked_at) throw conflict('revoked');
  const { secret, digest } = secretFor();
  await tx.query('update platform_identities set secret_digest=$2,secret_rotated_at=now() where id=$1', [
    id,
    digest,
  ]);
  await tx.query('update platform_tokens set revoked_at=now() where identity_id=$1 and revoked_at is null', [
    id,
  ]);
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'identity.rotated',
    outcome: 'succeeded',
    after: { identity: id },
  });
  return { id, clientId: before.client_id, secret };
}

/** Ends the program for good: its tokens, its open approvals and the work it still had. */
export async function revokeIdentity(tx: Transaction, operator: string, id: string) {
  const before = await identityOf(tx, id, 'for update');
  if (before.revoked_at) return;
  await tx.query('update platform_identities set revoked_at=now(),revoked_by=$2 where id=$1', [id, operator]);
  await tx.query('update platform_tokens set revoked_at=now() where identity_id=$1 and revoked_at is null', [
    id,
  ]);
  await tx.query(
    `update platform_approvals set revoked_at=now(),revoke_reason='executorRevoked'
     where executor_id=$1 and consumed_at is null and revoked_at is null`,
    [id],
  );
  // An order that nobody can carry out any more is not left open for a client to pay.
  await tx.query(
    `update platform_orders o set cancelled_at=now() from platform_approvals a
     where a.id=o.approval_id and a.executor_id=$1 and a.revoke_reason='executorRevoked' and a.consumed_at is null
       and o.cancelled_at is null and o.fulfilled_at is null`,
    [id],
  );
  await holdOperations(tx, 'executorRevoked', id);
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'identity.revoked',
    outcome: 'succeeded',
    after: { identity: id },
  });
}

export async function stopIdentity(tx: Transaction, operator: string, id: string, reason: string) {
  await identityOf(tx, id, 'for update');
  await tx.query('update platform_identities set stopped_at=now(),stopped_by=$2,stop_reason=$3 where id=$1', [
    id,
    operator,
    reason,
  ]);
  await holdOperations(tx, 'executorStopped', id);
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'identity.stopped',
    outcome: 'succeeded',
    reason,
    after: { identity: id },
  });
}

export async function liftIdentity(tx: Transaction, operator: string, id: string) {
  await identityOf(tx, id, 'for update');
  await tx.query(
    'update platform_identities set stopped_at=null,stopped_by=null,stop_reason=null where id=$1',
    [id],
  );
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'identity.resumed',
    outcome: 'succeeded',
    after: { identity: id },
  });
}
