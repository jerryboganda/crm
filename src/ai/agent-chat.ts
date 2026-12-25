import type { Transaction } from '../db.ts';

/** Whether the agent is about to answer chat `c`, so that nobody else is asked meanwhile. */
export const agentHas = (chat: string) => `exists (select 1 from agent_chats ac
  where (ac.workspace_id,ac.conversation_id)=(${chat}.workspace_id,${chat}.id) and ac.busy_until>now())`;

/**
 * Ends the agent's part in these chats and stops what it wrote and has not sent. The first reason stays, because a
 * person who takes a chat after a hand-over did not cause it.
 */
export async function stopAgent(tx: Transaction, workspace: string, chats: string[], why: string) {
  await tx.query(
    `insert into agent_chats (workspace_id,conversation_id,stopped_at,stopped_why) select $1,unnest($2::uuid[]),clock_timestamp(),$3
     on conflict (workspace_id,conversation_id) do update
       set stopped_at=excluded.stopped_at,stopped_why=excluded.stopped_why,busy_until=null
       where agent_chats.stopped_at is null`,
    [workspace, chats, why],
  );
  await tx.query(
    `update messages set state='failed',failure='handedOver' where conversation_id=any($1::uuid[])
       and answers_id is not null and state='queued' and attempted_at is null`,
    [chats],
  );
}

export type AgentNotes = {
  /** What the customer said about themselves, in their own words. */
  details?: { name: string; said: string }[];
  product?: { name: string; why: string } | null;
  /** The comparisons this customer was already asked about. */
  compared?: string[];
};
export type AgentChat = {
  busy_until: Date | null;
  stopped_at: Date | null;
  stopped_why: string | null;
  unclear: number;
  offered_image: string | null;
  notes: AgentNotes;
};
export const agentChat = async (tx: Transaction, conversation: string) =>
  (
    await tx.query<AgentChat>(
      'select busy_until,stopped_at,stopped_why,unclear,offered_image,notes from agent_chats where conversation_id=$1',
      [conversation],
    )
  ).rows[0];

/** More answers than this in one chat and one day is a conversation that needs a person. */
export const answersADay = 20;
export const answersToday = async (tx: Transaction, conversation: string, besides: string | null = null) =>
  (
    await tx.query<{ count: number }>(
      `select count(distinct answers_id)::int count from messages where conversation_id=$1 and answers_id is not null
         and answers_id is distinct from (select answers_id from messages where id=$2)
         and state is distinct from 'failed' and created_at>now()-interval '1 day'`,
      [conversation, besides],
    )
  ).rows[0].count;
