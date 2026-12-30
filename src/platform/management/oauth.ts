import { createHash } from 'node:crypto';
import { z } from 'zod';
import { origin, type Transaction } from '../../db.ts';
import { ClientError } from '../../http.ts';
import { clientAddress, take } from '../../limits.ts';
import { digestOf, newToken, sameText } from '../../tokens.ts';
import { note, noteRefusal } from './audit.ts';
import { asNobody, asOperator, environment, scopes, type Scope } from './common.ts';
import type { Identity } from './identities.ts';
import { readSettings } from './policy.ts';

export const apiPath = '/api/platform/v1';
export const mcpUrl = () => `${origin}${apiPath}/mcp`;
/** A token is good for this service only, whichever of its two addresses the program names. */
const resources = () => [mcpUrl(), `${origin}${apiPath}`, origin];

export const serverMetadata = () => ({
  issuer: origin,
  authorization_endpoint: `${origin}/connect/assistant`,
  token_endpoint: `${origin}/api/platform/oauth/token`,
  revocation_endpoint: `${origin}/api/platform/oauth/revoke`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code', 'refresh_token', 'client_credentials'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
  revocation_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
  scopes_supported: [...scopes, 'offline_access'],
  authorization_response_iss_parameter_supported: true,
});
/** RFC 9728: the document of a resource with a path sits under that path. */
export const resourceMetadataUrl = () => `${origin}/.well-known/oauth-protected-resource${apiPath}/mcp`;
export const resourceMetadata = () => ({
  resource: mcpUrl(),
  authorization_servers: [origin],
  scopes_supported: scopes,
  bearer_methods_supported: ['header'],
});

export class OAuthError extends Error {
  status: number;
  error: string;
  constructor(error: string, status = 400) {
    super(error);
    this.error = error;
    this.status = status;
  }
}

const clientNamed = async (clientId: string) =>
  (await asNobody((tx) => tx.query<Identity>('select * from platform_client($1)', [clientId]))).rows[0] as
    Identity | undefined;

/** The program proves who it is with its secret, in the header or in the form. */
async function authenticate(headers: Headers, form: URLSearchParams) {
  const basic = headers.get('authorization')?.match(/^Basic ([A-Za-z0-9+/=]+)$/i)?.[1];
  const pair = basic ? Buffer.from(basic, 'base64').toString('utf8') : null;
  const colon = pair?.indexOf(':') ?? -1;
  const clientId = pair ? decodeURIComponent(pair.slice(0, colon)) : (form.get('client_id') ?? '');
  const secret = pair ? decodeURIComponent(pair.slice(colon + 1)) : (form.get('client_secret') ?? '');
  // By sender first, because the client ID is whatever the caller writes.
  const sender = await take(`token-from:${clientAddress(headers)}`, 300, 600);
  const { allowed } = sender.allowed
    ? await take(`token:${clientAddress(headers)}:${clientId.slice(0, 60)}`, 60, 600)
    : sender;
  if (!allowed) throw new OAuthError('temporarily_unavailable', 429);
  const identity = await clientNamed(clientId);
  if (
    !identity ||
    !sameText(digestOf(secret), identity.secret_digest) ||
    identity.environment !== environment()
  ) {
    await noteRefusal({
      actor: { id: identity?.id ?? 'unknown', kind: 'assistant' },
      action: 'token.refused',
      outcome: 'denied',
      reason: 'invalid_client',
    });
    throw new OAuthError('invalid_client', 401);
  }
  return identity;
}

const grantedScopes = (identity: Identity, asked: string | null): Scope[] => {
  const wanted = (asked ?? '').split(' ').filter((scope) => scope && scope !== 'offline_access');
  if (!wanted.length) return identity.scopes;
  if (wanted.some((scope) => !(identity.scopes as string[]).includes(scope)))
    throw new OAuthError('invalid_scope');
  return wanted as Scope[];
};
const checkResource = (resource: string | null) => {
  if (resource && !resources().includes(resource.replace(/\/$/, ''))) throw new OAuthError('invalid_target');
  return resource;
};

type Kind = 'code' | 'access' | 'refresh';
type Grant = {
  identity: Identity;
  family: string;
  scopes: Scope[];
  resource: string | null;
  operator: string | null;
  redirect?: string;
  challenge?: string;
};

