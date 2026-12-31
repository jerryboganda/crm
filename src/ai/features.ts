import { z } from 'zod';
import type { Transaction } from '../db.ts';
import { freeModels } from './linked/opencode.ts';
import type { Effort } from './linked/providers.ts';
import { effectivePool, platformRoute, platformUsability } from './platform/routing.ts';

/** Every AI feature an owner can route, with the old operation each replaces. */
export const featureIds = [
  'draft_reply',
  'draft_comment',
  'check_reply',
  'agent_reply',
  'agent_test',
  'calibration',
  'profile_trial',
  'transcribe_voice',
] as const;
export type FeatureId = (typeof featureIds)[number];
export const featureSchema = z.enum(featureIds);

/** Features that work on text through a linked provider; voice notes stay with the provision pool and OpenCode audio. */
export const textFeatures: FeatureId[] = [
  'draft_reply',
  'draft_comment',
  'check_reply',
  'agent_reply',
  'agent_test',
  'calibration',
  'profile_trial',
];

export type FeatureMode = 'silent' | 'on';
export type FeatureRow = {
  feature: FeatureId;
  enabled: boolean;
  /** `provision` is Settings → AI's own slots; any other value names a linked provider such as `opencode`. */
  source: string;
  /** Null for the provision pool, the linked provider's model id otherwise. */
  model_id: string | null;
  /** Reasoning effort for a linked provider. Null leaves it to the provider. */
  effort: Effort | null;
  /** Reply checks only. */
  mode: FeatureMode | null;
};

/** The trial-style rows start enabled as they always were allowed without a switch. */
const startsOn: FeatureId[] = ['agent_test', 'calibration', 'profile_trial'];

export const defaultFeature = (feature: FeatureId): FeatureRow => ({
  feature,
  enabled: startsOn.includes(feature),
  source: 'provision',
  model_id: null,
  effort: null,
  mode: null,
});

/**
 * A test says something only about the model that was tested. So the test conversations are answered by whatever answers
 * customers, and the accuracy test measures whatever checks replies. Only their on/off switch is their own.
 */
export const follows: Partial<Record<FeatureId, FeatureId>> = {
  agent_test: 'agent_reply',
  calibration: 'check_reply',
};

export async function featureRows(tx: Transaction): Promise<FeatureRow[]> {
  const { rows } = await tx.query<FeatureRow>(
    'select feature,enabled,source,model_id,effort,mode from ai_feature_settings',
  );
  const found = new Map(rows.map((row) => [row.feature, row]));
  const own = (feature: FeatureId) => found.get(feature) ?? defaultFeature(feature);
  return featureIds.map((feature) => {
    const { source, model_id, effort } = own(follows[feature] ?? feature);
    return { ...own(feature), source, model_id, effort };
  });
}

export async function featureRow(tx: Transaction, feature: FeatureId): Promise<FeatureRow> {
  return (await featureRows(tx)).find((row) => row.feature === feature)!;
}

export type Usability = { usable: boolean; reason: string | null };

const purposeOf = (feature: FeatureId) => (feature === 'transcribe_voice' ? 'speech' : 'text');

/**
 * Whether this row can run right now on the workspace's own pool, whichever source it names. `reason` is a ClientError
 * code the screens already know: aiOff when disabled, aiPaused for a paused pool, aiNotConnected without a service or
 * account, aiKey for a sign-in that ended, aiModel for a model that is gone or cannot do this feature.
 */
