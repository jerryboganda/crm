import type { Transaction } from '../db.ts';
import { effectivePool, platformRoute } from './platform/routing.ts';
import { platformInForceSql, platformRouteSql } from './versions.ts';

/**
 * Whether an answer that no person read may leave now. It holds the settings until the transaction ends, so a switch
 * that is being turned waits for a message that is leaving, or this waits for the switch.
 */
export async function answersByItself(tx: Transaction) {
  const route = platformRouteSql("'agent_reply'");
  const platformReady = `exists (select 1 from platform_ai_accounts a
    join platform_ai_models m on m.account_id=a.id and m.model_id=${route.model}
    where a.provider=${route.provider} and a.status='active' and a.paused_at is null and a.secret is not null)`;
  const ownReady = `(exists (select 1 from ai_feature_settings f where f.feature='agent_reply' and f.enabled and f.source='provision')
    or exists (select 1 from ai_feature_settings f
      join linked_accounts a on (a.workspace_id,a.provider)=(f.workspace_id,f.source)
      join linked_account_models m on (m.workspace_id,m.account_id,m.model_id)=(a.workspace_id,a.id,f.model_id)
      where f.feature='agent_reply' and f.enabled and f.source<>'provision' and a.status='active' and a.paused_at is null
        and a.secret is not null))`;
  return (
    (
      await tx.query(
        `select 1 from ai_settings s
         where s.automatic
           and s.paused_at is null
           and not exists (select 1 from service_pauses where target='ai')
           and ((${platformInForceSql} and (${route.provider}) is not null and ${platformReady})
             or (not ${platformInForceSql} and ${ownReady}))
         for share of s`,
      )
    ).rows.length > 0
  );
}

/** Stops what the agent wrote and has not sent. Those customers still wait, so a person sees them in the inbox. */
export const holdBack = (tx: Transaction) =>
  tx.query(
    `update messages set state='failed',failure='agentOff' where by_ai and automated and state='queued'
       and attempted_at is null and id::text in (select subject from jobs where kind='message.send')`,
  );

/** The same, once the pool that the agent answers with was stopped. Another pool is no concern of the agent. */
export async function holdBackFrom(tx: Transaction, source: string) {
  const pool = await effectivePool(tx);
  const provider =
    pool === 'platform'
      ? ((await platformRoute(tx, 'agent_reply'))?.provider ?? null)
      : ((
          await tx.query<{ source: string }>(
            "select source from ai_feature_settings where feature='agent_reply'",
          )
        ).rows[0]?.source ?? 'provision');
  if (provider === source) await holdBack(tx);
}

/** With no approved topic left there is nothing the agent may answer alone, so it goes back to suggestions. */
export const withoutTopics = (tx: Transaction) =>
  tx.query(
    `update ai_settings set automatic=false,updated_at=now() where automatic and not exists
       (select 1 from agent_topics where approved_at is not null)`,
  );

export type Mode = 'off' | 'drafts' | 'automatic';
/** What the settings add up to. A pause stops everything, whatever else is switched on. */
export const modeOf = (
  settings: { drafts: boolean; automatic: boolean; paused_at: Date | null } | undefined,
): Mode => (!settings?.drafts || settings.paused_at ? 'off' : settings.automatic ? 'automatic' : 'drafts');