async function mint(tx: Transaction, kind: Kind, seconds: number, grant: Grant) {
  const token = `${{ code: 'crmk', access: 'crma', refresh: 'crmr' }[kind]}_${newToken()}`;
  await tx.query(
    `insert into platform_tokens (digest,identity_id,kind,family,scopes,resource,redirect_uri,challenge,operator_id,expires_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,now()+make_interval(secs=>$10))`,
    [
      digestOf(token),
      grant.identity.id,
      kind,
      grant.family,
      grant.scopes,
      grant.resource,
      grant.redirect ?? null,
      grant.challenge ?? null,
      grant.operator,
      seconds,
    ],
  );
  return token;
}

async function issue(tx: Transaction, grant: Grant, refresh: boolean) {
  const { tokenMinutes } = await readSettings(tx);
  await tx.query('select drop_platform_tokens()');
  const access = await mint(tx, 'access', tokenMinutes * 60, grant);
  await note(tx, {
    actor: { id: grant.identity.id, kind: 'assistant' },
    action: 'token.issued',
    outcome: 'succeeded',
    after: { scopes: grant.scopes },
  });
  return {
    access_token: access,
    token_type: 'Bearer',
    expires_in: tokenMinutes * 60,
    scope: grant.scopes.join(' '),
    ...(refresh && { refresh_token: await mint(tx, 'refresh', 30 * 86_400, grant) }),
  };
}

type Found = {
  kind: Kind;
  family: string;
  scopes: Scope[];
  resource: string | null;
  redirect_uri: string | null;
  challenge: string | null;
  operator_id: string | null;
  expires_at: Date;
  used_at: Date | null;
  revoked_at: Date | null;
  identity: Identity;
};
async function lookUp(token: string): Promise<Found | undefined> {
  const { rows } = await asNobody((tx) =>
    tx.query<Omit<Found, 'identity'> & { identity: Identity }>(
      `select kind,family,scopes,resource,redirect_uri,challenge,operator_id,expires_at,used_at,revoked_at,
         to_jsonb((t.identity)) identity from platform_token($1) t`,
      [digestOf(token)],
    ),
  );
  return rows[0];
}
const revokeFamily = (owner: string, family: string) =>
  asOperator(owner, (tx) =>
    tx.query('update platform_tokens set revoked_at=now() where family=$1 and revoked_at is null', [family]),
  );

/** Takes a code or a refresh token once. A second use means it leaked, and everything from it ends. */
async function spend(tx: Transaction, token: string) {
  const { rows } = await tx.query(
    'update platform_tokens set used_at=now() where digest=$1 and used_at is null returning 1',
    [digestOf(token)],
  );
  return rows.length > 0;
}

export async function tokenEndpoint(headers: Headers, form: URLSearchParams) {
  const identity = await authenticate(headers, form);
  const grant = form.get('grant_type');
  const owner = identity.owner_id;
  const resource = checkResource(form.get('resource'));
  if (grant === 'client_credentials') {
    if (identity.connection !== 'server') throw new OAuthError('unauthorized_client');
    const granted = grantedScopes(identity, form.get('scope'));
    return asOperator(owner, (tx) =>
      issue(tx, { identity, family: crypto.randomUUID(), scopes: granted, resource, operator: null }, false),
    );
  }
  if (grant !== 'authorization_code' && grant !== 'refresh_token')
    throw new OAuthError('unsupported_grant_type');
  if (identity.connection !== 'oauth') throw new OAuthError('unauthorized_client');
  const code = grant === 'authorization_code';
  const token = form.get(code ? 'code' : 'refresh_token') ?? '';
  const found = await lookUp(token);
  if (!found || found.identity.id !== identity.id || found.kind !== (code ? 'code' : 'refresh'))
    throw new OAuthError('invalid_grant');
  if (found.revoked_at || new Date(found.expires_at).getTime() <= Date.now())
    throw new OAuthError('invalid_grant');
  if (code) {
    const verifier = form.get('code_verifier') ?? '';
    const answer = createHash('sha256').update(verifier).digest('base64url');
    if (!/^[\w.~-]{43,128}$/.test(verifier) || !sameText(answer, found.challenge ?? ''))
      throw new OAuthError('invalid_grant');
    if (form.get('redirect_uri') !== found.redirect_uri) throw new OAuthError('invalid_grant');
  }
  const issued = await asOperator(owner, async (tx) => {
    if (!(await spend(tx, token))) return null;
    // What the program may do now counts, not what it could when the person said yes.
    const still = found.scopes.filter((scope) => identity.scopes.includes(scope));
    const asked = code ? null : form.get('scope');
    const granted = asked ? grantedScopes({ ...identity, scopes: still }, asked) : still;
    return issue(
      tx,
      {
        identity,
        family: found.family,
        scopes: granted,
        resource: resource ?? found.resource,
        operator: found.operator_id,
      },
      true,
    );
  });
  if (!issued) {
    await revokeFamily(owner, found.family);
    await noteRefusal({
      actor: { id: identity.id, kind: 'assistant' },
      action: 'token.reused',
      outcome: 'denied',
      reason: grant,
    });
    throw new OAuthError('invalid_grant');
  }
  return issued;
}

