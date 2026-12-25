import type { Transaction } from '../db.ts';

/**
 * Whether an answer that no person read may leave now. It holds the settings until the transaction ends, so a switch
 * that is being turned waits for a message that is leaving, or this waits for the switch.
 */
export const answersByItself = async (tx: Transaction) =>
  (
    await tx.query(
      `select 1 from ai_settings where automatic and drafts and paused_at is null
         and not exists (select 1 from service_pauses where target='ai') for share of ai_settings`,
    )
  ).rows.length > 0;

/** Stops what the agent wrote and has not sent. Those customers still wait, so a person sees them in the inbox. */
export const holdBack = (tx: Transaction) =>
  tx.query(
    `update messages set state='failed',failure='agentOff' where by_ai and automated and state='queued'
       and attempted_at is null and id::text in (select subject from jobs where kind='message.send')`,
  );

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
