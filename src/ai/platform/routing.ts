import type { Transaction } from '../../db.ts';
import { featureRow, type FeatureId, follows } from '../features.ts';
import { effortValues, type Effort, isProvider, type LinkedProviderId } from '../linked/providers.ts';

/**
 * How a workspace's AI is served: by the operator's platform pool (counted against the client's plan) or by the
 * client's own pool. The platform pool is locked to the client. A workspace without an operator row follows the
 * platform default when one is set, and stays on its own pool otherwise.
 */
export type Pool = 'platform' | 'own';
export type Route = { provider: LinkedProviderId; model_id: string; effort: Effort | null };

export const effortOf = (value: unknown): Effort | null =>
  typeof value === 'string' && (effortValues as readonly string[]).includes(value) ? (value as Effort) : null;

const routeOf = (
  row: { provider: string | null; model_id: string | null; effort: string | null } | undefined,
) => {
  if (!row?.provider || !row.model_id || !isProvider(row.provider)) return null;
  return { provider: row.provider, model_id: row.model_id, effort: effortOf(row.effort) } satisfies Route;
};

export async function platformDefault(tx: Transaction): Promise<Route | null> {
  const { rows } = await tx.query<{
    default_provider: string | null;
    default_model_id: string | null;
    default_effort: string | null;
  }>('select default_provider,default_model_id,default_effort from platform_ai_settings where id');
  const row = rows[0];
  return row
    ? routeOf({ provider: row.default_provider, model_id: row.default_model_id, effort: row.default_effort })
    : null;
}

export type WorkspaceRouting = {
  assigned: boolean;
  pool: Pool;
  provider: string | null;
  model_id: string | null;
  effort: Effort | null;
};

export async function workspaceRouting(tx: Transaction): Promise<WorkspaceRouting | null> {
  const { rows } = await tx.query<{
    pool: string;
    provider: string | null;
    model_id: string | null;
    effort: string | null;
  }>('select pool,provider,model_id,effort from workspace_ai_routing');
  const row = rows[0];
  if (!row) return null;
  return {
    assigned: true,
    pool: row.pool === 'own' ? 'own' : 'platform',
    provider: row.provider,
    model_id: row.model_id,
    effort: effortOf(row.effort),
  };
}

/** Which pool actually serves this workspace now. */
export async function effectivePool(tx: Transaction): Promise<Pool> {
  const routing = await workspaceRouting(tx);
  if (routing) return routing.pool;
  return (await platformDefault(tx)) ? 'platform' : 'own';
}

/**
 * The route the operator's platform pool uses for one feature of this workspace: the workspace's own feature
 * override, then its default, then the platform default. Tests follow the feature they test, as everywhere else.
 */
export async function platformRoute(tx: Transaction, feature: FeatureId): Promise<Route | null> {
  const target: FeatureId = follows[feature] ?? feature;
  const { rows: overrides } = await tx.query<{
    feature: string;
    provider: string;
    model_id: string;
    effort: string | null;
  }>('select feature,provider,model_id,effort from workspace_ai_feature_routing where feature=$1', [target]);
  const override = overrides[0];
  if (override && isProvider(override.provider))
    return { provider: override.provider, model_id: override.model_id, effort: effortOf(override.effort) };
  const routing = await workspaceRouting(tx);
  const own = routeOf({
    provider: routing?.provider ?? null,
    model_id: routing?.model_id ?? null,
    effort: routing?.effort ?? null,
  });
  if (own) return own;
  return platformDefault(tx);
}

export type Usability = { usable: boolean; reason: string | null };

/** Whether one account can answer right now: active, not paused, and its catalogue still names the model. */
export async function platformUsability(
  tx: Transaction,
  route: Route,
  feature: FeatureId,
): Promise<Usability> {
  const { rows: settings } = await tx.query<{ paused_at: Date | null }>('select paused_at from ai_settings');
  if (settings[0]?.paused_at) return { usable: false, reason: 'aiPaused' };
  const { rows: accounts } = await tx.query<{ id: string; status: string; paused: boolean; has: boolean }>(
    `select a.id,a.status,a.paused_at is not null paused,
       exists (select 1 from platform_ai_models m where m.account_id=a.id and m.model_id=$2) has
     from platform_ai_accounts a where a.provider=$1 order by a.priority,a.connected_at,a.id`,
    [route.provider, route.model_id],
  );
  if (!accounts.length) return { usable: false, reason: 'aiNotConnected' };
  const ready = accounts.filter((account) => account.status === 'active' && !account.paused);
  if (ready.some((account) => account.has)) {
    if (feature === 'transcribe_voice') return { usable: false, reason: 'aiModel' };
    return { usable: true, reason: null };
  }
  if (ready.length) return { usable: false, reason: 'aiModel' };
  if (accounts.some((account) => account.status === 'active' && account.paused))
    return { usable: false, reason: 'aiPaused' };
  if (accounts.some((account) => account.status === 'needs_reconnect'))
    return { usable: false, reason: 'aiKey' };
  return { usable: false, reason: 'aiNotConnected' };
}

/** Providers with at least one active account, in the fixed order the fallback chain walks. */
export async function activePlatformProviders(tx: Transaction): Promise<LinkedProviderId[]> {
  const { rows } = await tx.query<{ provider: LinkedProviderId }>(
    `select distinct provider from platform_ai_accounts where status='active' and paused_at is null`,
  );
  const found = new Set(rows.map((row) => row.provider));
  return ['opencode', 'claude-code', 'codex', 'cline', 'kilo'].filter(
    (provider): provider is LinkedProviderId => found.has(provider as LinkedProviderId),
  );
}

/** The first active model of a provider for the platform pool, used when another provider is tried next. */
export async function platformDefaultModel(tx: Transaction, provider: LinkedProviderId) {
  const { rows } = await tx.query<{ model_id: string }>(
    `select m.model_id from platform_ai_models m join platform_ai_accounts a on a.id=m.account_id
     where a.provider=$1 and a.status='active' and a.paused_at is null
     order by a.priority,a.connected_at,a.id,m.featured desc,m.name,m.model_id limit 1`,
    [provider],
  );
  return rows[0]?.model_id ?? null;
}

/** The agent test and accuracy rows follow the feature they test; this is the routing row they stand for. */
export const routingFeature = (feature: FeatureId): FeatureId => follows[feature] ?? feature;
export { featureRow };
