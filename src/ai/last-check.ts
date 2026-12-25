import { hasLeft } from '../consent.ts';
import { inCase } from '../case-hold.ts';
import type { Transaction } from '../db.ts';
import { ClientError } from '../http.ts';
import { inForce } from '../knowledge.ts';
import { refsIn, sendOffer } from '../offers.ts';
import { replyWindowHours } from '../outbox.ts';
import { planStops } from '../platform/usage.ts';
import { answersADay, answersToday } from './agent-chat.ts';

type Leaving = { id: string; conversation_id: string; answers_id: string | null; text: string };

/**
 * Why an answer of the agent may not leave after all, or nothing. It runs in the transaction that lets the message go, and
 * holds the chat until then, so somebody who takes it or a customer who writes comes clearly before or after. The caller
 * has checked that the agent may answer at all.
 */
export async function agentStops(tx: Transaction, workspace: string, message: Leaving) {
  const { conversation_id: conversation, answers_id: answers } = message;
  await tx.query('select 1 from conversations where id=$1 for no key update', [conversation]);
  const { rows } = await tx.query<{
    taken: boolean;
    overtaken: boolean;
    closed: boolean;
    in_case: boolean;
  }>(
    `select c.assignee is not null or exists (select 1 from agent_chats a
         where (a.workspace_id,a.conversation_id)=(c.workspace_id,c.id) and a.stopped_at is not null) taken,
       exists (select 1 from messages m where m.conversation_id=c.id and m.direction='incoming' and m.needs_answer
         and m.arrival>(select b.arrival from messages b where b.id=$2)) overtaken,
       not exists (select 1 from messages m where m.conversation_id=c.id and m.direction='incoming'
         and m.created_at>now()-make_interval(hours=>${replyWindowHours})) closed,
       ${inCase('c.contact_id')} in_case
     from conversations c where c.id=$1`,
    [conversation, answers],
  );
  const chat = rows[0];
  if (!chat || chat.taken) return 'handedOver';
  if (chat.overtaken) return 'overtaken';
  if (chat.closed) return 'windowClosed';
  if (chat.in_case) return 'caseOpen';
  if (await hasLeft(tx, workspace, conversation)) return 'customerLeft';
  if ((await answersToday(tx, conversation, message.id)) >= answersADay) return 'agentLimit';
  if (await planStops(tx, workspace, 'messages', 1)) return 'agentLimit';
  if (await unapproved(tx, answers)) return 'agentOff';
  if (await sourceOver(tx, answers)) return 'sourceOver';
  try {
    for (const ref of refsIn(message.text)) await sendOffer(tx, conversation, ref, null);
  } catch (error) {
    if (error instanceof ClientError) return 'sourceOver';
    throw error;
  }
  return null;
}

/** The manager took the approval of its topic back, or closed the topic. */
const unapproved = async (tx: Transaction, answers: string | null) =>
  (
    await tx.query(
      `select 1 from ai_drafts d join agent_topics t on (t.workspace_id,t.id)=(d.workspace_id,d.topic_id)
       where d.answers_id=$1 and d.state='used' and (t.approved_at is null or t.archived_at is not null)`,
      [answers],
    )
  ).rows.length > 0;

/** An answer, link, picture or price it relies on has ended or changed since it was written. */
const sourceOver = async (tx: Transaction, answers: string | null) =>
  (
    await tx.query(
      `select 1 from ai_drafts d cross join lateral jsonb_to_recordset(d.sources) s(kind text,id text,version int)
       where d.answers_id=$1 and d.state='used' and case s.kind
         when 'answer' then not exists (select 1 from approved_answers a where a.id::text=s.id and ${inForce('a')})
         when 'link' then not exists (select 1 from approved_links l where l.id::text=s.id and ${inForce('l')})
         when 'image' then not exists (select 1 from media_assets i where i.id::text=s.id and ${inForce('i')})
         when 'offer' then not exists (select 1 from products p where p.id::text=s.id and p.active
           and (p.price_until is null or p.price_until>now()) and (s.version is null or s.version=(select max(v.version)
             from product_versions v where (v.workspace_id,v.product_id)=(p.workspace_id,p.id))))
         when 'quote' then not exists (select 1 from quotes q where q.id::text=s.id and q.expires_at>now())
         else false end limit 1`,
      [answers],
    )
  ).rows.length > 0;
