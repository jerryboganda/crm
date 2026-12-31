import { z } from 'zod';
import { audit, membership } from '../access.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, uuid } from '../http.ts';
import { measured } from './calibration.ts';
import { type FeatureId, type FeatureRow, featureIds, featureRow, featureRows, follows } from './features.ts';
import { freeModels } from './linked/opencode.ts';
import { effortSchema, type Effort } from './linked/providers.ts';
import { holdBack } from './mode.ts';
import { effectivePool } from './platform/routing.ts';
import { endPasses, holdTopics, versionsNow } from './versions.ts';

export const featureAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('save'),
      feature: z.enum(featureIds),
      enabled: z.boolean(),
      source: z
        .string()
        .trim()
        .regex(/^[a-z][a-z0-9-]{1,39}$/),
      model: z
        .string()
        .trim()
        .regex(/^[\w.:/@-]{1,200}$/)
        .nullable()
        .optional(),
      effort: effortSchema.nullable().optional(),
      mode: z.enum(['silent', 'on']).nullable().optional(),
    })
    .strict(),
  z.object({ action: z.literal('fallback'), fallback: z.boolean() }).strict(),
]);
export type FeatureAction = z.infer<typeof featureAction>;

/**
 * The legacy mirror columns on ai_settings follow the feature rows: `drafts` mirrors the agent reply row (the one
 * that `automatic` depends on), `voice` the transcription row and `checks` the reply check row and its mode.
 * Readings that moved to the feature rows ignore these; older screens, reports and tests still read them.
 */
export async function syncMirrors(tx: Transaction, workspace: string) {
  const rows = await featureRows(tx);
  const by = Object.fromEntries(rows.map((row) => [row.feature, row])) as Record<FeatureId, FeatureRow>;
  const drafts = by.agent_reply.enabled;
  const voice = by.transcribe_voice.enabled;
  const checks = !by.check_reply.enabled ? 'off' : by.check_reply.mode === 'silent' ? 'silent' : 'on';
  await tx.query("select set_config('crm.skip_feature_sync','1',true)");
  await tx.query(
    `insert into ai_settings (workspace_id,drafts,voice,checks) values ($1,$2,$3,$4)
     on conflict (workspace_id) do update set drafts=excluded.drafts,
       automatic=ai_settings.automatic and excluded.drafts,voice=excluded.voice,checks=excluded.checks,updated_at=now()`,
    [workspace, drafts, voice, checks],
  );
  await tx.query("select set_config('crm.skip_feature_sync','0',true)");
}

async function save(actor: string, workspace: string, action: Extract<FeatureAction, { action: 'save' }>) {
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      if (member.role !== 'owner') throw new ClientError(403, 'denied');
      // While the operator's platform pool serves this business, its routing is the operator's alone to change.
      if ((await effectivePool(tx)) === 'platform') throw new ClientError(409, 'aiManaged');
      // First, as everywhere else, so nobody who settles a topic meanwhile waits for this and this for them.
      await holdTopics(tx, workspace);
      const { model: before } = await versionsNow(tx);
      const current = await featureRow(tx, action.feature);
      const source = action.source;
      const model =
        source === 'provision'
          ? null
          : (action.model ?? (current.source === source ? current.model_id : null));
      const effort: Effort | null =
        source === 'provision'
          ? null
          : action.effort !== undefined
            ? action.effort
            : current.source === source
              ? current.effort
              : null;
      const moved = source !== current.source || model !== current.model_id;
      if (follows[action.feature] && moved) throw new ClientError(409, 'aiTestModel');
      let mode =
        action.feature === 'check_reply'
          ? action.enabled
            ? (action.mode ?? current.mode ?? 'silent')
            : null
          : null;
      if (source === 'provision') {
        if (action.enabled) {
          const purpose = action.feature === 'transcribe_voice' ? 'speech' : 'text';
          const service = await tx.query(
            'select 1 from ai_services where purpose=$1 and removed_at is null',
            [purpose],
          );
          if (!service.rows.length)
            throw new ClientError(409, purpose === 'speech' ? 'aiSpeechMissing' : 'aiNotConnected');
        }
      } else {
        if (!model) throw new ClientError(409, 'aiModel');
        const { rows: accounts } = await tx.query<{ id: string; audio: boolean; tier: string }>(
          `select a.id,coalesce(m.audio,false) audio,coalesce(m.tier,'') tier
           from linked_accounts a
           left join linked_account_models m on m.workspace_id=a.workspace_id and m.account_id=a.id and m.model_id=$2
           where a.provider=$1 and a.status='active' and a.secret is not null
           order by a.priority,a.connected_at,a.id`,
          [source, model],
        );
        if (!accounts.length) throw new ClientError(409, 'aiNotConnected');
        const found = accounts.find(
          (account) =>
            account.tier &&
            !(account.tier === 'free' && !freeModels) &&
            (action.feature !== 'transcribe_voice' || account.audio),
        );
        if (!found) throw new ClientError(409, 'aiModel');
      }
      const write = () =>
        tx.query(
          `insert into ai_feature_settings (workspace_id,feature,enabled,source,model_id,effort,mode,updated_by)
           values ($1,$2,$3,$4,$5,$6,$7,$8)
           on conflict (workspace_id,feature) do update set enabled=excluded.enabled,source=excluded.source,
             model_id=excluded.model_id,effort=excluded.effort,mode=excluded.mode,updated_by=excluded.updated_by,updated_at=now()`,
          [
            ...[workspace, action.feature, action.enabled],
            ...(follows[action.feature] ? ['provision', null, null] : [source, model, effort]),
            ...[mode, actor],
          ],
        );
      await write();
      // Showing findings to staff needs a model that passed the accuracy test, whichever pool serves it.
      if (mode === 'on' && (moved || current.mode !== 'on') && !(await measured(tx))) {
        if (current.mode !== 'on') throw new ClientError(409, 'aiNotMeasured');
        // Findings from a model nobody has measured go back to being a trial.
        mode = 'silent';
        await write();
      }
      const next: FeatureRow = {
        feature: action.feature,
        enabled: action.enabled,
        source,
        model_id: model,
        effort,
        mode,
      };
      await syncMirrors(tx, workspace);
      if (action.feature === 'agent_reply' && !next.enabled) await holdBack(tx);
      if ((await versionsNow(tx)).model !== before) await endPasses(tx, workspace);
      await audit(tx, workspace, actor, 'ai.feature', next.feature, {
        before: {
          enabled: current.enabled,
          source: current.source,
          model: current.model_id,
          effort: current.effort,
          mode: current.mode,
        },
        after: {
          enabled: next.enabled,
          source: next.source,
          model: next.model_id,
          effort: next.effort,
          mode: next.mode,
        },
      });
      return next;
    },
    'ai.feature',
  );
}

export async function featureSettings(actor: string, workspace: string, action: FeatureAction) {
  uuid.parse(workspace);
  if (action.action === 'save') return save(actor, workspace, action);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await membership(tx, workspace, actor);
      if (member.role !== 'owner') throw new ClientError(403, 'denied');
      if ((await effectivePool(tx)) === 'platform') throw new ClientError(409, 'aiManaged');
      await tx.query(
        `insert into ai_linked_settings (workspace_id,fallback,updated_by) values ($1,$2,$3)
         on conflict (workspace_id) do update set fallback=excluded.fallback,updated_by=excluded.updated_by,updated_at=now()`,
        [workspace, action.fallback, actor],
      );
      await audit(tx, workspace, actor, 'ai.fallback', workspace, { after: { fallback: action.fallback } });
      return { fallback: action.fallback };
    },
    'ai.fallback',
  );
}
