import { audit, membership } from './access.ts';
import { Chatwoot, ChatwootError } from './chatwoot.ts';
import { chatwootPlatform, chatwootServer } from './config.ts';
import type { Transaction } from './db.ts';
import { ClientError } from './http.ts';
import { credentialsFor } from './integrations.ts';

export const requireOwner = async (tx: Transaction, workspace: string, actor: string) => {
  if ((await membership(tx, workspace, actor)).role !== 'owner') throw new ClientError(403, 'denied');
};

/** The business's own account on the message server, and the key that opens it. */
export async function accountOf(tx: Transaction, workspace: string) {
  const api = await credentialsFor(tx, workspace, 'chatwoot', 'api');
  if (!api?.secrets[0] || !chatwootPlatform()) throw new ClientError(409, 'messagingUnavailable');
  return { integration: api.id, account: Number(api.external_id), token: api.secrets[0] };
}
export type Account = Awaited<ReturnType<typeof accountOf>>;

/** Changes an inbox that is already there, so its chats stay in one place. */
export async function updateLive({ account, token }: Account, inbox: number, change: object) {
  try {
    await new Chatwoot(chatwootServer()).updateInbox(account, token, inbox, change);
  } catch (error) {
    // Somebody took the inbox away on the message server, and nothing can be renewed there.
    if (error instanceof ChatwootError && error.status === 404) throw new ClientError(409, 'channelGone');
    throw error;
  }
}

/** How a number is used on a phone, answered before anything about it changes. */
export type NumberPlan =
  { use: 'stays' } | { use: 'unused' } | { use: 'moves'; approvedBy: string; agreed: true };

/** Writes down who agreed that a number leaves its phone. It stays on record when connecting fails afterwards. */
export async function recordPlan(
  tx: Transaction,
  workspace: string,
  actor: string,
  plan: NumberPlan,
  phone: string | null,
  channel: string | null,
) {
  if (plan.use !== 'moves') return null;
  const { rows } = await tx.query<{ id: string }>(
    `insert into number_moves (workspace_id,channel_id,phone,approver,recorded_by) values ($1,$2,$3,$4,$5) returning id`,
    [workspace, channel, phone, plan.approvedBy, actor],
  );
  await audit(tx, workspace, actor, 'channel.move-approved', rows[0].id);
  return rows[0].id;
}

export async function settlePlan(
  tx: Transaction,
  channel: string,
  use: NumberPlan['use'],
  move: string | null = null,
) {
  // Only an answer from the app proves a number that stays there, so what was seen before proves nothing about it.
  await tx.query(
    `update channels set phone_use=$2,
       checks_from=case when coalesce(phone_use='stays',false)<>($2='stays') then clock_timestamp() else checks_from end
     where id=$1`,
    [channel, use],
  );
  if (move)
    await tx.query(
      `update number_moves set channel_id=$2,phone=(select address from channels where id=$2 and address ~ '^\\+\\d{7,15}$')
       where id=$1`,
      [move, channel],
    );
}

export const channelIdOf = async (tx: Transaction, integration: string, inbox: number) =>
  (
    await tx.query<{ id: string }>(
      'select id from channels where integration_id=$1 and external_id=$2 and archived_at is null',
      [integration, String(inbox)],
    )
  ).rows[0]?.id;
