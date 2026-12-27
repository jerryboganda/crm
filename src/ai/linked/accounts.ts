import { z } from 'zod';
import { audit, leadsAll, membership } from '../../access.ts';
import { scoped, type Transaction } from '../../db.ts';
import { ClientError, uuid } from '../../http.ts';
import { limit } from '../../limits.ts';
import { open, seal } from '../../vault.ts';
import { holdBack, holdBackFrom } from '../mode.ts';
import { type FeatureId, featureRow, featureRows, featureUsability } from '../features.ts';
import { endPasses, holdTopics } from '../versions.ts';
import { credentialFor, linkedSealFor, openCredential, sealCredential } from './credentials.ts';
import {
  catalogue,
  freeModels,
  keyCredential,
  type LinkedModel,
  LinkedFailure,
  me,
  type Meters,
  origin,
  pollDevice,
  providerId,
  revoke,
  startDevice,
  usage,
  type StoredCredential,
} from './opencode.ts';

export const linkedAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start') }).strict(),
  z.object({ action: z.literal('poll'), state: uuid }).strict(),
  z
    .object({
      action: z.literal('key'),
      key: z
        .string()
        .trim()
        .regex(/^[\x21-\x7e]{8,2000}$/),
    })
    .strict(),
  z.object({ action: z.literal('disconnect') }).strict(),
  z.object({ action: z.literal('pause'), paused: z.boolean() }).strict(),
  z.object({ action: z.literal('refresh') }).strict(),
]);
export type LinkedAction = z.infer<typeof linkedAction>;

type AccountRow = {
  id: string;
  provider: string;
  credential_kind: 'api_key' | 'oauth';
  external_id: string | null;
  label: string;
  status: 'active' | 'needs_reconnect' | 'disconnected';
  secret: string | null;
  key_hint: string;
  expires_at: Date | null;
  paused_at: Date | null;
  failure: string | null;
  failed_at: Date | null;
  connected_at: Date;
};

const accountFields =
  'id,provider,credential_kind,external_id,label,status,secret,key_hint,expires_at,paused_at,failure,failed_at,connected_at';

async function requireOwner(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  if (member.role !== 'owner') throw new ClientError(403, 'denied');
  return member;
}

