import { audit, teamOf } from '../access.ts';
import { closedSince } from '../calendar.mjs';
import { addEntry, holdSales } from '../case-hold.ts';
import { hasLeft } from '../consent.ts';
import { scoped, type Transaction } from '../db.ts';
import type { Job } from '../jobs.ts';
import { queueReply, replyWindowHours } from '../outbox.ts';
import { holdOutreach, stopOutreach } from '../outreach-stop.ts';
import type { Language } from '../outreach-text.ts';
import { planStops } from '../platform/usage.ts';
import { changeHands, freeUp, nextPerson, notify, supervisors } from '../routing.ts';
import type { EscalationPolicy } from '../workspace.ts';
import { agentChat, type AgentNotes, stopAgent } from './agent-chat.ts';
import { agentWords } from './agent-words.ts';
import { settingsOf } from './gateway.ts';
import type { HandoverReason } from './handover-reasons.ts';
import { modeOf } from './mode.ts';

export type HandoverSummary = AgentNotes & {
  /** What the customer wrote last. */
  asked?: string;
  /** What the agent could not settle, in its own words. */
  toSettle?: string | null;
};
type Trouble = 'sign-in' | 'payment' | 'refund' | 'complaint';
export type Letting = {
  reason: HandoverReason;
  /** The team that answers for its topic. Left out, the chat stays in its team. */
  team?: string;
  toSettle?: string | null;
  /** Opens a case of this kind and holds the sales messages. */
  trouble?: Trouble;
  /** Holds what would sell something, for a question that is not about buying. */
  holds?: boolean;
  /** What the business calls whoever answers this topic. */
  helper?: Record<Language, string>;
  /** False when the customer should not hear from the agent any more. */
  tells?: boolean;
};

/**
 * The one way the agent gives a chat to people. Everything it had on its way stops, the next person gets what it knows,
 * and the customer hears honestly what happens now. A second call for the same chat changes nothing.
 */
export async function handOver(tx: Transaction, workspace: string, conversation: string, letting: Letting) {
  const { reason, team, toSettle = null, trouble, holds, helper, tells = true } = letting;
  const { rows } = await tx.query<{
    assignee: string | null;
    team_id: string | null;
    language: Language | null;
    locale: Language;
    auto_assign: boolean;
    time_zone: string;
    policy: EscalationPolicy;
    asked: string | null;
    asked_text: string | null;
    open: boolean;
  }>(
    `select c.assignee,${teamOf('c')} team_id,c.language,w.locale,w.auto_assign,w.time_zone,w.escalation_policy policy,
       m.id asked,m.said asked_text,coalesce(m.created_at>now()-make_interval(hours=>${replyWindowHours}),false) open
     from conversations c join workspaces w on w.id=c.workspace_id
       left join lateral (select i.id,i.created_at,concat_ws(E'\\n',nullif(i.text,''),(select string_agg(t.text,E'\\n' order by a.id)
           from attachments a join transcripts t on (t.workspace_id,t.attachment_id)=(a.workspace_id,a.id)
           where a.message_id=i.id)) said
         from messages i where i.conversation_id=c.id and i.direction='incoming' and not i.imported
         order by i.arrival desc limit 1) m on true
     where c.id=$1 and c.erased_at is null for no key update of c`,
    [conversation],
  );
  const chat = rows[0];
  const agent = await agentChat(tx, conversation);
  if (!chat || agent?.stopped_at) return false;
  await stopAgent(tx, workspace, [conversation], reason);
  await stopOutreach(tx, { conversation }, 'staffTook', { automaticOnly: true });
  const summary: HandoverSummary = {
    ...agent?.notes,
    asked: chat.asked_text?.slice(0, 1000) || undefined,
    toSettle: toSettle?.slice(0, 500) || undefined,
  };
  await tx.query(
    'insert into agent_handovers (workspace_id,conversation_id,reason,summary) values ($1,$2,$3,$4::jsonb)',
    [workspace, conversation, reason, JSON.stringify(summary)],
  );
  if (chat.asked)
    await tx.query('update messages set needs_answer=true where id=$1 and not needs_answer', [chat.asked]);
  if (holds) await holdOutreach(tx, conversation, null);
  if (trouble) await openCase(tx, workspace, conversation, trouble);
  await audit(tx, workspace, 'system', 'agent.handed_over', conversation, { after: { reason } });

  let person = chat.assignee;
  if (!person) {
    person = chat.auto_assign ? await nextPerson(tx, workspace, team ?? chat.team_id, chat.language) : null;
    if (person || team)
      await changeHands(tx, workspace, {
        ...{ chats: [conversation], to: person, by: 'system', action: 'conversation.routed' },
        ...(team && { team }),
        cause: team ? 'topic' : 'agent',
      });
    // With nobody free the chat waits in the shared queue, and whoever supervises it hears that at once.
    if (!person) {
      await notify(tx, workspace, await supervisors(tx, conversation), 'handover', conversation);
      if (chat.auto_assign) await freeUp(tx, workspace);
    }
  }
  // Sending looks at the switch again, so this needs no lock on it.
  const told =
    tells &&
    modeOf(await settingsOf(tx)) === 'automatic' &&
    chat.open &&
    !(await hasLeft(tx, workspace, conversation)) &&
    !(await planStops(tx, workspace, 'messages'));
  if (!told) return true;
  const { hours, holidays } = chat.policy;
  const closed = closedSince(new Date().toISOString(), chat.time_zone, hours, holidays);
  const language = chat.language ?? chat.locale;
  const words = agentWords[language][closed ? 'closed' : person ? 'person' : 'queue'];
  const says = helper
    ? `${agentWords[language].helper.replace('{helper}', helper[language])} ${words}`
    : words;
  await queueReply(tx, workspace, conversation, says, {
    byAi: true,
    joins: false,
  });
  return true;
}

