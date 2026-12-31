import { z } from 'zod';
import { audit, leadsAll, membership } from '../../access.ts';
import { scoped, type Transaction } from '../../db.ts';
import { ClientError, uuid } from '../../http.ts';
import { limit } from '../../limits.ts';
import { open, seal } from '../../vault.ts';
import { type FeatureId, featureRows, featureUsability } from '../features.ts';
import { endPasses, holdTopics } from '../versions.ts';
import { holdBack, holdBackFrom } from '../mode.ts';
import { effectivePool, platformRoute, platformUsability } from '../platform/routing.ts';
import {
  credentialFor,
  linkedSealFor,
  openCredential,
  sealCredential,
  type AccountCredential,
} from './credentials.ts';
import {
  cliCatalogue,
  cliConfigured,
  cliLoginComplete,
  cliLoginPoll,
  cliLoginStart,
  cliLogout,
  cliStatus,
  platformCliProfile,
  workspaceCliProfile,
  type CliProvider,
} from './cli.ts';
import { catalogueForKey, validateKey, type GatewayProvider } from './gateways.ts';
import {
  catalogue,
  freeModels,
  keyCredential,
  type Identity,
  type LinkedModel,
  LinkedFailure,
  me,
  type Meters,
  origin,
  pollDevice,
  type StoredCredential,
  startDevice,
  usage,
  revoke,
} from './opencode.ts';
import {
  effortSchema,
  isCliProvider,
  isProvider,
  linkedProviderIds,
  providerInfo,
  type Effort,
  type LinkedMethod,
  type LinkedProviderId,
} from './providers.ts';

const providerEnum = z.enum(linkedProviderIds);

export const linkedAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), provider: providerEnum.optional() }).strict(),
  z.object({ action: z.literal('poll'), state: uuid }).strict(),
  z
    .object({
      action: z.literal('complete'),
      state: uuid,
      code: z
        .string()
        .trim()
        .regex(/^[\x21-\x7e]{2,4000}$/),
    })
    .strict(),
  z
    .object({
      action: z.literal('key'),
      provider: providerEnum.optional(),
      key: z
        .string()
        .trim()
        .regex(/^[\x21-\x7e]{8,2000}$/),
    })
    .strict(),
  z.object({ action: z.literal('disconnect'), id: uuid.optional() }).strict(),
  z.object({ action: z.literal('pause'), paused: z.boolean(), id: uuid.optional() }).strict(),
  z.object({ action: z.literal('refresh'), id: uuid.optional() }).strict(),
  z.object({ action: z.literal('priority'), id: uuid, direction: z.enum(['up', 'down']) }).strict(),
]);
export type LinkedAction = z.infer<typeof linkedAction>;