/** Turns an OpenCode refusal into the plain reason codes the AI screens already show. */
function clientReason(error: unknown, fallback: string): ClientError {
  if (error instanceof LinkedFailure) {
    if (error.code === 'reconnect' || error.status === 401 || error.status === 403)
      return new ClientError(409, 'aiKey');
    if (error.status === 400 || error.code === 'signin') return new ClientError(409, 'aiSignIn');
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

type AccountView = {
  id: string;
  provider: string;
  kind: 'api_key' | 'oauth';
  label: string;
  externalId: string | null;
  status: AccountRow['status'];
  paused: boolean;
  failure: string | null;
  failedAt: string | null;
  keyHint: string;
  connectedAt: string;
  expiresAt: string | null;
};
export type FeatureUse = {
  feature: FeatureId;
  enabled: boolean;
  source: string;
  model: string | null;
  mode: 'silent' | 'on' | null;
  usable: boolean;
  reason: string | null;
};
export type ModelOption = {
  id: string;
  name: string;
  tier: 'go' | 'console' | 'free';
  audio: boolean;
  featured: boolean;
  contextLimit: number | null;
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
export type LinkedOverview = {
  mayEdit: boolean;
  account: AccountView | null;
  models: ModelOption[];
  features: FeatureUse[];
  fallback: boolean;
  usage: LinkedUse[] | null;
  meters: Meters | null;
};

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

export async function overview(actor: string, workspace: string): Promise<LinkedOverview> {
  uuid.parse(workspace);
  const base = await scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor, false);
      if (member.role !== 'owner' && member.role !== 'manager') throw new ClientError(403, 'denied');
      const { rows: accounts } = await tx.query<AccountRow>(
        `select ${accountFields} from linked_accounts where provider=$1`,
        [providerId],
      );
      const account = accounts[0] ?? null;
      const { rows: models } = account
        ? await tx.query<ModelOption>(
            `select model_id id,name,tier,audio,featured,context_limit "contextLimit"
             from linked_account_models where account_id=$1
             order by case tier when 'go' then 0 when 'console' then 1 else 2 end,featured desc,lower(name),model_id`,
            [account.id],
          )
        : { rows: [] as ModelOption[] };
      const rows = await featureRows(tx);
      const features: FeatureUse[] = [];
      for (const row of rows) {
        const state = await featureUsability(tx, row);
        features.push({
          feature: row.feature,
          enabled: row.enabled,
          source: row.source,
          model: row.model_id,
          mode: row.mode,
          usable: state.usable,
          reason: state.reason,
        });
      }
      const fallback =
        (await tx.query<{ fallback: boolean }>('select fallback from ai_linked_settings')).rows[0]
          ?.fallback ?? false;
      return {
        member,
        account,
        models: models.filter((model) => model.tier !== 'free' || freeModels),
        features,
        fallback,
      };
    },
    'ai.linked',
  );
  const seeUse = leadsAll(base.member);
  const account = base.account;
  let meters: Meters | null = null;
  if (seeUse && account?.status === 'active' && account.secret) {
    try {
      const { credential } = await credentialFor(workspace, { id: account.id, secret: account.secret });
      meters = await usage(credential);
    } catch {
      meters = null;
    }
  }
  return {
    mayEdit: base.member.role === 'owner',
    account: account && {
      id: account.id,
      provider: account.provider,
      kind: account.credential_kind,
      label: account.label,
      externalId: account.external_id,
      status: account.status,
      paused: !!account.paused_at,
      failure: account.failure,
      failedAt: account.failed_at ? account.failed_at.toISOString() : null,
      keyHint: account.key_hint,
      connectedAt: account.connected_at.toISOString(),
      expiresAt: account.expires_at ? account.expires_at.toISOString() : null,
    },
    models: base.models,
    features: base.features,
    fallback: base.fallback,
    usage: seeUse ? await usageOf(workspace) : null,
    meters,
  };
}

const signInSeal = (workspace: string, id: string) => `linked-sign-in:${workspace}:${id}`;

async function requireOwnerNow(actor: string, workspace: string) {
  await scoped(actor, workspace, (tx) => requireOwner(tx, workspace, actor), 'ai.linked.owner');
}

async function storeAccount(
  workspace: string,
  actor: string,
  credential: StoredCredential,
  identity: { label: string; externalId: string | null },
  models: LinkedModel[],
  keyHint: string,
) {
  let replaced: { id: string; secret: string } | undefined;
  const stored = await scoped(
    actor,
    workspace,
    async (tx) => {
      // OpenCode was asked in between, and the role may have changed since.
      await requireOwner(tx, workspace, actor);
      await holdTopics(tx, workspace);
      const existing = (
        await tx.query<Pick<AccountRow, 'id' | 'external_id' | 'credential_kind' | 'secret'>>(
          'select id,external_id,credential_kind,secret from linked_accounts where provider=$1 for update',
          [providerId],
        )
      ).rows[0];
      if (existing?.credential_kind === 'oauth' && existing.secret)
        replaced = { id: existing.id, secret: existing.secret };
      const id = existing?.id ?? crypto.randomUUID();
      const sealed = await sealCredential(workspace, id, credential);
      const expires = credential.kind === 'oauth' ? new Date(credential.expires) : null;
      await tx.query(
        `insert into linked_accounts (workspace_id,id,provider,credential_kind,external_id,label,status,secret,
           key_hint,expires_at,connected_by,connected_at,updated_at)
         values ($1,$2,$3,$4,$5,$6,'active',$7,$8,$9,$10,now(),now())
         on conflict (workspace_id,provider) do update set
           credential_kind=excluded.credential_kind,external_id=excluded.external_id,label=excluded.label,
           status='active',secret=excluded.secret,key_hint=excluded.key_hint,expires_at=excluded.expires_at,
           failure=null,failed_at=null,connected_by=excluded.connected_by,
           connected_at=now(),updated_at=now()`,
        [
          workspace,
          id,
          providerId,
          credential.kind,
          identity.externalId,
          identity.label,
          sealed,
          keyHint,
          expires,
          actor,
        ],
      );
      await replaceCatalogue(tx, workspace, id, models);
      // Somebody else's account at OpenCode answers customers alone only after a test of its own.
      if (existing && existing.external_id !== identity.externalId) await startOver(tx, workspace);
      await tx.query('delete from linked_sign_ins where provider=$1', [providerId]);
      await audit(tx, workspace, actor, existing ? 'linked.reconnected' : 'linked.connected', id, {
        after: { provider: providerId, kind: credential.kind, label: identity.label },
      });
      return id;
    },
    'ai.linked.connected',
  );
  if (replaced) await endSignIn(workspace, replaced);
  return stored;
}