export async function featureUsability(tx: Transaction, row: FeatureRow): Promise<Usability> {
  if (!row.enabled) return { usable: false, reason: 'aiOff' };
  if (row.source === 'provision') {
    const { rows } = await tx.query<{ agreed_at: Date | null; paused_at: Date | null }>(
      'select agreed_at,paused_at from ai_settings',
    );
    const settings = rows[0];
    if (!settings?.agreed_at) return { usable: false, reason: 'aiNotConnected' };
    if (settings.paused_at) return { usable: false, reason: 'aiPaused' };
    const { rows: services } = await tx.query(
      'select 1 from ai_services where purpose=$1 and removed_at is null',
      [purposeOf(row.feature)],
    );
    if (!services.length) return { usable: false, reason: 'aiNotConnected' };
    return { usable: true, reason: null };
  }
  // The pause on the AI page stops everything. A linked account can be paused by itself as well.
  if (!row.model_id) return { usable: false, reason: 'aiModel' };
  const { rows: accounts } = await tx.query<{
    id: string;
    status: string;
    paused: boolean;
    has: boolean;
    audio: boolean;
    tier: string | null;
  }>(
    `select a.id,a.status,coalesce((select s.paused_at from ai_settings s),a.paused_at) is not null paused,
       m.model_id is not null has,coalesce(m.audio,false) audio,m.tier
     from linked_accounts a
     left join linked_account_models m on m.workspace_id=a.workspace_id and m.account_id=a.id and m.model_id=$2
     where a.provider=$1 order by a.priority,a.connected_at,a.id`,
    [row.source, row.model_id],
  );
  if (!accounts.length) return { usable: false, reason: 'aiNotConnected' };
  const ready = accounts.filter((account) => account.status === 'active' && !account.paused);
  const usable = ready.some(
    (account) =>
      account.has &&
      !(account.tier === 'free' && !freeModels) &&
      (row.feature !== 'transcribe_voice' || account.audio),
  );
  if (usable) return { usable: true, reason: null };
  if (ready.length) return { usable: false, reason: 'aiModel' };
  if (accounts.some((account) => account.status === 'active' && account.paused))
    return { usable: false, reason: 'aiPaused' };
  if (accounts.some((account) => account.status === 'needs_reconnect'))
    return { usable: false, reason: 'aiKey' };
  return { usable: false, reason: 'aiNotConnected' };
}

export type FeatureNow = {
  feature: FeatureId;
  enabled: boolean;
  source: string;
  model: string | null;
  effort: Effort | null;
  mode: FeatureMode | null;
  usable: boolean;
  reason: string | null;
};

/**
 * What one feature runs on right now, whichever pool serves the workspace: the operator's platform routing while
 * that pool is in force (every text feature is on when a route exists), else the workspace's own row.
 */
export async function featureNow(tx: Transaction, feature: FeatureId): Promise<FeatureNow> {
  const row = await featureRow(tx, feature);
  if (feature !== 'transcribe_voice' && (await effectivePool(tx)) === 'platform') {
    const route = await platformRoute(tx, feature);
    const mode = feature === 'check_reply' ? (row.mode ?? 'silent') : null;
    if (!route)
      return {
        feature,
        enabled: false,
        source: 'platform',
        model: null,
        effort: null,
        mode,
        usable: false,
        reason: 'aiNotConnected',
      };
    const state = await platformUsability(tx, route, feature);
    return {
      feature,
      enabled: true,
      source: route.provider,
      model: route.model_id,
      effort: route.effort,
      mode,
      usable: state.usable,
      reason: state.reason,
    };
  }
  const state = await featureUsability(tx, row);
  return {
    feature,
    enabled: row.enabled,
    source: row.source,
    model: row.model_id,
    effort: row.effort,
    mode: row.mode,
    usable: state.usable,
    reason: state.reason,
  };
}

/** What the agent may do now, from its feature row and its pool's pause. */
export async function agentMode(tx: Transaction): Promise<'off' | 'drafts' | 'automatic'> {
  const now = await featureNow(tx, 'agent_reply');
  if (!now.enabled || !now.usable) return 'off';
  const { rows } = await tx.query<{ automatic: boolean }>('select automatic from ai_settings');
  return rows[0]?.automatic ? 'automatic' : 'drafts';
}

/** How replies are checked now, whichever pool does it. */
export async function checksNow(tx: Transaction) {
  const now = await featureNow(tx, 'check_reply');
  return {
    checks: now.enabled ? (now.mode ?? 'silent') : ('off' as const),
    paused: now.reason === 'aiPaused',
  };
}

/** Whether a feature may be used through our provision pool right now (the legacy `drafts`/`voice` meaning). */
export async function provisionReady(tx: Transaction, feature: FeatureId) {
  return (
    await featureUsability(tx, {
      ...(await featureRow(tx, feature)),
      source: 'provision',
      model_id: null,
      effort: null,
    })
  ).usable;
}
