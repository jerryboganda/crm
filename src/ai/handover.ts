import { audit, teamOf } from '../access.ts';
import { closedSince } from '../calendar.mjs';
import { openClaim } from '../claims.ts';
import { addEntry, holdSales } from '../case-hold.ts';
import { hasLeft } from '../consent.ts';
import { scoped, type Transaction } from '../db.ts';
import type { Job } from '../jobs.ts';
import { queueReply, replyHours } from '../outbox.ts';
import { lockOrder } from '../orders.ts';
import { holdOutreach, stopOutreach } from '../outreach-stop.ts';
import type { Language } from '../outreach-text.ts';
import { planStops } from '../platform/usage.ts';
import { changeHands, freeUp, nextPerson, notify, supervisors } from '../routing.ts';
import type { EscalationPolicy } from '../workspace.ts';
import { agentChat, type AgentNotes, stopAgent } from './agent-chat.ts';
import { wordsFor } from './agent-words.ts';
import { profileFor } from './agent.ts';
import { languageFor, recentLines } from './drafts.ts';
import { agentMode } from './features.ts';
import { settingsOf } from './gateway.ts';
import type { HandoverReason } from './handover-reasons.ts';
import { linksSent, planFollowup } from './notes.ts';

export type HandoverSummary = Pick<AgentNotes, 'intent' | 'details' | 'product' | 'followup'> & {
  /** The approved links and offers that went to the customer. */
  links?: Awaited<ReturnType<typeof linksSent>>;
  /** What the customer wrote last. */
  asked?: string;
  /** What the agent could not settle, in its own words. */
  toSettle?: string | null;
};
export type Trouble = 'sign-in' | 'activation' | 'payment' | 'refund' | 'complaint';
/** What the next person gets. The test conversations are held against the same summary. */
export const summaryOf = (
  notes: AgentNotes | undefined,
  links: HandoverSummary['links'],
  asked: string | null,
  toSettle: string | null | undefined,
): HandoverSummary => ({
  ...{ intent: notes?.intent, details: notes?.details, product: notes?.product, followup: notes?.followup },
  links,
  asked: asked?.slice(0, 1000) || undefined,
  toSettle: toSettle?.slice(0, 500) || undefined,
});
export type Letting = {
  reason: HandoverReason;
  /** The team that answers for its topic. Left out, the chat stays in its team. */
  team?: string;
  toSettle?: string | null;
  /** Opens a case of this kind and holds the sales messages. */
  trouble?: Trouble;
  /** The customer says that they paid, so somebody looks for the payment and reminders wait. */
  paid?: boolean;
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
  const { reason, team, toSettle = null, trouble, paid, holds, helper, tells = true } = letting;
  const { rows } = await tx.query<{
    assignee: string | null;
    team_id: string | null;
    channel_id: string | null;
    language: Language | null;
    locale: Language;
    auto_assign: boolean;
    time_zone: string;
    policy: EscalationPolicy;
    asked: string | null;
    asked_text: string | null;
    open: boolean;
  }>(
    `select c.assignee,${teamOf('c')} team_id,c.channel_id,c.language,w.locale,w.auto_assign,w.time_zone,w.escalation_policy policy,
       m.id asked,m.said asked_text,coalesce(m.created_at>now()-make_interval(hours=>${replyHours.whatsapp}),false) open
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
  if (agent && !paid) agent.notes = await keepPromise(tx, workspace, conversation, agent.notes);
  const summary = summaryOf(agent?.notes, await linksSent(tx, conversation), chat.asked_text, toSettle);
  await tx.query(
    'insert into agent_handovers (workspace_id,conversation_id,reason,summary) values ($1,$2,$3,$4::jsonb)',
    [workspace, conversation, reason, JSON.stringify(summary)],
  );
  if (chat.asked)
    await tx.query('update messages set needs_answer=true where id=$1 and not needs_answer', [chat.asked]);
  if (holds) await holdOutreach(tx, conversation, null);
  if (trouble) await openCase(tx, workspace, conversation, trouble);
  if (paid && chat.asked) await claimFrom(tx, workspace, conversation, chat.asked);
  await audit(tx, workspace, 'system', 'agent.handed_over', conversation, { after: { reason } });

  let person = chat.assignee;
  if (!person) {
    person = chat.auto_assign ? await nextPerson(tx, workspace, conversation, null, team) : null;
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
  const settings = await settingsOf(tx);
  const told =
    tells &&
    (await agentMode(tx)) === 'automatic' &&
    chat.open &&
    !(await hasLeft(tx, workspace, conversation)) &&
    !(await planStops(tx, workspace, 'messages'));
  if (!told) return true;
  const { hours, holidays } = chat.policy;
  const closed = closedSince(new Date().toISOString(), chat.time_zone, hours, holidays);
  const language =
    languageFor(await recentLines(tx, conversation), agent?.language) ?? chat.language ?? chat.locale;
  const dialect = (await profileFor(tx, chat.channel_id))?.dialect ?? settings?.arabic ?? 'standard';
  const ours = wordsFor(language, dialect);
  const words = ours[closed ? 'closed' : person ? 'person' : 'queue'];
  const says = helper
    ? `${ours.helper.replace('{helper}', helper[language])} ${words}`
    : paid
      ? `${ours.paid} ${words}`
      : words;
  await queueReply(tx, workspace, conversation, says, {
    byAi: true,
    joins: false,
  });
  return true;
}

/**
 * The customer's message ended the time that the agent had agreed with them, and the agent does not go on here. So a
 * colleague gets it as a task. A no, a request to stop or a payment ended it for good.
 */
async function keepPromise(tx: Transaction, workspace: string, conversation: string, notes: AgentNotes) {
  const { followup } = notes;
  if (!followup?.outreach) return notes;
  const { rows } = await tx.query<{ due: Date }>(
    "select due_at due from outreach where id=$1 and state='stopped' and reason='replied' and due_at>now()",
    [followup.outreach],
  );
  if (!rows[0]) return notes;
  const { said, message, task } = followup;
  const kept = await planFollowup(tx, workspace, conversation, 'system', notes, {
    ...notes,
    followup: { said, message, task, at: rows[0].due.toISOString() },
  });
  await tx.query(
    'update agent_chats set notes=$2::jsonb,notes_version=notes_version+1 where conversation_id=$1',
    [conversation, JSON.stringify(kept)],
  );
  return kept;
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

/** Puts the one order that waits for a payment in front of the people who check payments. With several, the case is enough. */
async function claimFrom(tx: Transaction, workspace: string, conversation: string, message: string) {
  const { rows } = await tx.query<{ ref: string; recorded: boolean }>(
    `select o.ref,exists (select 1 from manual_payments y where y.ref=o.ref and y.state='waiting') recorded
     from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
       join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
     where p.conversation_id=$1 and o.sent_at is not null and o.status='awaiting' limit 2`,
    [conversation],
  );
  if (rows.length !== 1 || rows[0].recorded) return;
  const order = await lockOrder(tx, rows[0].ref);
  if (order?.status === 'awaiting') await openClaim(tx, workspace, order, { by: null, message });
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