/** One case for one trouble of a customer, due today, for whoever gets the chat. Its entries never quote the customer. */
async function openCase(tx: Transaction, workspace: string, conversation: string, kind: Trouble) {
  const id = crypto.randomUUID();
  const { rows } = await tx.query(
    `insert into customer_cases (workspace_id,id,category_id,conversation_id,due_at,cause)
     select $1,$2,k.id,$3,now()+interval '1 day','agent' from case_categories k where k.kind=$4
       and not exists (select 1 from customer_cases o where o.conversation_id=$3 and o.status<>'closed') returning id`,
    [workspace, id, conversation, kind],
  );
  if (!rows.length) return;
  await addEntry(tx, workspace, id, null, {});
  await holdSales(tx, conversation);
  await audit(tx, workspace, 'system', 'case.opened', id, { after: { status: 'open', owner: null } });
}

/** An answer that did not leave is settled by a person, unless a newer turn or a person has it already. */
export async function answerFailed({ workspace_id: workspace, subject: id }: Job) {
  await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ conversation: string; failure: string | null }>(
      `select m.conversation_id conversation,m.failure from messages m where m.id=$1 and m.state='failed' and m.answers_id is not null
         and not exists (select 1 from messages n where n.conversation_id=m.conversation_id and n.answers_id is not null
           and n.answers_id<>m.answers_id and n.arrival>m.arrival and n.state is distinct from 'failed')`,
      [id],
    );
    if (!rows[0]) return;
    const { conversation, failure } = rows[0];
    const reasons: Record<string, HandoverReason> = {
      agentOff: 'off',
      sourceOver: 'expired',
      imageOver: 'expired',
      linkOver: 'expired',
      caseOpen: 'caseOpen',
      customerLeft: 'optedOut',
      agentLimit: 'tooMany',
    };
    await handOver(tx, workspace, conversation, { reason: reasons[failure ?? ''] ?? 'notSent' });
  });
}

/** Runs when an answer should have left by now. A turn that hangs, or a service that is held, never leaves anyone alone. */
export async function watchAnswer({ workspace_id: workspace, subject: conversation }: Job) {
  await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query(
      'select 1 from agent_chats where conversation_id=$1 and stopped_at is null and busy_until<=now()',
      [conversation],
    );
    if (rows.length) await handOver(tx, workspace, conversation, { reason: 'tooLate' });
  });
}
