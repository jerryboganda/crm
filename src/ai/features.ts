import { z } from 'zod';
import type { Transaction } from '../db.ts';
import { freeModels } from './linked/opencode.ts';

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

export type FeatureMode = 'silent' | 'on';
export type FeatureRow = {
  feature: FeatureId;
  enabled: boolean;
  /** `provision` is Settings → AI's own slots; any other value names a linked provider such as `opencode`. */
  source: string;
  /** Null for the provision pool, the linked provider's model id otherwise. */
  model_id: string | null;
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
    'select feature,enabled,source,model_id,mode from ai_feature_settings',
  );
  const found = new Map(rows.map((row) => [row.feature, row]));
  const own = (feature: FeatureId) => found.get(feature) ?? defaultFeature(feature);
  return featureIds.map((feature) => {
    const { source, model_id } = own(follows[feature] ?? feature);
    return { ...own(feature), source, model_id };
  });
}

export async function featureRow(tx: Transaction, feature: FeatureId): Promise<FeatureRow> {
  return (await featureRows(tx)).find((row) => row.feature === feature)!;
}

export type Usability = { usable: boolean; reason: string | null };

const purposeOf = (feature: FeatureId) => (feature === 'transcribe_voice' ? 'speech' : 'text');

/**
 * Whether this row can run right now, whichever pool it names. `reason` is a ClientError code the screens already
 * know: aiOff when disabled, aiPaused for a paused pool, aiNotConnected without a service or account, aiKey for a
 * sign-in that ended, aiModel for a model that is gone or cannot do this feature.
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
  const { rows: accounts } = await tx.query<{
    id: string;
    status: string;
    paused_at: Date | null;
  }>(
    `select id,status,coalesce((select s.paused_at from ai_settings s),paused_at) paused_at
     from linked_accounts where provider=$1`,
    [row.source],
  );
  const account = accounts[0];
  if (!account) return { usable: false, reason: 'aiNotConnected' };
  if (account.paused_at) return { usable: false, reason: 'aiPaused' };
  if (account.status === 'needs_reconnect') return { usable: false, reason: 'aiKey' };
  if (account.status !== 'active') return { usable: false, reason: 'aiNotConnected' };
  if (!row.model_id) return { usable: false, reason: 'aiModel' };
  const { rows: models } = await tx.query<{ audio: boolean; tier: string }>(
    'select audio,tier from linked_account_models where account_id=$1 and model_id=$2',
    [account.id, row.model_id],
  );
  const model = models[0];
  if (!model) return { usable: false, reason: 'aiModel' };
  if (model.tier === 'free' && !freeModels) return { usable: false, reason: 'aiModel' };
  if (row.feature === 'transcribe_voice' && !model.audio) return { usable: false, reason: 'aiModel' };
  return { usable: true, reason: null };
}

/** What the agent may do now, from its feature row and its pool's pause. */
export async function agentMode(tx: Transaction): Promise<'off' | 'drafts' | 'automatic'> {
  const row = await featureRow(tx, 'agent_reply');
  const state = await featureUsability(tx, row);
  if (!state.usable) return 'off';
  const { rows } = await tx.query<{ automatic: boolean }>('select automatic from ai_settings');
  return rows[0]?.automatic ? 'automatic' : 'drafts';
}

/** How replies are checked now, whichever pool does it. */
export async function checksNow(tx: Transaction) {
  const row = await featureRow(tx, 'check_reply');
  return {
    checks: row.enabled ? (row.mode ?? 'silent') : ('off' as const),
    paused: (await featureUsability(tx, { ...row, enabled: true })).reason === 'aiPaused',
  };
}

/** Whether a feature may be used through our provision pool right now (the legacy `drafts`/`voice` meaning). */
export async function provisionReady(tx: Transaction, feature: FeatureId) {
  return (
    await featureUsability(tx, { ...(await featureRow(tx, feature)), source: 'provision', model_id: null })
  ).usable;
}