type AccountRow = {
  id: string;
  provider: string;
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

const opencodeId = 'opencode';

async function requireOwner(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  if (member.role !== 'owner') throw new ClientError(403, 'denied');
  return member;
}

/** The client's own pool is theirs to change; while the platform pool serves them, nothing here may be changed. */
async function requireOwn(tx: Transaction, workspace: string, actor: string) {
  const member = await requireOwner(tx, workspace, actor);
  if ((await effectivePool(tx)) === 'platform') throw new ClientError(409, 'aiManaged');
  return member;
}

async function requireOwnNow(actor: string, workspace: string) {
  await scoped(actor, workspace, (tx) => requireOwn(tx, workspace, actor), 'ai.linked.owner');
}

/** Turns a provider refusal into the plain reason codes the AI screens already show. */
function clientReason(error: unknown, fallback: string): ClientError {
  if (error instanceof LinkedFailure) {
    if (error.code === 'token' || error.code === 'reconnect' || error.status === 401 || error.status === 403)
      return new ClientError(409, 'aiKey');
    if (error.status === 400 || error.code === 'signin') return new ClientError(409, 'aiSignIn');
    if (error.code === 'unavailable' && error.status === 503) return new ClientError(409, 'aiCliMissing');
    return new ClientError(502, fallback);
  }
  return new ClientError(502, fallback);
}

async function replaceCatalogue(tx: Transaction, workspace: string, account: string, models: LinkedModel[]) {
  await tx.query('delete from linked_account_models where account_id=$1', [account]);
  for (const model of models) {
    await tx.query(
      `insert into linked_account_models (workspace_id,account_id,model_id,tier,type,audio,name,featured,
         context_limit,input_price,output_price,metadata)
       values ($1,$2,$3,$4,'chat',$5,$6,$7,$8,$9,$10,$11::jsonb)`,
      [
        workspace,
        account,
        model.id,
        model.tier,
        model.audio,
        model.name,
        model.featured,
        model.contextLimit,
        model.inputPrice,
        model.outputPrice,
        JSON.stringify(model.metadata ?? {}),
      ],
    );
  }
}

export type AccountView = {
  id: string;
  provider: string;
  kind: 'api_key' | 'oauth' | 'cli';
  label: string;
  externalId: string | null;
  status: AccountRow['status'];
  paused: boolean;
  failure: string | null;
  failedAt: string | null;
  keyHint: string;
  priority: number;
  connectedAt: string;
  expiresAt: string | null;
};
export type FeatureUse = {
  feature: FeatureId;
  enabled: boolean;
  source: string;
  model: string | null;
  effort: Effort | null;
  mode: 'silent' | 'on' | null;
  usable: boolean;
  reason: string | null;
};
export type ModelOption = {
  id: string;
  name: string;
  tier: 'go' | 'console' | 'free' | 'api' | 'cli';
  audio: boolean;
  featured: boolean;
  contextLimit: number | null;
  provider: string;
  accountId: string;
};
export type ProviderView = {
  id: LinkedProviderId;
  name: string;
  methods: LinkedMethod[];
  accounts: AccountView[];
  models: ModelOption[];
  cliAvailable: boolean;
};
export type LinkedUse = {
  feature: FeatureId;
  calls: number;
  failed: number;
  tokens: number;
  seconds: number;
  cost: number;
  allowance: number;
};
export type PlatformView = {
  /** The route the operator's platform pool uses for each feature of this workspace, when it serves them. */
  features: FeatureUse[];
  /** The workspace's own default route and whether an operator set it, for the page's read-only summary. */
  assigned: boolean;
};
export type LinkedOverview = {
  mayEdit: boolean;
  /** Which pool serves this workspace now. */
  pool: 'platform' | 'own';
  /** True while the operator's platform pool serves this workspace: the client sees it read-only. */
  locked: boolean;
  platform: PlatformView | null;
  /** The workspace's OpenCode account, kept for older callers. */
  account: AccountView | null;
  accounts: AccountView[];
  models: ModelOption[];
  providers: ProviderView[];
  features: FeatureUse[];
  fallback: boolean;
  usage: LinkedUse[] | null;
  meters: Meters | null;
};

const viewOf = (row: AccountRow): AccountView => ({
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
});

const providerOrder = `case provider ${linkedProviderIds
  .map((id, at) => `when '${id}' then ${at}`)
  .join(' ')} else 99 end`;

async function usageOf(workspace: string): Promise<LinkedUse[]> {
  return scoped(
    '',
    workspace,
    async (tx) =>
      (
        await tx.query<LinkedUse>(
          `select u.feature,count(*)::int calls,count(*) filter (where u.state='failed')::int failed,
           coalesce(sum(u.input_tokens+u.output_tokens),0)::float8 tokens,
           coalesce(sum(u.audio_seconds),0)::float8 seconds,
           coalesce(sum(u.cost),0)::float8 cost,coalesce(sum(u.allowance),0)::float8 allowance
         from linked_usage u join workspaces w on w.id=u.workspace_id
         where u.finished_at is not null
           and u.started_at>=date_trunc('month',now() at time zone w.time_zone) at time zone w.time_zone
         group by u.feature order by u.feature`,
        )
      ).rows,
  );
}

/** The platform-pool feature rows of this workspace, when that pool serves it. */
async function platformFeatures(tx: Transaction, workspace: string): Promise<FeatureUse[]> {
  const rows = await featureRows(tx);
  const own = new Map(rows.map((row) => [row.feature, row]));
  const result: FeatureUse[] = [];
  for (const row of rows) {
    if (row.feature === 'transcribe_voice') {
      const state = await featureUsability(tx, row);
      result.push({
        feature: row.feature,
        enabled: row.enabled,
        source: row.source,
        model: row.model_id,
        effort: row.effort,
        mode: null,
        usable: state.usable,
        reason: state.reason,
      });
      continue;
    }
    const route = await platformRoute(tx, row.feature);
    if (!route) {
      result.push({
        feature: row.feature,
        enabled: false,
        source: 'platform',
        model: null,
        effort: null,
        mode: null,
        usable: false,
        reason: 'aiNotConnected',
      });
      continue;
    }
    const usable = await platformUsability(tx, route, row.feature);
    result.push({
      feature: row.feature,
      enabled: true,
      source: route.provider,
      model: route.model_id,
      effort: route.effort,
      mode: row.feature === 'check_reply' ? (row.mode ?? 'silent') : null,
      usable: usable.usable,
      reason: usable.reason,
    });
  }
  return result;
}

export async function overview(actor: string, workspace: string): Promise<LinkedOverview> {
  uuid.parse(workspace);
  const base = await scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor, false);
      if (member.role !== 'owner' && member.role !== 'manager') throw new ClientError(403, 'denied');
      const { rows: accounts } = await tx.query<AccountRow>(
        `select ${accountFields} from linked_accounts order by ${providerOrder},priority,connected_at,id`,
      );
      const { rows: models } = await tx.query<{
        account_id: string;
        model_id: string;
        name: string;
        tier: ModelOption['tier'];
        audio: boolean;
        featured: boolean;
        context_limit: number | null;
      }>(
        `select account_id,model_id,name,tier,audio,featured,context_limit from linked_account_models
         order by case tier when 'go' then 0 when 'console' then 1 when 'free' then 2 else 3 end,
           featured desc,lower(name),model_id`,
      );
      const accountById = new Map(accounts.map((row) => [row.id, row]));
      const options: ModelOption[] = [];
      const seen = new Set<string>();
      for (const model of models) {
        const account = accountById.get(model.account_id);
        if (!account) continue;
        const key = `${account.provider}:${model.model_id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        options.push({
          id: model.model_id,
          name: model.name,
          tier: model.tier,
          audio: model.audio,
          featured: model.featured,
          contextLimit: model.context_limit,
          provider: account.provider,
          accountId: account.id,
        });
      }
      // OpenCode models keep their historical order first; the other providers follow in their fixed order.
      const order = new Map(linkedProviderIds.map((id, at) => [id as string, at]));
      const rank = (tier: string) => (tier === 'go' ? 0 : tier === 'console' ? 1 : tier === 'free' ? 2 : 3);
      const sorted = [...options].sort((a, b) => {
        const left = order.get(a.provider) ?? 99;
        const right = order.get(b.provider) ?? 99;
        if (left !== right) return left - right;
        if (a.provider === 'opencode' && b.provider === 'opencode') {
          return (
            rank(a.tier) - rank(b.tier) ||
            Number(b.featured) - Number(a.featured) ||
            a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
            a.id.localeCompare(b.id)
          );
        }
        return (
          Number(b.featured) - Number(a.featured) ||
          a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
          a.id.localeCompare(b.id)
        );
      });
      const pool = await effectivePool(tx);
      const locked = pool === 'platform';
      const rows = await featureRows(tx);
      const features: FeatureUse[] = [];
      if (locked) {
        features.push(...(await platformFeatures(tx, workspace)));
      } else {
        for (const row of rows) {
          const state = await featureUsability(tx, row);
          features.push({
            feature: row.feature,
            enabled: row.enabled,
            source: row.source,
            model: row.model_id,
            effort: row.effort,
            mode: row.mode,
            usable: state.usable,
            reason: state.reason,
          });
        }
      }
      const fallback =
        (await tx.query<{ fallback: boolean }>('select fallback from ai_linked_settings')).rows[0]
          ?.fallback ?? false;
      return { member, accounts, options: sorted, features, fallback, pool, locked, platformRoutes: locked };
    },
    'ai.linked',
  );
  const seeUse = leadsAll(base.member);
  const primary = base.accounts.find((row) => row.provider === opencodeId) ?? null;
  let meters: Meters | null = null;
  if (seeUse && primary?.status === 'active' && primary.secret) {
    try {
      const { credential } = await credentialFor(workspace, {
        id: primary.id,
        secret: primary.secret,
        provider: primary.provider,
      });
      if (credential.kind !== 'cli') meters = await usage(credential);
    } catch {
      meters = null;
    }
  }
  const views = base.accounts.map(viewOf);
  const providers: ProviderView[] = linkedProviderIds.map((id) => {
    const info = providerInfo[id];
    const mine = views.filter(
      (account) => account.provider === id && (id === opencodeId || account.status !== 'disconnected'),
    );
    const models = base.options.filter((model) => model.provider === id);
    return {
      id,
      name: info.name,
      methods: info.methods,
      accounts: mine,
      models,
      cliAvailable: isCliProvider(id) ? cliConfigured() : true,
    };
  });
  return {
    mayEdit: base.member.role === 'owner' && !base.locked,
    pool: base.pool,
    locked: base.locked,
    platform: base.locked ? { features: base.features, assigned: base.platformRoutes } : null,
    account: primary ? viewOf(primary) : null,
    accounts: views,
    models: base.options,
    providers,
    features: base.features,
    fallback: base.fallback,
    usage: seeUse ? await usageOf(workspace) : null,
    meters,
  };
}

const signInSeal = (workspace: string, id: string) => `linked-sign-in:${workspace}:${id}`;

async function storeAccount(
  workspace: string,
  actor: string,
  provider: LinkedProviderId,
  credential: AccountCredential,
  identity: { label: string; externalId: string | null },
  models: LinkedModel[],
  keyHint: string,
) {
  let replaced: { id: string; secret: string; provider: string } | undefined;
  const stored = await scoped(
    actor,
    workspace,
    async (tx) => {
      // The provider was asked in between, and the role may have changed since.
      await requireOwn(tx, workspace, actor);
      await holdTopics(tx, workspace);
      const existing =
        provider === opencodeId
          ? (
              await tx.query<Pick<AccountRow, 'id' | 'external_id' | 'credential_kind' | 'secret'>>(
                'select id,external_id,credential_kind,secret from linked_accounts where provider=$1 order by priority,connected_at,id limit 1 for update',
                [provider],
              )
            ).rows[0]
          : undefined;
      if (existing?.credential_kind === 'oauth' && existing.secret)
        replaced = { id: existing.id, secret: existing.secret, provider };
      const id = existing?.id ?? crypto.randomUUID();
      const sealed = await sealCredential(workspace, id, credential);
      const expires = credential.kind === 'oauth' ? new Date(credential.expires) : null;
      if (existing) {
        await tx.query(
          `update linked_accounts set credential_kind=$2,external_id=$3,label=$4,status='active',secret=$5,
             key_hint=$6,expires_at=$7,failure=null,failed_at=null,connected_by=$8,connected_at=now(),updated_at=now()
           where id=$1`,
          [id, credential.kind, identity.externalId, identity.label, sealed, keyHint, expires, actor],
        );
      } else {
        const { rows: order } = await tx.query<{ next: number }>(
          'select coalesce(max(priority),0)+10 next from linked_accounts where provider=$1',
          [provider],
        );
        await tx.query(
          `insert into linked_accounts (workspace_id,id,provider,credential_kind,external_id,label,status,secret,
             key_hint,expires_at,priority,connected_by,connected_at,updated_at)
           values ($1,$2,$3,$4,$5,$6,'active',$7,$8,$9,$10,$11,now(),now())`,
          [
            workspace,
            id,
            provider,
            credential.kind,
            identity.externalId,
            identity.label,
            sealed,
            keyHint,
            expires,
            order[0]?.next ?? 10,
            actor,
          ],
        );
      }
      await replaceCatalogue(tx, workspace, id, models);
      // Somebody else's account answers customers alone only after a test of its own.
      if (existing && existing.external_id !== identity.externalId) await startOver(tx, workspace, provider);
      if (provider === opencodeId)
        await tx.query('delete from linked_sign_ins where provider=$1', [provider]);
      await audit(tx, workspace, actor, existing ? 'linked.reconnected' : 'linked.connected', id, {
        after: { provider, kind: credential.kind, label: identity.label },
      });
      return id;
    },
    'ai.linked.connected',
  );
  if (replaced) await endSignIn(workspace, replaced);
  return stored;
}

/** The agent stops answering alone, and what it passed with the account that was there says nothing any more. */
async function startOver(tx: Transaction, workspace: string, provider: string | null) {
  if (provider) {
    const { rows } = await tx.query<{ source: string | null }>(
      `select coalesce(
         (select f.source from ai_feature_settings f where f.feature='agent_reply' and f.source<>'provision'),
         (select case when r.pool<>'own' and coalesce(r.provider,d.default_provider) is not null then 'platform' end
            from (select 1) one left join workspace_ai_routing r on true left join platform_ai_settings d on true)) source`,
    );
    const source = rows[0]?.source;
    if (
      source !== provider &&
      !(source === 'platform' && (await platformRoute(tx, 'agent_reply'))?.provider === provider)
    )
      return;
  }
  await tx.query('update ai_settings set automatic=false,updated_at=now() where automatic');
  await holdBack(tx);
  await endPasses(tx, workspace);
}

/** Ends a sign-in at its provider. It ends here either way, also when the provider cannot be reached. */
async function endSignIn(
  workspace: string,
  { id, secret, provider }: { id: string; secret: string; provider: string },
) {
  try {
    const credential = await openCredential(workspace, id, secret);
    if (credential.kind === 'oauth') await revoke(credential);
    if (credential.kind === 'cli' && isCliProvider(provider)) await cliLogout(provider, credential.profile);
  } catch {
    // Nothing here can use it any more.
  }
}

/** Takes one account out of the business. Without an id, the OpenCode account, as older callers expect. */
async function takeOut(tx: Transaction, workspace: string, id?: string) {
  await holdTopics(tx, workspace);
  const { rows } = id
    ? await tx.query<AccountRow>(`select ${accountFields} from linked_accounts where id=$1 for update`, [id])
    : await tx.query<AccountRow>(
        `select ${accountFields} from linked_accounts where provider=$1 order by priority,connected_at,id limit 1 for update`,
        [opencodeId],
      );
  if (!rows[0]) return;
  await tx.query(
    `update linked_accounts set status='disconnected',secret=null,key_hint='',expires_at=null,
       paused_at=null,paused_by=null,failure=null,failed_at=null,updated_at=now() where id=$1`,
    [rows[0].id],
  );
  await tx.query('delete from linked_account_models where account_id=$1', [rows[0].id]);
  await tx.query('delete from linked_sign_ins where provider=$1', [rows[0].provider]);
  // As with our own service: whoever is connected next does not answer customers alone on its own.
  if (rows[0].status !== 'disconnected') await startOver(tx, workspace, rows[0].provider);
  return rows[0];
}
/** For a business that closes. The result ends the sign-ins at their providers, once the closing is committed. */
export async function closeLinked(tx: Transaction, workspace: string) {
  const { rows } = await tx.query<AccountRow>(
    `select ${accountFields} from linked_accounts where status<>'disconnected' for update`,
  );
  if (!rows.length) return undefined;
  await holdTopics(tx, workspace);
  await tx.query(
    `update linked_accounts set status='disconnected',secret=null,key_hint='',expires_at=null,
       paused_at=null,paused_by=null,failure=null,failed_at=null,updated_at=now() where status<>'disconnected'`,
  );
  await tx.query('delete from linked_account_models');
  await tx.query('delete from linked_sign_ins');
  await startOver(tx, workspace, null);
  const ends = rows
    .filter((row) => row.secret)
    .map((row) => ({ id: row.id, secret: row.secret!, provider: row.provider }));
  return ends.length
    ? async () => {
        await Promise.all(ends.map((row) => endSignIn(workspace, row)));
      }
    : undefined;
}

export type LinkedPoll =
  { status: 'pending'; slow: boolean } | { status: 'connected'; overview: LinkedOverview };

async function start(actor: string, workspace: string, provider: LinkedProviderId) {
  await requireOwnNow(actor, workspace);
  await limit('connection', actor);
  const state = crypto.randomUUID();
  if (provider === opencodeId) {
    const device = await startDevice().catch((error) => {
      throw error instanceof LinkedFailure && error.code !== 'signin'
        ? clientReason(error, 'aiUnreachable')
        : new ClientError(409, 'aiSignIn');
    });
    await scoped(
      actor,
      workspace,
      async (tx) => {
        await requireOwn(tx, workspace, actor);
        const sealed = await seal(
          signInSeal(workspace, state),
          JSON.stringify({ provider, deviceCode: device.deviceCode }),
        );
        await tx.query(
          `insert into linked_sign_ins (workspace_id,id,user_id,provider,secret,expires_at)
           values ($1,$2,$3,$4,$5,now()+make_interval(secs=>$6))`,
          [workspace, state, actor, provider, sealed, device.expiresIn],
        );
      },
      'ai.linked.start',
    );
    return {
      state,
      url: device.url,
      code: device.userCode,
      input: 'none' as const,
      expiresIn: device.expiresIn,
      interval: device.interval,
    };
  }
  if (!isCliProvider(provider)) throw new ClientError(409, 'aiSignIn');
  if (!cliConfigured()) throw new ClientError(409, 'aiCliMissing');
  const profile = workspaceCliProfile(workspace, state);
  const login = await cliLoginStart(provider, profile).catch((error) => {
    throw clientReason(error, 'aiUnreachable');
  });
  await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwn(tx, workspace, actor);
      const sealed = await seal(
        signInSeal(workspace, state),
        JSON.stringify({ provider, profile, cliState: login.state }),
      );
      await tx.query(
        `insert into linked_sign_ins (workspace_id,id,user_id,provider,secret,expires_at)
         values ($1,$2,$3,$4,$5,now()+make_interval(secs=>$6))`,
        [workspace, state, actor, provider, sealed, login.expiresIn],
      );
    },
    'ai.linked.start',
  );
  return {
    state,
    url: login.url,
    code: login.code ?? '',
    input: login.input,
    expiresIn: login.expiresIn,
    interval: 3,
  };
}

type SignInSecrets = { provider: string; deviceCode?: string; profile?: string; cliState?: string };

async function pending(actor: string, workspace: string, state: string): Promise<SignInSecrets> {
  return scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwn(tx, workspace, actor);
      const { rows } = await tx.query<{ secret: string }>(
        'select secret from linked_sign_ins where id=$1 and user_id=$2 and expires_at>now()',
        [state, actor],
      );
      if (!rows[0]) throw new ClientError(409, 'aiSignIn');
      return JSON.parse(await open(signInSeal(workspace, state), rows[0].secret)) as SignInSecrets;
    },
    'ai.linked.poll',
  );
}

async function complete(actor: string, workspace: string, state: string, code: string) {
  const secrets = await pending(actor, workspace, state);
  if (!secrets.profile || !secrets.cliState || !isCliProvider(secrets.provider))
    throw new ClientError(409, 'aiSignIn');
  try {
    await cliLoginComplete(secrets.cliState, code);
  } catch (error) {
    throw error instanceof LinkedFailure && error.code === 'signin'
      ? new ClientError(409, 'aiSignIn')
      : clientReason(error, 'aiUnreachable');
  }
  return { ok: true };
}

async function poll(actor: string, workspace: string, state: string): Promise<LinkedPoll> {
  const secrets = await pending(actor, workspace, state);
  if (secrets.provider !== opencodeId) {
    const provider = secrets.provider;
    if (!isCliProvider(provider) || !secrets.profile || !secrets.cliState)
      throw new ClientError(409, 'aiSignIn');
    let result;
    try {
      result = await cliLoginPoll(secrets.cliState);
    } catch (error) {
      throw clientReason(error, 'aiUnreachable');
    }
    if (result.status === 'pending') return { status: 'pending', slow: false };
    if (result.status === 'expired' || result.status === 'failed') {
      await scoped('', workspace, (tx) =>
        tx.query('delete from linked_sign_ins where workspace_id=$1 and id=$2', [workspace, state]),
      );
      throw new ClientError(409, 'aiSignIn');
    }
    let models: LinkedModel[] = [];
    try {
      models = await cliCatalogue(provider, secrets.profile);
    } catch {
      models = [];
    }
    await storeAccount(
      workspace,
      actor,
      provider,
      { kind: 'cli', profile: secrets.profile },
      { label: result.label || providerInfo[provider].name, externalId: result.externalId },
      models,
      '',
    );
    await scoped('', workspace, (tx) =>
      tx.query('delete from linked_sign_ins where workspace_id=$1 and id=$2', [workspace, state]),
    );
    return { status: 'connected', overview: await overview(actor, workspace) };
  }
  let result: Awaited<ReturnType<typeof pollDevice>>;
  try {
    result = await pollDevice(secrets.deviceCode ?? '');
  } catch (error) {
    if (error instanceof LinkedFailure && error.code === 'signin') {
      await scoped('', workspace, (tx) => tx.query('delete from linked_sign_ins where id=$1', [state]));
      throw new ClientError(409, 'aiSignIn');
    }
    throw clientReason(error, 'aiUnreachable');
  }
  if ('pending' in result) return { status: 'pending', slow: result.pending === 'slow' };
  const models = await catalogue(result.done).catch((error) => {
    throw clientReason(error, 'aiUnreachable');
  });
  await storeAccount(workspace, actor, opencodeId, result.done, result.identity, models, '');
  await scoped('', workspace, (tx) =>
    tx.query('delete from linked_sign_ins where workspace_id=$1 and id=$2', [workspace, state]),
  );
  return { status: 'connected', overview: await overview(actor, workspace) };
}

async function linkKey(actor: string, workspace: string, provider: LinkedProviderId, key: string) {
  await requireOwnNow(actor, workspace);
  await limit('connection', actor);
  let credential: AccountCredential;
  let identity: Identity;
  let models: LinkedModel[];
  if (provider === opencodeId) {
    credential = keyCredential(key);
    identity = await me(credential).catch((error) => {
      throw clientReason(error, 'aiUnreachable');
    });
    models = await catalogue(credential).catch((error) => {
      throw clientReason(error, 'aiUnreachable');
    });
  } else {
    credential = keyCredential(key);
    try {
      identity = await validateKey(provider as GatewayProvider, key);
      models = await catalogueForKey(provider as GatewayProvider, key);
    } catch (error) {
      throw clientReason(error, 'aiUnreachable');
    }
  }
  await storeAccount(workspace, actor, provider, credential, identity, models, key.slice(-4));
  return overview(actor, workspace);
}

async function disconnect(actor: string, workspace: string, id?: string) {
  const account = await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwn(tx, workspace, actor);
      const known = await takeOut(tx, workspace, id);
      if (!known) throw new ClientError(404, 'missing');
      await audit(tx, workspace, actor, 'linked.disconnected', known.id, {
        before: { provider: known.provider, label: known.label },
      });
      return known;
    },
    'ai.linked.disconnect',
  );
  if (account.secret)
    await endSignIn(workspace, { id: account.id, secret: account.secret, provider: account.provider });
  return overview(actor, workspace);
}

async function pause(actor: string, workspace: string, paused: boolean, id?: string) {
  await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwn(tx, workspace, actor);
      const { rows } = id
        ? await tx.query<{ id: string; provider: string }>(
            `update linked_accounts set paused_at=case when $1::boolean then coalesce(paused_at,now()) end,
               paused_by=case when $1::boolean then coalesce(paused_by,$2) end,updated_at=now()
             where id=$3 and status='active' returning id,provider`,
            [paused, actor, id],
          )
        : await tx.query<{ id: string; provider: string }>(
            `update linked_accounts set paused_at=case when $1::boolean then coalesce(paused_at,now()) end,
               paused_by=case when $1::boolean then coalesce(paused_by,$2) end,updated_at=now()
             where provider=$3 and status='active' and ($1::boolean or paused_at is not null) returning id,provider`,
            [paused, actor, opencodeId],
          );
      if (!rows.length) throw new ClientError(409, 'aiNotConnected');
      if (paused) await holdBackFrom(tx, rows[0].provider);
      await audit(tx, workspace, actor, paused ? 'linked.paused' : 'linked.resumed', rows[0].id);
    },
    'ai.linked.pause',
  );
  return overview(actor, workspace);
}

async function sync(actor: string, workspace: string, id?: string) {
  const account = await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      return (
        await tx.query<AccountRow>(
          id
            ? `select ${accountFields} from linked_accounts where id=$1`
            : `select ${accountFields} from linked_accounts where provider=$1 order by priority,connected_at,id limit 1`,
          [id ?? opencodeId],
        )
      ).rows[0];
    },
    'ai.linked.refresh',
  );
  if (!account) throw new ClientError(409, 'aiNotConnected');
  if (account.provider !== opencodeId && (await effectivePoolCheck(workspace)) === 'platform')
    throw new ClientError(409, 'aiManaged');
  if (account.status === 'active' && account.secret) {
    const { credential, secret } = await credentialFor(workspace, {
      id: account.id,
      secret: account.secret,
      provider: account.provider,
    }).catch((error) => {
      if (error instanceof ClientError) throw error;
      throw new ClientError(502, 'aiUnreachable');
    });
    let models: LinkedModel[];
    try {
      if (account.provider === opencodeId) {
        if (credential.kind === 'cli') throw new LinkedFailure(401, 'key');
        models = await catalogue(credential);
      } else if (isCliProvider(account.provider)) {
        if (credential.kind !== 'cli') throw new LinkedFailure(401, 'key');
        const about = await cliStatus(account.provider, credential.profile);
        if (!about.connected) throw new LinkedFailure(401, 'key');
        models = await cliCatalogue(account.provider, credential.profile);
      } else {
        if (credential.kind !== 'api_key') throw new LinkedFailure(401, 'key');
        models = await catalogueForKey(account.provider as GatewayProvider, credential.key);
      }
    } catch (error) {
      if (error instanceof LinkedFailure && (error.status === 401 || error.code === 'key')) {
        await scoped('', workspace, (tx) =>
          tx.query(
            "update linked_accounts set status='needs_reconnect',secret=null,failure='aiKey',failed_at=now(),updated_at=now() where id=$1 and status='active' and secret=$2",
            [account.id, secret],
          ),
        );
      }
      throw clientReason(error, 'aiUnreachable');
    }
    await scoped(
      actor,
      workspace,
      async (tx) => {
        await requireOwner(tx, workspace, actor);
        // Another account may be there by now, and these are not its models.
        const { rows } = await tx.query(
          'update linked_accounts set updated_at=now() where id=$1 and secret=$2 returning 1',
          [account.id, secret],
        );
        if (rows.length) await replaceCatalogue(tx, workspace, account.id, models);
      },
      'ai.linked.refresh',
    );
  }
  return overview(actor, workspace);
}

const effectivePoolCheck = (workspace: string) => scoped('', workspace, (tx) => effectivePool(tx));

async function reorder(actor: string, workspace: string, id: string, direction: 'up' | 'down') {
  await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwn(tx, workspace, actor);
      const target = (
        await tx.query<{ id: string; provider: string; priority: number }>(
          "select id,provider,priority from linked_accounts where id=$1 and status<>'disconnected' for update",
          [id],
        )
      ).rows[0];
      if (!target) throw new ClientError(404, 'missing');
      const { rows: siblings } = await tx.query<{ id: string; priority: number }>(
        `select id,priority from linked_accounts where provider=$1 and status<>'disconnected' and id<>$2
         order by priority,connected_at,id`,
        [target.provider, id],
      );
      const ordered = [...siblings, { id: target.id, priority: target.priority }].sort(
        (a, b) => a.priority - b.priority,
      );
      const at = ordered.findIndex((row) => row.id === id);
      const swapWith = direction === 'up' ? at - 1 : at + 1;
      if (swapWith < 0 || swapWith >= ordered.length) return;
      const other = ordered[swapWith];
      const next = ordered.map((row) => ({ ...row }));
      [next[at], next[swapWith]] = [next[swapWith], next[at]];
      // Renumber the whole provider in tens so equal priorities never make the order ambiguous.
      for (let index = 0; index < next.length; index++)
        await tx.query('update linked_accounts set priority=$2,updated_at=now() where id=$1', [
          next[index].id,
          10 + index * 10,
        ]);
      void other;
      await audit(tx, workspace, actor, 'linked.priority', id, { after: { direction } });
    },
    'ai.linked.priority',
  );
  return overview(actor, workspace);
}

export async function linkedAccounts(actor: string, workspace: string, action?: LinkedAction) {
  uuid.parse(workspace);
  if (!action) return overview(actor, workspace);
  switch (action.action) {
    case 'start':
      return start(actor, workspace, action.provider ?? opencodeId);
    case 'complete':
      return complete(actor, workspace, action.state, action.code);
    case 'poll':
      return poll(actor, workspace, action.state);
    case 'key':
      return linkKey(actor, workspace, action.provider ?? opencodeId, action.key);
    case 'disconnect':
      return disconnect(actor, workspace, action.id);
    case 'pause':
      return pause(actor, workspace, action.paused, action.id);
    case 'refresh':
      return sync(actor, workspace, action.id);
    case 'priority':
      return reorder(actor, workspace, action.id, action.direction);
  }
}

// Kept for the one place a provider origin is shown in operator docs and tests.
export const linkedOrigin = origin;
export type { Meter } from './opencode.ts';
export { platformCliProfile };