/** The agent stops answering alone, and what it passed with the account that was there says nothing any more. */
async function startOver(tx: Transaction, workspace: string) {
  if ((await featureRow(tx, 'agent_reply')).source !== providerId) return;
  await tx.query('update ai_settings set automatic=false,updated_at=now() where automatic');
  await holdBack(tx);
  await endPasses(tx, workspace);
}

/** Ends a sign-in at OpenCode. It ends here either way, also when OpenCode cannot be reached. */
async function endSignIn(workspace: string, { id, secret }: { id: string; secret: string }) {
  try {
    await revoke(await openCredential(workspace, id, secret));
  } catch {
    // Nothing here can use it any more.
  }
}

/** Takes the account out of the business. Whoever gets its secret back ends the sign-in at OpenCode after the commit. */
async function takeOut(tx: Transaction, workspace: string) {
  await holdTopics(tx, workspace);
  const { rows } = await tx.query<AccountRow>(
    `select ${accountFields} from linked_accounts where provider=$1 for update`,
    [providerId],
  );
  if (!rows[0]) return;
  await tx.query(
    `update linked_accounts set status='disconnected',secret=null,key_hint='',expires_at=null,
       paused_at=null,paused_by=null,failure=null,failed_at=null,updated_at=now() where id=$1`,
    [rows[0].id],
  );
  await tx.query('delete from linked_account_models where account_id=$1', [rows[0].id]);
  await tx.query('delete from linked_sign_ins where provider=$1', [providerId]);
  // As with our own service: whoever is connected next does not answer customers alone on its own.
  await startOver(tx, workspace);
  return rows[0];
}
/** For a business that closes. The result ends the sign-in at OpenCode, once the closing is committed. */
export async function closeLinked(tx: Transaction, workspace: string) {
  const account = await takeOut(tx, workspace);
  const secret = account?.secret;
  return account && secret ? () => endSignIn(workspace, { id: account.id, secret }) : undefined;
}

export type LinkedPoll =
  { status: 'pending'; slow: boolean } | { status: 'connected'; overview: LinkedOverview };

async function start(actor: string, workspace: string) {
  await requireOwnerNow(actor, workspace);
  await limit('connection', actor);
  const device = await startDevice().catch((error) => {
    throw error instanceof LinkedFailure && error.code !== 'signin'
      ? clientReason(error, 'aiUnreachable')
      : new ClientError(409, 'aiSignIn');
  });
  const state = crypto.randomUUID();
  await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      const sealed = await seal(
        signInSeal(workspace, state),
        JSON.stringify({ deviceCode: device.deviceCode }),
      );
      await tx.query(
        `insert into linked_sign_ins (workspace_id,id,user_id,provider,secret,expires_at)
         values ($1,$2,$3,$4,$5,now()+make_interval(secs=>$6))`,
        [workspace, state, actor, providerId, sealed, device.expiresIn],
      );
    },
    'ai.linked.start',
  );
  return {
    state,
    url: device.url,
    code: device.userCode,
    expiresIn: device.expiresIn,
    interval: device.interval,
  };
}

