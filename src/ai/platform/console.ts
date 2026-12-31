import { z } from 'zod';
import { audit } from '../../access.ts';
import { scoped, type Transaction } from '../../db.ts';
import { ClientError, uuid } from '../../http.ts';
import { limit } from '../../limits.ts';
import { onlyOperators } from '../../operators.ts';
import { open, seal } from '../../vault.ts';
import { note } from '../../platform/management/audit.ts';
import {
  cliCatalogue,
  cliConfigured,
  cliLoginCancel,
  cliLoginComplete,
  cliLoginPoll,
  cliLoginStart,
  cliLogout,
  cliStatus,
  platformCliProfile,
  type CliProvider,
} from '../linked/cli.ts';
import { catalogueForKey, validateKey, type GatewayProvider } from '../linked/gateways.ts';
import {
  catalogue,
  keyCredential,
  type LinkedModel,
  LinkedFailure,
  me,
  origin,
  pollDevice,
  revoke,
  startDevice,
} from '../linked/opencode.ts';
import {
  effortSchema,
  effortValues,
  isCliProvider,
  isProvider,
  linkedProviderIds,
  providerInfo,
  type Effort,
  type LinkedProviderId,
} from '../linked/providers.ts';
import { openPlatformCredential, sealPlatformCredential, platformCredentialFor } from './credentials.ts';

const providerEnum = z.enum(linkedProviderIds);
const modelPattern = z
  .string()
  .trim()
  .regex(/^[\w.:/@~-]{1,200}$/);
const keyPattern = z
  .string()
  .trim()
  .regex(/^[\x21-\x7e]{8,2000}$/);
export const routingFeatures = [
  'draft_reply',
  'draft_comment',
  'check_reply',
  'agent_reply',
  'profile_trial',
] as const;
export type RoutingFeature = (typeof routingFeatures)[number];

const override = z
  .object({
    feature: z.enum(routingFeatures),
    provider: providerEnum,
    model: modelPattern,
    effort: effortSchema.nullable(),
  })
  .strict();

export const operatorAiAction = z.discriminatedUnion('action', [
  z
    .object({ action: z.literal('platform-start'), provider: providerEnum, method: z.enum(['oauth', 'cli']) })
    .strict(),
  z
    .object({
      action: z.literal('platform-complete'),
      state: uuid,
      code: z
        .string()
        .trim()
        .regex(/^[\x21-\x7e]{2,4000}$/),
    })
    .strict(),
  z.object({ action: z.literal('platform-poll'), state: uuid }).strict(),
  z.object({ action: z.literal('platform-cancel'), state: uuid }).strict(),
  z.object({ action: z.literal('platform-key'), provider: providerEnum, key: keyPattern }).strict(),
  z.object({ action: z.literal('platform-disconnect'), id: uuid }).strict(),
  z.object({ action: z.literal('platform-pause'), id: uuid, paused: z.boolean() }).strict(),
  z.object({ action: z.literal('platform-refresh'), id: uuid }).strict(),
  z.object({ action: z.literal('platform-priority'), id: uuid, direction: z.enum(['up', 'down']) }).strict(),
  z
    .object({
      action: z.literal('default-save'),
      provider: providerEnum.nullable(),
      model: modelPattern.nullable(),
      effort: effortSchema.nullable(),
    })
    .strict(),
  z
    .object({
      action: z.literal('client-save'),
      workspace: uuid,
      pool: z.enum(['platform', 'own']),
      provider: providerEnum.nullable(),
      model: modelPattern.nullable(),
      effort: effortSchema.nullable(),
      overrides: z.array(override).max(routingFeatures.length),
    })
    .strict(),
  z.object({ action: z.literal('client-reset'), workspace: uuid }).strict(),
  z.object({ action: z.literal('client-read'), workspace: uuid }).strict(),
]);
export type OperatorAiAction = z.infer<typeof operatorAiAction>;