export async function revokeEndpoint(headers: Headers, form: URLSearchParams) {
  const identity = await authenticate(headers, form);
  const found = await lookUp(form.get('token') ?? '');
  if (found && found.identity.id === identity.id) await revokeFamily(identity.owner_id, found.family);
  return {};
}

export const authorizeShape = z
  .object({
    response_type: z.literal('code'),
    client_id: z.string().max(100),
    redirect_uri: z.string().max(500),
    state: z.string().max(500).optional(),
    scope: z.string().max(1000).optional(),
    code_challenge: z.string().regex(/^[\w-]{43}$/),
    code_challenge_method: z.literal('S256'),
    resource: z.string().max(500).optional(),
  })
  .strict();
export type Authorize = z.infer<typeof authorizeShape>;

/** A program on this computer may use whichever port is free, as long as the rest matches what was registered. */
function registered(identity: Identity, uri: string) {
  if (identity.redirect_uris.includes(uri)) return true;
  try {
    const asked = new URL(uri);
    if (asked.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(asked.hostname))
      return false;
    return identity.redirect_uris.some((one) => {
      const known = new URL(one);
      return (
        known.protocol === 'http:' &&
        known.hostname === asked.hostname &&
        known.pathname === asked.pathname &&
        known.search === asked.search
      );
    });
  } catch {
    return false;
  }
}

/** What the person is asked to allow. Nothing is sent back to an address that was not registered. */
export async function authorizeRequest(query: Authorize) {
  const identity = await clientNamed(query.client_id);
  if (!identity || identity.connection !== 'oauth' || identity.environment !== environment())
    throw new ClientError(404, 'unknownProgram');
  if (!registered(identity, query.redirect_uri)) throw new ClientError(400, 'unknownRedirect');
  try {
    checkResource(query.resource ?? null);
    return { identity, scopes: grantedScopes(identity, query.scope ?? null) };
  } catch (error) {
    if (error instanceof OAuthError) throw new ClientError(400, error.error);
    throw error;
  }
}

/** Where the browser goes after the person answered, with a code when they said yes. */
export async function answerRequest(operator: string, query: Authorize, allow: boolean) {
  const { identity, scopes: granted } = await authorizeRequest(query);
  const back = new URL(query.redirect_uri);
  if (query.state !== undefined) back.searchParams.set('state', query.state);
  back.searchParams.set('iss', origin);
  await asOperator(operator, async (tx) => {
    if (allow)
      back.searchParams.set(
        'code',
        await mint(tx, 'code', 300, {
          identity,
          family: crypto.randomUUID(),
          scopes: granted,
          resource: query.resource ?? null,
          operator,
          redirect: query.redirect_uri,
          challenge: query.code_challenge,
        }),
      );
    else back.searchParams.set('error', 'access_denied');
    await note(tx, {
      actor: { id: operator, kind: 'operator' },
      action: allow ? 'consent.allowed' : 'consent.refused',
      outcome: 'succeeded',
      after: { identity: identity.id, scopes: granted },
    });
  });
  return { redirect: back.toString() };
}

export type Caller = { identity: Identity; scopes: Scope[] };

/** Who calls, from the token. Every request reads the database, so a revoked program stops at once. */
export async function bearer(headers: Headers): Promise<Caller> {
  const token = headers.get('authorization')?.match(/^Bearer (crma_[0-9a-f]{64})$/)?.[1];
  const found = token ? await lookUp(token) : undefined;
  if (
    !found ||
    found.kind !== 'access' ||
    found.revoked_at ||
    new Date(found.expires_at).getTime() <= Date.now() ||
    found.identity.environment !== environment()
  )
    throw new ClientError(401, 'invalidToken');
  const { identity } = found;
  return { identity, scopes: found.scopes.filter((scope) => identity.scopes.includes(scope)) };
}