async function poll(actor: string, workspace: string, state: string): Promise<LinkedPoll> {
  const pending = await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      const { rows } = await tx.query<{ secret: string }>(
        'select secret from linked_sign_ins where id=$1 and user_id=$2 and expires_at>now()',
        [state, actor],
      );
      if (!rows[0]) throw new ClientError(409, 'aiSignIn');
      return JSON.parse(await open(signInSeal(workspace, state), rows[0].secret)) as { deviceCode: string };
    },
    'ai.linked.poll',
  );
  let result: Awaited<ReturnType<typeof pollDevice>>;
  try {
    result = await pollDevice(pending.deviceCode);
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
  const stored = await storeAccount(workspace, actor, result.done, result.identity, models, '');
  await scoped('', workspace, (tx) =>
    tx.query('delete from linked_sign_ins where workspace_id=$1 and id=$2', [workspace, state]),
  );
  if (!stored) throw new ClientError(502, 'aiUnreachable');
  return { status: 'connected', overview: await overview(actor, workspace) };
}

async function linkKey(actor: string, workspace: string, key: string) {
  await requireOwnerNow(actor, workspace);
  await limit('connection', actor);
  const credential = keyCredential(key);
  const identity = await me(credential).catch((error) => {
    throw clientReason(error, 'aiUnreachable');
  });
  const models = await catalogue(credential).catch((error) => {
    throw clientReason(error, 'aiUnreachable');
  });
  await storeAccount(workspace, actor, credential, identity, models, key.slice(-4));
  return overview(actor, workspace);
}

async function disconnect(actor: string, workspace: string) {
  const account = await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      const known = await takeOut(tx, workspace);
      if (!known) throw new ClientError(404, 'missing');
      await audit(tx, workspace, actor, 'linked.disconnected', known.id, {
        before: { provider: providerId, label: known.label },
      });
      return known;
    },
    'ai.linked.disconnect',
  );
  if (account.secret) await endSignIn(workspace, { id: account.id, secret: account.secret });
  return overview(actor, workspace);
}

async function pause(actor: string, workspace: string, paused: boolean) {
  await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      const { rows } = await tx.query<{ id: string }>(
        `update linked_accounts set paused_at=case when $1::boolean then coalesce(paused_at,now()) end,
           paused_by=case when $1::boolean then coalesce(paused_by,$2) end,updated_at=now()
         where provider=$3 and status='active' returning id`,
        [paused, actor, providerId],
      );
      if (!rows.length) throw new ClientError(409, 'aiNotConnected');
      if (paused) await holdBackFrom(tx, providerId);
      await audit(tx, workspace, actor, paused ? 'linked.paused' : 'linked.resumed', rows[0].id);
    },
    'ai.linked.pause',
  );
  return overview(actor, workspace);
}

async function sync(actor: string, workspace: string) {
  const account = await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      return (
        await tx.query<AccountRow>(`select ${accountFields} from linked_accounts where provider=$1`, [
          providerId,
        ])
      ).rows[0];
    },
    'ai.linked.refresh',
  );
  if (!account) throw new ClientError(409, 'aiNotConnected');
  if (account.status === 'active' && account.secret) {
    const { credential, secret } = await credentialFor(workspace, {
      id: account.id,
      secret: account.secret,
    }).catch((error) => {
      if (error instanceof ClientError) throw error;
      throw new ClientError(502, 'aiUnreachable');
    });
    const models = await catalogue(credential).catch(async (error) => {
      if (error instanceof LinkedFailure && error.status === 401) {
        await scoped('', workspace, (tx) =>
          tx.query(
            "update linked_accounts set status='needs_reconnect',secret=null,failure='aiKey',failed_at=now(),updated_at=now() where id=$1 and status='active' and secret=$2",
            [account.id, secret],
          ),
        );
      }
      throw clientReason(error, 'aiUnreachable');
    });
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

export async function linkedAccounts(actor: string, workspace: string, action?: LinkedAction) {
  uuid.parse(workspace);
  if (!action) return overview(actor, workspace);
  switch (action.action) {
    case 'start':
      return start(actor, workspace);
    case 'poll':
      return poll(actor, workspace, action.state);
    case 'key':
      return linkKey(actor, workspace, action.key);
    case 'disconnect':
      return disconnect(actor, workspace);
    case 'pause':
      return pause(actor, workspace, action.paused);
    case 'refresh':
      return sync(actor, workspace);
  }
}

// Kept for the one place a provider origin is shown in operator docs and tests.
export const linkedOrigin = origin;
export type { Meter } from './opencode.ts';