export type PlatformAccountView = {
  id: string;
  provider: LinkedProviderId;
  kind: 'api_key' | 'oauth' | 'cli';
  label: string;
  externalId: string | null;
  status: 'active' | 'needs_reconnect' | 'disconnected';
  paused: boolean;
  failure: string | null;
  failedAt: string | null;
  keyHint: string;
  priority: number;
  connectedAt: string;
  expiresAt: string | null;
  models: { id: string; name: string; featured: boolean; contextLimit: number | null }[];
};
export type PlatformModelView = {
  id: string;
  name: string;
  provider: LinkedProviderId;
  featured: boolean;
  contextLimit: number | null;
  accountId: string;
};
export type ClientRoutingView = {
  id: string;
  name: string;
  assigned: boolean;
  pool: 'platform' | 'own';
  provider: LinkedProviderId | null;
  model: string | null;
  effort: Effort | null;
  overrides: number;
};
export type OperatorAiView = {
  cliAvailable: boolean;
  accounts: PlatformAccountView[];
  providers: {
    id: LinkedProviderId;
    name: string;
    methods: ('api_key' | 'oauth' | 'cli')[];
    models: PlatformModelView[];
    cliAvailable: boolean;
  }[];
  default: { provider: LinkedProviderId | null; model: string | null; effort: Effort | null };
  clients: ClientRoutingView[];
};
export type ClientRoutingDetail = {
  workspace: string;
  assigned: boolean;
  pool: 'platform' | 'own';
  provider: LinkedProviderId | null;
  model: string | null;
  effort: Effort | null;
  features: { feature: RoutingFeature; provider: LinkedProviderId; model: string; effort: Effort | null }[];
};

const providerOrder = `case provider ${linkedProviderIds.map((id, at) => `when '${id}' then ${at}`).join(' ')} else 99 end`;

type AccountRow = {
  id: string;
  provider: LinkedProviderId;
  credential_kind: 'api_key' | 'oauth' | 'cli';
  external_id: string | null;
  label: string;
  status: 'active' | 'needs_reconnect' | 'disconnected';
  secret: string | null;
  key_hint: string;
  expires_at: Date | null;
  paused_at: Date | null;
  failure: string | null;
  failed_at: Date | null;
  priority: number;
  connected_at: Date;
};
const accountFields =
  'id,provider,credential_kind,external_id,label,status,secret,key_hint,expires_at,paused_at,failure,failed_at,priority,connected_at';

async function requireOperator(tx: Transaction) {
  await onlyOperators(tx);
}

const effortOf = (value: string | null): Effort | null =>
  value && (effortValues as readonly string[]).includes(value) ? (value as Effort) : null;

