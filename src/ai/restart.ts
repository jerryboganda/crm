import { audit, type Membership, requireConversation } from '../access.ts';
import { inCase } from '../case-hold.ts';
import type { Transaction } from '../db.ts';
import { ClientError } from '../http.ts';
import { changeHands, freeUp } from '../routing.ts';
import { callAgent, readyIn } from './arrival.ts';

/** Gives a chat back to the agent. Only whoever has it, or someone who supervises it, decides that. */
export async function restartAgent(
  tx: Transaction,
  { id: workspace, role }: Membership,
  actor: string,
  conversation: string,
) {
  const { assignee } = await requireConversation(tx, conversation);
  if (assignee !== actor && role !== 'owner' && role !== 'manager') throw new ClientError(403, 'denied');
  if ((await readyIn(tx, conversation)) !== 'automatic') throw new ClientError(409, 'agentNotAutomatic');
  const { rows } = await tx.query<{ in_case: boolean; waits: boolean; stopped: boolean }>(
    `select ${inCase('c.contact_id')} in_case,c.waiting_since is not null waits,
       exists (select 1 from agent_chats a where a.conversation_id=c.id and a.stopped_at is not null) stopped
     from conversations c where c.id=$1`,
    [conversation],
  );
  if (rows[0].in_case) throw new ClientError(409, 'agentCaseFirst');
  if (!rows[0].stopped && !assignee) return { id: conversation };
  await tx.query(
    `update agent_chats set stopped_at=null,stopped_why=null,restarted_at=clock_timestamp(),unclear=0,offered_image=null where conversation_id=$1`,
    [conversation],
  );
  await tx.query(
    "update ai_drafts set state='discarded',settled_at=now() where conversation_id=$1 and asked_by is null and state='ready'",
    [conversation],
  );
  // Before the chat is free, so nobody else is given a question that the agent is about to answer.
  if (rows[0].waits) await callAgent(tx, workspace, conversation);
  await changeHands(tx, workspace, {
    ...{ chats: [conversation], to: null, by: actor },
    ...{ action: 'conversation.assigned', cause: 'agent' },
  });
  await audit(tx, workspace, actor, 'agent.restarted', conversation);
  await freeUp(tx, workspace);
  return { id: conversation };
}
