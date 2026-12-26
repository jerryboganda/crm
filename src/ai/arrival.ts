import type { Transaction } from '../db.ts';
import { enqueue } from '../jobs.ts';
import { isSuspended } from '../suspension.ts';
import { agentChat } from './agent-chat.ts';
import { profileFor } from './agent.ts';
import { settingsOf } from './gateway.ts';
import { handOver } from './handover.ts';
import { saysPaid, seesAnotherTotal, wantsPerson } from './hearing.ts';
import { type Mode, modeOf } from './mode.ts';

/** People often write one thought in several messages, so the agent waits this long for the next one. */
const pauseSeconds = 6;
/** An answer that has not left by then is a person's work. */
export const busySeconds = 180;
/** A message found this long after it was written came while something was broken. A person looks at what was missed. */
const lateMinutes = 10;

/** What the agent may do on the number of this chat, whoever has it. */
export async function readyIn(tx: Transaction, conversation: string): Promise<Mode> {
  const mode = modeOf(await settingsOf(tx));
  if (mode === 'off') return 'off';
  const { rows } = await tx.query<{ channel_id: string; held: boolean }>(
    `select c.channel_id,exists (select 1 from service_pauses where target='ai') held
     from conversations c join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
     where c.id=$1 and h.kind='whatsapp' and h.archived_at is null and c.erased_at is null`,
    [conversation],
  );
  return rows[0] && !rows[0].held && (await profileFor(tx, rows[0].channel_id)) ? mode : 'off';
}

export type AgentState = 'answers' | 'paused';

/** What the agent does in many chats at once. A chat that it has nothing to do with is left out. */
export async function agentStates(tx: Transaction, conversations: string[]) {
  const states = new Map<string, AgentState>();
  if (!conversations.length || modeOf(await settingsOf(tx)) !== 'automatic') return states;
  const { rows } = await tx.query<{ id: string; channel_id: string; free: boolean }>(
    `select c.id,c.channel_id,c.assignee is null and not exists (select 1 from agent_chats a
         where a.conversation_id=c.id and a.stopped_at is not null) free
     from conversations c join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
     where c.id=any($1::uuid[]) and h.kind='whatsapp' and h.archived_at is null and c.erased_at is null
       and not exists (select 1 from service_pauses where target='ai')`,
    [conversations],
  );
  const spoken = new Set<string>();
  for (const channel of new Set(rows.map(({ channel_id }) => channel_id)))
    if (await profileFor(tx, channel)) spoken.add(channel);
  for (const { id, channel_id, free } of rows)
    if (spoken.has(channel_id)) states.set(id, free ? 'answers' : 'paused');
  return states;
}

/** What the agent does in one chat: answer, write suggestions, or nothing. */
export async function modeIn(tx: Transaction, conversation: string): Promise<Mode> {
  const mode = await readyIn(tx, conversation);
  if (mode !== 'automatic') return mode;
  // Whoever has a chat answers it. The agent does not write over them.
  const { rows } = await tx.query('select 1 from conversations where id=$1 and assignee is null', [
    conversation,
  ]);
  return !rows.length || (await agentChat(tx, conversation))?.stopped_at ? 'off' : mode;
}

/** Holds the chat for the agent and calls it, and has somebody look when no answer comes. */
export async function callAgent(tx: Transaction, workspace: string, conversation: string, delay = 0) {
  await tx.query(
    `insert into agent_chats (workspace_id,conversation_id,busy_until) values ($1,$2,now()+make_interval(secs=>$3))
     on conflict (workspace_id,conversation_id) do update set busy_until=excluded.busy_until`,
    [workspace, conversation, busySeconds],
  );
  await enqueue(tx, workspace, 'agent.reply', conversation, delay);
  await enqueue(tx, workspace, 'agent.watch', conversation, busySeconds + 1);
}

/** Whether the agent takes care of a message that a customer just sent. Otherwise it goes to people as always. */
export async function agentTakes(
  tx: Transaction,
  workspace: string,
  conversation: string,
  text: string,
  sentAt: Date,
) {
  // What a stopped business receives is stored and waits for people. Nothing may be written to its customers.
  if (await isSuspended(tx, workspace)) return false;
  const mode = await modeIn(tx, conversation);
  if (mode === 'off') return false;
  if (mode === 'drafts') {
    await enqueue(tx, workspace, 'agent.reply', conversation, pauseSeconds);
    return false;
  }
  const late = Date.now() - sentAt.getTime() > lateMinutes * 60_000;
  if (saysPaid(text) && (await wasQuoted(tx, conversation)))
    return handOver(tx, workspace, conversation, {
      ...{ reason: 'payment', trouble: 'payment', paid: true, tells: !late },
    });
  if (late) return handOver(tx, workspace, conversation, { reason: 'late', tells: false });
  if (wantsPerson(text)) return handOver(tx, workspace, conversation, { reason: 'asked' });
  if (seesAnotherTotal(text) && (await wasQuoted(tx, conversation)))
    return handOver(tx, workspace, conversation, { reason: 'total' });
  await callAgent(tx, workspace, conversation, pauseSeconds);
  return true;
}

/** Whether the customer was sent a payment page that is still open. */
export const wasQuoted = async (tx: Transaction, conversation: string) =>
  (
    await tx.query(
      `select 1 from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
         join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
       where p.conversation_id=$1 and o.sent_at is not null and o.status='awaiting' limit 1`,
      [conversation],
    )
  ).rows.length > 0;