async function replacePlatformModels(tx: Transaction, accountId: string, models: LinkedModel[]) {
  await tx.query('delete from platform_ai_models where account_id=$1', [accountId]);
  for (const model of models) {
    await tx.query(
      `insert into platform_ai_models (account_id,model_id,name,tier,audio,featured,context_limit,metadata)
       values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
      [
        accountId,
        model.id,
        model.name,
        model.tier,
        model.audio,
        model.featured,
        model.contextLimit,
        JSON.stringify(model.metadata ?? {}),
      ],
    );
  }
}

async function readAccountViews(tx: Transaction): Promise<PlatformAccountView[]> {
  const { rows: accounts } = await tx.query<AccountRow & { created: Date }>(
    `select ${accountFields},connected_at "created" from platform_ai_accounts
     where status<>'disconnected' order by ${providerOrder},priority,connected_at,id`,
  );
  const { rows: models } = await tx.query<{
    account_id: string;
    model_id: string;
    name: string;
    featured: boolean;
    context_limit: number | null;
  }>(
    `select account_id,model_id,name,featured,context_limit from platform_ai_models
     order by featured desc,lower(name),model_id`,
  );
  return accounts.map((row) => ({
    id: row.id,
    provider: row.provider,
    kind: row.credential_kind,
    label: row.label,
    externalId: row.external_id,
    status: row.status,
    paused: !!row.paused_at,
    failure: row.failure,
    failedAt: row.failed_at ? row.failed_at.toISOString() : null,
    keyHint: row.key_hint,
    priority: row.priority,
    connectedAt: row.connected_at.toISOString(),
    expiresAt: row.expires_at ? row.expires_at.toISOString() : null,
    models: models
      .filter((model) => model.account_id === row.id)
      .map((model) => ({
        id: model.model_id,
        name: model.name,
        featured: model.featured,
        contextLimit: model.context_limit,
      })),
  }));
}

async function readOperator(tx: Transaction): Promise<OperatorAiView> {
  const accounts = await readAccountViews(tx);
  const { rows: settings } = await tx.query<{
    default_provider: string | null;
    default_model_id: string | null;
    default_effort: string | null;
  }>('select default_provider,default_model_id,default_effort from platform_ai_settings where id');
  const { rows: models } = await tx.query<{
    id: string;
    name: string;
    provider: LinkedProviderId;
    featured: boolean;
    context_limit: number | null;
    account_id: string;
  }>(
    `select distinct on (a.provider,m.model_id) m.model_id id,m.name,a.provider,m.featured,m.context_limit,m.account_id
     from platform_ai_accounts a join platform_ai_models m on m.account_id=a.id
     where a.status='active' and a.paused_at is null
     order by a.provider,m.model_id,a.priority,a.connected_at`,
  );
  const providers = linkedProviderIds.map((id) => ({
    id,
    name: providerInfo[id].name,
    methods: providerInfo[id].methods,
    cliAvailable: isCliProvider(id) ? cliConfigured() : true,
    models: models
      .filter((model) => model.provider === id)
      .map((model) => ({
        id: model.id,
        name: model.name,
        provider: model.provider,
        featured: model.featured,
        contextLimit: model.context_limit,
        accountId: model.account_id,
      }))
      .sort(
        (a, b) =>
          Number(b.featured) - Number(a.featured) ||
          a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
          a.id.localeCompare(b.id),
      ),
  }));
  const { rows: clients } = await tx.query<ClientRoutingView>(
    `select b.id,b.name,coalesce(r.assigned,false) assigned,coalesce(r.pool,'platform') pool,
       r.provider,r.model_id model,r.effort,coalesce(r.overrides,0)::int overrides
     from operator_businesses('') b left join operator_ai_routing() r on r.workspace_id=b.id
     order by lower(b.name),b.id`,
  );
  const settingsRow = settings[0];
  return {
    cliAvailable: cliConfigured(),
    accounts,
    providers,
    default: {
      provider:
        settingsRow?.default_provider && isProvider(settingsRow.default_provider)
          ? settingsRow.default_provider
          : null,
      model: settingsRow?.default_model_id ?? null,
      effort: effortOf(settingsRow?.default_effort ?? null),
    },
    clients,
  };
}

export async function readAiConsole(operator: string): Promise<OperatorAiView> {
  return scoped(operator, '', async (tx) => {
    await requireOperator(tx);
    return readOperator(tx);
  });
}

export async function readClientRouting(operator: string, workspace: string): Promise<ClientRoutingDetail> {
  uuid.parse(workspace);
  return scoped(operator, workspace, async (tx) => {
    await requireOperator(tx);
    const { rows } = await tx.query<{
      pool: string;
      provider: string | null;
      model_id: string | null;
      effort: string | null;
      assigned: boolean;
    }>(
      `select coalesce((select pool from workspace_ai_routing limit 1),'platform') pool,
         (select provider from workspace_ai_routing limit 1) provider,
         (select model_id from workspace_ai_routing limit 1) model_id,
         (select effort from workspace_ai_routing limit 1) effort,
         exists (select 1 from workspace_ai_routing) assigned`,
    );
    const { rows: features } = await tx.query<{
      feature: RoutingFeature;
      provider: LinkedProviderId;
      model_id: string;
      effort: string | null;
    }>('select feature,provider,model_id,effort from workspace_ai_feature_routing order by feature');
    return {
      workspace,
      assigned: rows[0].assigned,
      pool: rows[0].pool === 'own' ? 'own' : 'platform',
      provider: rows[0].provider && isProvider(rows[0].provider) ? rows[0].provider : null,
      model: rows[0].model_id,
      effort: effortOf(rows[0].effort),
      features: features.map((row) => ({
        feature: row.feature,
        provider: row.provider,
        model: row.model_id,
        effort: effortOf(row.effort),
      })),
    };
  });
}

async function hasPlatformModel(tx: Transaction, provider: string, model: string) {
  const { rows } = await tx.query(
    `select 1 from platform_ai_accounts a join platform_ai_models m on m.account_id=a.id and m.model_id=$2
     where a.provider=$1 and a.status='active' and a.paused_at is null limit 1`,
    [provider, model],
  );
  return rows.length > 0;
}

async function storePlatformAccount(
  operator: string,
  input: {
    provider: LinkedProviderId;
    credential: Awaited<ReturnType<typeof openPlatformCredential>> | { kind: 'cli'; profile: string };
    identity: { label: string; externalId: string | null };
    models: LinkedModel[];
    keyHint: string;
  },
) {
  const id = crypto.randomUUID();
  const sealed = await sealPlatformCredential(id, input.credential);
  const expires = input.credential.kind === 'oauth' ? new Date(input.credential.expires) : null;
  await scoped(operator, '', async (tx) => {
    await requireOperator(tx);
    const { rows: order } = await tx.query<{ next: number }>(
      'select coalesce(max(priority),0)+10 next from platform_ai_accounts where provider=$1',
      [input.provider],
    );
    await tx.query(
      `insert into platform_ai_accounts (id,provider,credential_kind,external_id,label,status,secret,key_hint,expires_at,
         priority,connected_by)
       values ($1,$2,$3,$4,$5,'active',$6,$7,$8,$9,$10)`,
      [
        id,
        input.provider,
        input.credential.kind,
        input.identity.externalId,
        input.identity.label,
        sealed,
        input.keyHint,
        expires,
        order[0]?.next ?? 10,
        operator,
      ],
    );
    await replacePlatformModels(tx, id, input.models);
    await note(tx, {
      actor: { id: operator, kind: 'operator' },
      action: 'ai.account_connected',
      outcome: 'succeeded',
      after: { provider: input.provider, kind: input.credential.kind, label: input.identity.label },
    });
  });
  return id;
}

const signInSeal = (state: string) => `platform-ai-signin:${state}`;

async function platformStart(operator: string, provider: LinkedProviderId, method: 'oauth' | 'cli') {
  await limit('connection', operator);
  const state = crypto.randomUUID();
  if (provider === 'opencode' && method === 'oauth') {
    const device = await startDevice().catch((error) => {
      if (error instanceof LinkedFailure && error.code !== 'signin')
        throw new ClientError(502, 'aiUnreachable');
      throw new ClientError(409, 'aiSignIn');
    });
    const sealed = await seal(
      signInSeal(state),
      JSON.stringify({ provider, method, deviceCode: device.deviceCode }),
    );
    await scoped(operator, '', async (tx) => {
      await requireOperator(tx);
      await tx.query(
        `insert into platform_ai_sign_ins (id,user_id,provider,method,secret,expires_at)
         values ($1,$2,$3,$4,$5,now()+make_interval(secs=>$6))`,
        [state, operator, provider, 'oauth', sealed, device.expiresIn],
      );
    });
    return {
      state,
      url: device.url,
      code: device.userCode,
      input: 'none' as const,
      expiresIn: device.expiresIn,
      interval: device.interval,
    };
  }
  if (!isCliProvider(provider) || method !== 'cli') throw new ClientError(409, 'aiSignIn');
  if (!cliConfigured()) throw new ClientError(409, 'aiCliMissing');
  const profile = platformCliProfile(state);
  let login;
  try {
    login = await cliLoginStart(provider, profile);
  } catch (error) {
    if (error instanceof LinkedFailure && error.status === 503) throw new ClientError(409, 'aiCliMissing');
    if (error instanceof LinkedFailure && (error.code === 'signin' || error.status === 400))
      throw new ClientError(409, 'aiSignIn');
    throw new ClientError(502, 'aiUnreachable');
  }
  const sealed = await seal(
    signInSeal(state),
    JSON.stringify({ provider, method: 'cli', profile, cliState: login.state }),
  );
  await scoped(operator, '', async (tx) => {
    await requireOperator(tx);
    await tx.query(
      `insert into platform_ai_sign_ins (id,user_id,provider,method,secret,expires_at)
       values ($1,$2,$3,$4,$5,now()+make_interval(secs=>$6))`,
      [state, operator, provider, 'cli', sealed, login.expiresIn],
    );
  });
  return {
    state,
    url: login.url,
    code: login.code ?? '',
    input: login.input,
    expiresIn: login.expiresIn,
    interval: 3,
  };
}

type PendingRow = { provider: LinkedProviderId; method: 'oauth' | 'cli'; secret: string };

async function platformPending(
  operator: string,
  state: string,
): Promise<{ provider: LinkedProviderId; method: 'oauth' | 'cli'; payload: any }> {
  return scoped(operator, '', async (tx) => {
    await requireOperator(tx);
    const { rows } = await tx.query<PendingRow>(
      'select provider,method,secret from platform_ai_sign_ins where id=$1 and user_id=$2 and expires_at>now()',
      [state, operator],
    );
    if (!rows[0]) throw new ClientError(409, 'aiSignIn');
    const payload = JSON.parse(await open(signInSeal(state), rows[0].secret));
    return { provider: rows[0].provider, method: rows[0].method, payload };
  });
}

const dropSignIn = (state: string) =>
  scoped('', '', (tx) => tx.query('delete from platform_ai_sign_ins where id=$1', [state]));

async function platformComplete(operator: string, state: string, code: string) {
  const { payload } = await platformPending(operator, state);
  if (!payload.cliState) throw new ClientError(409, 'aiSignIn');
  try {
    await cliLoginComplete(payload.cliState, code);
  } catch (error) {
    if (error instanceof LinkedFailure && error.code === 'signin') throw new ClientError(409, 'aiSignIn');
    throw new ClientError(502, 'aiUnreachable');
  }
  return { ok: true };
}

async function platformPoll(operator: string, state: string) {
  const { provider, payload } = await platformPending(operator, state);
  if (provider === 'opencode') {
    let result;
    try {
      result = await pollDevice(payload.deviceCode ?? '');
    } catch (error) {
      if (error instanceof LinkedFailure && error.code === 'signin') {
        await dropSignIn(state);
        throw new ClientError(409, 'aiSignIn');
      }
      throw new ClientError(502, 'aiUnreachable');
    }
    if ('pending' in result) return { status: 'pending' as const, slow: result.pending === 'slow' };
    let models: LinkedModel[] = [];
    let identity: { label: string; externalId: string | null } = { label: 'OpenCode', externalId: null };
    try {
      models = await catalogue(result.done);
      identity = await me(result.done);
    } catch {
      throw new ClientError(502, 'aiUnreachable');
    }
    await storePlatformAccount(operator, {
      provider,
      credential: result.done,
      identity,
      models,
      keyHint: '',
    });
    await dropSignIn(state);
    return { status: 'connected' as const, view: await readAiConsole(operator) };
  }
  if (!isCliProvider(provider) || !payload.profile || !payload.cliState)
    throw new ClientError(409, 'aiSignIn');
  let result;
  try {
    result = await cliLoginPoll(payload.cliState);
  } catch {
    throw new ClientError(502, 'aiUnreachable');
  }
  if (result.status === 'pending') return { status: 'pending' as const, slow: false };
  if (result.status !== 'connected') {
    await dropSignIn(state);
    throw new ClientError(409, 'aiSignIn');
  }
  let models: LinkedModel[] = [];
  try {
    models = await cliCatalogue(provider as CliProvider, payload.profile);
  } catch {
    models = [];
  }
  await storePlatformAccount(operator, {
    provider,
    credential: { kind: 'cli', profile: payload.profile },
    identity: { label: result.label || providerInfo[provider].name, externalId: result.externalId },
    models,
    keyHint: '',
  });
  await dropSignIn(state);
  return { status: 'connected' as const, view: await readAiConsole(operator) };
}

async function platformCancel(operator: string, state: string) {
  // Ends the helper's login process too, so no stale polling is left behind.
  const pending = await platformPending(operator, state).catch(() => undefined);
  if (pending?.payload?.cliState) await cliLoginCancel(pending.payload.cliState);
  await dropSignIn(state);
  return { ok: true };
}

async function platformKey(operator: string, provider: LinkedProviderId, key: string) {
  await limit('connection', operator);
  let identity: { label: string; externalId: string | null };
  let models: LinkedModel[];
  try {
    if (provider === 'opencode') {
      const credential = keyCredential(key);
      identity = await me(credential);
      models = await catalogue(credential);
    } else {
      identity = await validateKey(provider as GatewayProvider, key);
      models = await catalogueForKey(provider as GatewayProvider, key);
    }
  } catch (error) {
    if (error instanceof LinkedFailure) {
      if (error.status === 401 || error.status === 403 || error.code === 'key')
        throw new ClientError(409, 'aiKey');
      if (error.code === 'unreachable') throw new ClientError(502, 'aiUnreachable');
      throw new ClientError(502, 'aiUnreachable');
    }
    throw new ClientError(502, 'aiUnreachable');
  }
  await storePlatformAccount(operator, {
    provider,
    credential: keyCredential(key),
    identity,
    models,
    keyHint: key.slice(-4),
  });
  return readAiConsole(operator);
}

async function platformDisconnect(operator: string, id: string) {
  const account = await scoped(operator, '', async (tx) => {
    await requireOperator(tx);
    const { rows } = await tx.query<AccountRow>(
      `select ${accountFields} from platform_ai_accounts where id=$1 for update`,
      [id],
    );
    const row = rows[0];
    if (!row || row.status === 'disconnected') throw new ClientError(404, 'missing');
    await tx.query(
      `update platform_ai_accounts set status='disconnected',secret=null,key_hint='',expires_at=null,
         paused_at=null,failure=null,failed_at=null,updated_at=now() where id=$1`,
      [id],
    );
    await tx.query('delete from platform_ai_models where account_id=$1', [id]);
    await note(tx, {
      actor: { id: operator, kind: 'operator' },
      action: 'ai.account_disconnected',
      outcome: 'succeeded',
      after: { provider: row.provider, label: row.label },
    });
    return row;
  });
  if (account.secret) {
    try {
      const credential = await openPlatformCredential(account.id, account.secret);
      if (credential.kind === 'oauth') await revoke(credential);
      if (credential.kind === 'cli' && isCliProvider(account.provider))
        await cliLogout(account.provider, credential.profile);
    } catch {
      // The account is already gone from the pool.
    }
  }
  return readAiConsole(operator);
}

async function platformPause(operator: string, id: string, paused: boolean) {
  await scoped(operator, '', async (tx) => {
    await requireOperator(tx);
    const { rows } = await tx.query<{ id: string }>(
      `update platform_ai_accounts set paused_at=case when $1::boolean then coalesce(paused_at,now()) end,
         updated_at=now() where id=$2 and status='active' returning id`,
      [paused, id],
    );
    if (!rows.length) throw new ClientError(409, 'aiNotConnected');
    await note(tx, {
      actor: { id: operator, kind: 'operator' },
      action: paused ? 'ai.account_paused' : 'ai.account_resumed',
      outcome: 'succeeded',
      after: { account: id },
    });
  });
  return readAiConsole(operator);
}

async function refreshModels(
  operator: string,
  account: AccountRow,
  credential: Awaited<ReturnType<typeof openPlatformCredential>>,
) {
  if (account.provider === 'opencode') {
    if (credential.kind === 'cli') throw new LinkedFailure(401, 'key');
    return catalogue(credential);
  }
  if (isCliProvider(account.provider)) {
    if (credential.kind !== 'cli') throw new LinkedFailure(401, 'key');
    const about = await cliStatus(account.provider, credential.profile);
    if (!about.connected) throw new LinkedFailure(401, 'key');
    return cliCatalogue(account.provider, credential.profile);
  }
  if (credential.kind !== 'api_key') throw new LinkedFailure(401, 'key');
  return catalogueForKey(account.provider as GatewayProvider, credential.key);
}

async function platformRefresh(operator: string, id: string) {
  const account = await scoped(operator, '', async (tx) => {
    await requireOperator(tx);
    return (await tx.query<AccountRow>(`select ${accountFields} from platform_ai_accounts where id=$1`, [id]))
      .rows[0];
  });
  if (!account) throw new ClientError(409, 'aiNotConnected');
  if (account.status === 'active' && account.secret) {
    try {
      const { credential, secret } = await platformCredentialFor({ id: account.id, secret: account.secret });
      const models = await refreshModels(operator, account, credential);
      await scoped(operator, '', async (tx) => {
        await requireOperator(tx);
        const { rows } = await tx.query(
          'update platform_ai_accounts set updated_at=now() where id=$1 and secret=$2 returning 1',
          [account.id, secret],
        );
        if (rows.length) await replacePlatformModels(tx, account.id, models);
      });
    } catch (error) {
      if (error instanceof LinkedFailure && (error.status === 401 || error.code === 'key')) {
        await scoped('', '', (tx) =>
          tx.query(
            "update platform_ai_accounts set status='needs_reconnect',secret=null,failure='aiKey',failed_at=now(),updated_at=now() where id=$1 and status='active' and secret=$2",
            [account.id, account.secret],
          ),
        );
        throw new ClientError(409, 'aiKey');
      }
      if (error instanceof ClientError) throw error;
      throw new ClientError(502, 'aiUnreachable');
    }
  }
  return readAiConsole(operator);
}

async function platformPriority(operator: string, id: string, direction: 'up' | 'down') {
  await scoped(operator, '', async (tx) => {
    await requireOperator(tx);
    const target = (
      await tx.query<{ id: string; provider: string; priority: number }>(
        "select id,provider,priority from platform_ai_accounts where id=$1 and status<>'disconnected' for update",
        [id],
      )
    ).rows[0];
    if (!target) throw new ClientError(404, 'missing');
    const { rows: siblings } = await tx.query<{ id: string; priority: number }>(
      `select id,priority from platform_ai_accounts where provider=$1 and status<>'disconnected' and id<>$2
       order by priority,connected_at,id`,
      [target.provider, id],
    );
    const ordered = [...siblings, { id: target.id, priority: target.priority }].sort(
      (a, b) => a.priority - b.priority,
    );
    const at = ordered.findIndex((row) => row.id === id);
    const swapWith = direction === 'up' ? at - 1 : at + 1;
    if (swapWith < 0 || swapWith >= ordered.length) return;
    [ordered[at], ordered[swapWith]] = [ordered[swapWith], ordered[at]];
    for (let index = 0; index < ordered.length; index++)
      await tx.query('update platform_ai_accounts set priority=$2,updated_at=now() where id=$1', [
        ordered[index].id,
        index * 10,
      ]);
  });
  return readAiConsole(operator);
}

async function saveDefault(
  operator: string,
  provider: LinkedProviderId | null,
  model: string | null,
  effort: Effort | null,
) {
  if ((provider === null) !== (model === null)) throw new ClientError(409, 'aiModel');
  await scoped(operator, '', async (tx) => {
    await requireOperator(tx);
    if (provider && model && !(await hasPlatformModel(tx, provider, model)))
      throw new ClientError(409, 'aiModel');
    const before = (
      await tx.query<{
        default_provider: string | null;
        default_model_id: string | null;
        default_effort: string | null;
      }>('select default_provider,default_model_id,default_effort from platform_ai_settings where id')
    ).rows[0];
    await tx.query(
      `update platform_ai_settings set default_provider=$1,default_model_id=$2,default_effort=$3,
         updated_by=$4,updated_at=now() where id`,
      [provider, provider ? model : null, provider ? effort : null, operator],
    );
    await note(tx, {
      actor: { id: operator, kind: 'operator' },
      action: 'ai.platform_default',
      outcome: 'succeeded',
      before: {
        provider: before?.default_provider ?? null,
        model: before?.default_model_id ?? null,
        effort: before?.default_effort ?? null,
      },
      after: { provider, model: provider ? model : null, effort: provider ? effort : null },
    });
  });
  return readAiConsole(operator);
}

async function saveClient(operator: string, action: Extract<OperatorAiAction, { action: 'client-save' }>) {
  const { workspace, pool } = action;
  await scoped(operator, workspace, async (tx) => {
    await requireOperator(tx);
    const { rows: exists } = await tx.query('select 1 from workspaces where id=$1', [workspace]);
    if (!exists.length) throw new ClientError(404, 'missing');
    const before = (
      await tx.query<{
        pool: string;
        provider: string | null;
        model_id: string | null;
        effort: string | null;
      }>('select pool,provider,model_id,effort from workspace_ai_routing')
    ).rows[0];
    if (pool === 'own') {
      await tx.query(
        `insert into workspace_ai_routing (workspace_id,pool,provider,model_id,effort,updated_by)
         values ($1,'own',null,null,null,$2)
         on conflict (workspace_id) do update set pool='own',provider=null,model_id=null,effort=null,
           updated_by=excluded.updated_by,updated_at=now()`,
        [workspace, operator],
      );
      await tx.query('delete from workspace_ai_feature_routing');
    } else {
      if ((action.provider === null) !== (action.model === null)) throw new ClientError(409, 'aiModel');
      if (action.provider && action.model && !(await hasPlatformModel(tx, action.provider, action.model)))
        throw new ClientError(409, 'aiModel');
      const seen = new Set<string>();
      for (const row of action.overrides) {
        if (seen.has(row.feature)) throw new ClientError(409, 'aiModel');
        seen.add(row.feature);
        if (!(await hasPlatformModel(tx, row.provider, row.model))) throw new ClientError(409, 'aiModel');
      }
      await tx.query(
        `insert into workspace_ai_routing (workspace_id,pool,provider,model_id,effort,updated_by)
         values ($1,'platform',$2,$3,$4,$5)
         on conflict (workspace_id) do update set pool='platform',provider=excluded.provider,model_id=excluded.model_id,
           effort=excluded.effort,updated_by=excluded.updated_by,updated_at=now()`,
        [
          workspace,
          action.provider,
          action.provider ? action.model : null,
          action.provider ? action.effort : null,
          operator,
        ],
      );
      await tx.query('delete from workspace_ai_feature_routing');
      for (const row of action.overrides)
        await tx.query(
          `insert into workspace_ai_feature_routing (workspace_id,feature,provider,model_id,effort,updated_by)
           values ($1,$2,$3,$4,$5,$6)`,
          [workspace, row.feature, row.provider, row.model, row.effort, operator],
        );
    }
    await note(tx, {
      actor: { id: operator, kind: 'operator' },
      action: 'ai.client_routing',
      business: workspace,
      outcome: 'succeeded',
      before: before
        ? { pool: before.pool, provider: before.provider, model: before.model_id, effort: before.effort }
        : {},
      after: {
        pool,
        provider: pool === 'platform' ? action.provider : null,
        model: pool === 'platform' ? action.model : null,
        effort: pool === 'platform' ? action.effort : null,
        overrides: pool === 'platform' ? action.overrides.length : 0,
      },
    });
    await audit(tx, workspace, operator, 'operator.ai_routing', workspace, {
      after: { pool, overrides: pool === 'platform' ? action.overrides.length : 0 },
    });
  });
  return readClientRouting(operator, workspace);
}

async function resetClient(operator: string, workspace: string) {
  await scoped(operator, workspace, async (tx) => {
    await requireOperator(tx);
    await tx.query('delete from workspace_ai_routing');
    await tx.query('delete from workspace_ai_feature_routing');
    await note(tx, {
      actor: { id: operator, kind: 'operator' },
      action: 'ai.client_routing_reset',
      business: workspace,
      outcome: 'succeeded',
    });
    await audit(tx, workspace, operator, 'operator.ai_routing_reset', workspace);
  });
  return readClientRouting(operator, workspace);
}

/** One operator action on the platform pool or a client's routing. Operator login and the audit trail are the gate. */
export async function actOperatorAi(operator: string, action: OperatorAiAction) {
  switch (action.action) {
    case 'platform-start':
      return platformStart(operator, action.provider, action.method);
    case 'platform-complete':
      return platformComplete(operator, action.state, action.code);
    case 'platform-poll':
      return platformPoll(operator, action.state);
    case 'platform-cancel':
      return platformCancel(operator, action.state);
    case 'platform-key':
      return platformKey(operator, action.provider, action.key);
    case 'platform-disconnect':
      return platformDisconnect(operator, action.id);
    case 'platform-pause':
      return platformPause(operator, action.id, action.paused);
    case 'platform-refresh':
      return platformRefresh(operator, action.id);
    case 'platform-priority':
      return platformPriority(operator, action.id, action.direction);
    case 'default-save':
      return saveDefault(operator, action.provider, action.model, action.effort);
    case 'client-save':
      return saveClient(operator, action);
    case 'client-reset':
      return resetClient(operator, action.workspace);
    case 'client-read':
      return readClientRouting(operator, action.workspace);
  }
}
