import { z } from 'zod';
import {
  audit,
  auditOnce,
  inScope,
  isColleague,
  type Membership,
  membership,
  opensFor,
  outOfReach,
  readsInbox,
  worksInbox,
} from './access.ts';
import { reading, scoped, type Transaction } from './db.ts';
import type { ChannelKind } from './channels.ts';
import { type MailFields, mailIn, ownAddresses, type ShownMail, shownMail } from './email.ts';
import { ClientError, uuid } from './http.ts';
import type { MessageContext } from './meta-messages.ts';
import { canSend, staffWindow, windowed } from './outbox.ts';
import { type Account, accountsOf } from './accounts.ts';
import { inCase } from './case-hold.ts';
import { casesOf } from './cases.ts';
import { fileOf, type ProofFile } from './claims.ts';
import { consentOf } from './consent.ts';
import { type DealSource, ownerOf, paidUnder, sourceOf } from './deal-facts.ts';
import { type Exclusion, type Intent, twin, type Twin } from './deals.ts';
import type { SaleKind } from './orders.ts';
import { cursor, encodeCursor, searchPatterns } from './inbox.ts';
import { leaveMissed } from './outreach-hand.ts';
import type { OutreachKind } from './outreach-text.ts';
import {
  checkFilters,
  type ContactField,
  fieldFilters,
  fieldsMatch,
  fieldsOf,
  meetsFilters,
  saveFields,
} from './custom-fields.ts';
import { hasLabel, type Label, labelContact, labelsOf } from './labels.ts';
import { isZone, likelyZone } from './zones.ts';
import { homeOf } from './places.ts';
import { readyTemplates, suits } from './templates.ts';
import { followDates } from './reminder-rules.ts';
import { featureRow, featureUsability } from './ai/features.ts';
import { readyIn } from './ai/arrival.ts';
import { readyDraft } from './ai/drafts.ts';
import type { HandoverSummary } from './ai/handover.ts';
import { notesIn } from './ai/notes.ts';
import type { Category } from './ai/judge.ts';
import type { Transcript } from './ai/transcripts.ts';
import { isLead, type Lead, leadJson, leadOf } from './leads.ts';
import { handlingIn } from './handling.ts';
import { type OwnerTrace, ownerTrace } from './order-owner.ts';
import { orderSought, soldAs } from './order-search.ts';
import { forAgent, type NextStep, nextStep, type Outcome } from './tasks.ts';
import { eventsIn, type SenderKind, senderKind, type ThreadEvent } from './trail.ts';
import { dueFor, type Wait, waitsOf } from './waits.ts';
import { seen } from './views.ts';

export type Delivery = 'queued' | 'sending' | 'sent' | 'delivered' | 'read' | 'failed' | 'unsure';
export type MessageFile = {
  id: string;
  message_id: string;
  name: string;
  media_type: string | null;
  byte_count: number | null;
  voice: boolean;
  ready: boolean;
  failure: string | null;
  transcript: Transcript | null;
};
type Message = {
  id: string;
  text: string;
  direction: 'incoming' | 'outgoing' | 'note';
  created_at: string;
  /** Null on what the customer wrote. */
  sender: SenderKind | null;
  /** Who wrote it, when anybody knows. A reply from the business phone names nobody. */
  author: string | null;
  /** Its author planned it for later, and it left by itself. */
  scheduled: boolean;
  /** It began as a suggestion from AI, which its author sent as it was or changed first. */
  drafted: 'unchanged' | 'edited' | null;
  automated: boolean;
  /** The agent wrote it by itself to answer the customer, so nobody sends it again. */
  answers: boolean;
  imported: boolean;
  sent_from: 'phone' | 'chatwoot' | null;
  /** Null on a demo message, which never leaves this app. */
  state: Delivery | null;
  failure: string | null;
  mentions: string[];
  files: MessageFile[];
  /** Set on the reader's own messages, so a reply whose answer got lost can be recognised. */
  request: string | null;
  /** The score this message gave when we asked how it went. */
  score: number | null;
  /** Corrections a supervisor confirmed, shown to whoever wrote the reply and to supervisors. */
  corrections: { excerpt: string; correction: string | null; category: Category }[];
  /** What happened to the chat between the message before this one and this one. */
  events: ThreadEvent[];
  /** On the reply that ended a wait: how long the customer had waited, in seconds. */
  waited: Pick<Wait, 'first' | 'asked' | 'elapsed' | 'working' | 'late'> | null;
  /** The story, advert or link that this message answers. */
  context: MessageContext | null;
  /** What a letter says besides its words. Null on any other message. */
  mail: ShownMail | null;
  /** Set on the line of a phone call. */
  call: {
    direction: 'incoming' | 'outgoing';
    state: 'ended' | 'missed' | 'declined';
    seconds: number | null;
    by: string | null;
  } | null;
};
type Opportunity = {
  id: string;
  conversation_id: string;
  name: string;
  stage: string;
  stage_id: string;
  sales_owner: string | null;
  lost_reason: string | null;
  intent: Intent | null;
  qualified_at: string | null;
  excluded_as: Exclusion | null;
  excluded_reason: string | null;
  excluded_by: string | null;
  /** Whoever was given the deal, or else whoever holds the chat. */
  owner: { id: string; name: string } | null;
  source: DealSource | null;
  next: NextStep | null;
  /** Something was offered, so a lost deal says what it was about. */
  offered: boolean;
  /** The older open deal this one looks like a copy of. */
  twin: Twin | null;
};
export type Task = {
  id: string;
  /** A task is about one of these three. */
  opportunity_id: string | null;
  conversation_id: string | null;
  contact_id: string | null;
  owner_id: string | null;
  /** Null when nobody has it. */
  owner: string | null;
  due_at: string;
  notified_at: string | null;
  note: string;
  status: 'scheduled' | 'done' | 'cancelled';
  outcome: Outcome | null;
  outcome_note: string | null;
  /** Why staff cancelled it. Null when a payment or a lost deal ended it. */
  reason: string | null;
  closed_at: string | null;
  closed_by: string | null;
  /** Who can open the chat it is about, and so can be given it. Empty for an agent, who plans only their own. */
  helpers: string[];
  /** Earlier dates and owners, newest first. */
  changes: {
    id: string;
    at: string;
    /** Null when the app decided it by itself. */
    by: string | null;
    due: [before: string, after: string];
    owner: [before: string | null, after: string | null];
    reason: string | null;
  }[];
};
export type Order = {
  ref: string;
  opportunity_id: string;
  status: string;
  name: string;
  amount: number;
  currency: string;
  refunded: number;
  expires_at: string;
  sent_at: string | null;
  settled_at: string | null;
  kind: SaleKind;
  parent_ref: string | null;
  lines: { name: string; quantity: number; unit_amount: number | null }[];
  delivery_amount: number;
  deliver_to: string | null;
  needs_dispatch: boolean;
  /** The business's own website gives access or ships this order, so nobody marks it done here. */
  managed: boolean;
  manual: boolean;
  opened_at: string | null;
  access_due_at: string | null;
  access_until: string | null;
  access_ended_at: string | null;
  fulfilled_at: string | null;
  dispatched_at: string | null;
  carrier: string | null;
  tracking: string | null;
  /** A payment someone recorded by hand that a reviewer has not settled, or has turned down. */
  recorded: { state: 'waiting' | 'rejected'; reference: string; reason: string | null } | null;
  /** Nothing was given in time, and the case about it is still open. */
  late: boolean;
  /** What it was paid under, and whose sale it is. Both stand from the payment on. */
  reference: string | null;
  owner: string | null;
  owner_id: string | null;
  /** Every time somebody asked for another owner, newest first. */
  owners: OwnerTrace[];
  /** The last time the customer said they paid, and what came of it. */
  claim: {
    state: 'open' | 'verified' | 'not_found';
    at: string;
    /** Null when the customer told the agent. */
    by: string | null;
    file: ProofFile | null;
    reference: string | null;
    reason: string | null;
    closed_by: string | null;
  } | null;
};
export type Contact = {
  id: string;
  name: string;
  country: string | null;
  language: string | null;
  /** Where the customer lives, once somebody has said so. Quiet hours follow it. */
  time_zone: string | null;
  /** What the country or the phone number suggests while nobody has said. Nothing is timed by it. */
  likely_zone: string | null;
  /** What this business keeps about its customers, in its own order. */
  fields: ContactField[];
  interests: string[];
  labels: Label[];
  updated_at: string;
  /** Removed at the owner's request. Only sales figures are left. */
  erased: boolean;
  identities: { id: string; kind: 'phone' | 'email'; value: string; verified: boolean }[];
  conversations: {
    id: string;
    /** The customer's number in this chat. One person may write from several. */
    number: string | null;
    /** The latest confirmed choice for each kind of message. Each belongs to this chat and says nothing about another. */
    consent: Record<'marketing' | 'sales-followup' | 'ads', 'opt-in' | 'opt-out' | null>;
    channel: string;
    assignee: string | null;
    at: string;
    preview: string | null;
    /** What the first email in it was about. */
    subject: string | null;
  }[];
};

const messagePage = 100;

const reach = `exists (select 1 from conversations c where (c.workspace_id,c.contact_id)=(p.workspace_id,p.id) and ${inScope('c')})`;

async function readable(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  if (!readsInbox(member.role)) throw new ClientError(403, 'denied');
  return member;
}

/** Refuses anyone who may not see customer messages in this business. */
export const requireInbox = (actor: string, workspace: string) =>
  scoped(actor, workspace, (tx) => readable(tx, workspace, actor), 'inbox.follow');

/** A profile that was merged answers with the one it became, so old links still lead there. */
export async function contactIn(tx: Transaction, id: string): Promise<Contact> {
  const { rows } = await tx.query<Omit<Contact, 'likely_zone'>>(
    `select p.id,p.name,p.country,p.language,p.time_zone,p.interests,${labelsOf('p')} labels,p.erased_at is not null erased,${fieldsOf('p')} fields,
      to_char(p.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') updated_at,
      coalesce((select json_agg(json_build_object('id',i.id,'kind',i.kind,'value',i.value,'verified',i.verified_at is not null)
        order by i.created_at,i.id) from contact_identities i where i.contact_id=p.id),'[]'::json) identities,
      coalesce((select json_agg(json_build_object('id',c.id,'channel',c.channel,'assignee',c.assignee,'subject',c.subject,'number','+'||substring(c.person_key from '^phone:(.+)$'),'consent',${consentOf('c')},
        'at',coalesce(c.last_message_at,c.created_at),
        'preview',(select left(m.text,160) from messages m where m.conversation_id=c.id and m.direction<>'note'
          order by m.created_at desc,m.arrival desc limit 1))
        order by coalesce(c.last_message_at,c.created_at) desc,c.id)
        from conversations c where c.contact_id=p.id and ${inScope('c')}),'[]'::json) conversations
     from contacts p where p.id=(select coalesce(merged_into,id) from contacts where id=$1) and ${reach}`,
    [id],
  );
  const contact = rows[0];
  if (!contact) throw new ClientError(404, 'missing', { subject: id });
  const phones = contact.identities.flatMap(({ kind, value }) => (kind === 'phone' ? [value] : []));
  return {
    ...contact,
    likely_zone: contact.time_zone || contact.erased ? null : likelyZone(contact.country, phones),
  };
}

const named = (person: string) =>
  `(select m.name from memberships m where (m.workspace_id,m.user_id)=(t.workspace_id,${person}))`;
const ownerOfDeal = ownerOf('p', 'c');

/** The deals of these chats, and the tasks about them, about the chats and about their customer. */
async function dealsIn(
  tx: Transaction,
  conversations: string[],
  contact: string,
  actor: string,
  assignment: string | null,
) {
  const opportunities = (
    await tx.query<Opportunity>(
      `select p.id,p.conversation_id,p.name,p.stage,p.stage_id,p.sales_owner,p.lost_reason,p.intent,p.qualified_at,p.excluded_as,
         p.excluded_reason,(select m.name from memberships m where (m.workspace_id,m.user_id)=(p.workspace_id,p.excluded_by)) excluded_by,
         (select json_build_object('id',m.user_id,'name',m.name) from memberships m
           where (m.workspace_id,m.user_id)=(p.workspace_id,${ownerOfDeal})) "owner",
         ${sourceOf('p')} source,${nextStep('p')} next,
         exists (select 1 from quotes q where (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id)) offered,${twin} twin
       from opportunities p join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
       where p.conversation_id=any($1::uuid[]) order by p.created_at,p.id`,
      [conversations],
    )
  ).rows;
  const ids = opportunities.map(({ id }) => id);
  const tasks = (
    await tx.query<Omit<Task, 'helpers'>>(
      `select t.id,t.opportunity_id,t.conversation_id,t.contact_id,t.owner_id,${named('t.owner_id')} "owner",t.due_at,
         t.notified_at,t.note,t.status,t.outcome,t.outcome_note,case when t.closed_by is not null then t.reason end reason,
         t.closed_at,${named('t.closed_by')} closed_by,
         coalesce((select json_agg(json_build_object('id',h.id,'at',h.changed_at,'by',${named('h.actor')},
             'due',json_build_array(h.old_due_at,h.new_due_at),
             'owner',json_build_array(${named('h.old_owner')},${named('h.new_owner')}),'reason',h.reason)
             order by h.changed_at desc,h.id) from task_changes h where (h.workspace_id,h.task_id)=(t.workspace_id,t.id)),'[]'::json) changes
       from tasks t where (t.opportunity_id=any($1::uuid[]) or t.conversation_id=any($3::uuid[]) or t.contact_id=$4)
         and ${forAgent('$2')} order by t.due_at,t.id`,
      [ids, assignment, conversations, contact],
    )
  ).rows;
  const orders = (
    await tx.query<Order>(
      `select o.ref,q.opportunity_id,o.status,q.name,q.amount,q.currency,o.refunded,q.expires_at,o.sent_at,o.settled_at,
         q.kind,o.parent_ref,q.delivery_amount,q.deliver_to,o.opened_at,o.access_due_at,o.access_until,o.access_ended_at,
         o.fulfilled_at,o.dispatched_at,o.carrier,o.tracking,coalesce(o.provider_ref like 'manual:%',false) manual,
         (select coalesce(bool_or(l.needs_dispatch),false) from quote_lines l where l.quote_id=q.id) needs_dispatch,
         (select coalesce(json_agg(json_build_object('name',l.name,'quantity',l.quantity,'unit_amount',l.unit_amount)
           order by l.position),'[]'::json) from quote_lines l where l.quote_id=q.id) lines,
         q.source_id is not null and exists (select 1 from integrations i where i.kind='commerce' and i.status='active'
           and i.endpoint is not null) managed,
         (select json_build_object('state',m.state,'reference',m.reference,'reason',m.reason) from manual_payments m
           where m.ref=o.ref and m.state<>'approved' order by m.recorded_at desc,m.id limit 1) recorded,
         o.status='paid' and exists (select 1 from customer_cases k where k.cause='late' and k.ref=o.ref and k.status<>'closed') late,
         case when o.settled_at is not null then ${paidUnder('o')} end reference,
         (select m.name from memberships m where (m.workspace_id,m.user_id)=(o.workspace_id,o.owner_id)) "owner",o.owner_id,${ownerTrace('o')} owners,
         (select json_build_object('state',k.state,'at',k.claimed_at,'by',(select m.name from memberships m
             where (m.workspace_id,m.user_id)=(k.workspace_id,k.claimed_by)),'file',${fileOf('(k.workspace_id,k.attachment_id)')},
             'reference',k.reference,'reason',k.reason,'closed_by',(select m.name from memberships m
             where (m.workspace_id,m.user_id)=(k.workspace_id,k.closed_by)))
           from payment_claims k where k.ref=o.ref order by k.claimed_at desc,k.id limit 1) claim
       from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
       where q.opportunity_id=any($1::uuid[]) order by q.created_at desc,o.ref`,
      [ids],
    )
  ).rows;
  // An agent plans only their own follow-ups, so nobody else is offered to them.
  const { rows: people } = assignment
    ? { rows: [] }
    : await tx.query<{ user_id: string; opens: string[] }>(
        `select m.user_id,array_agg(a.id) opens from memberships m
           join conversations a on a.workspace_id=m.workspace_id and a.id=any($1::uuid[]) and ${opensFor('m', 'a')}
         where m.revoked_at is null and ${isColleague('m')} group by m.user_id`,
        [conversations],
      );
  const chatOf = new Map(opportunities.map((deal) => [deal.id, deal.conversation_id]));
  const helpersIn = (chat: string | null | undefined) =>
    people.filter(({ opens }) => !chat || opens.includes(chat)).map(({ user_id }) => user_id);
  return {
    opportunities,
    tasks: tasks.map((task): Task => {
      const chat = task.opportunity_id ? chatOf.get(task.opportunity_id) : task.conversation_id;
      return { ...task, helpers: helpersIn(chat) };
    }),
    orders,
    cases: await casesOf(tx, contact, actor),
    /** Sales messages wait while a case is open, also one that this person may not see. */
    inCase: (await tx.query<{ held: boolean }>(`select ${inCase('$1::uuid')} held`, [contact])).rows[0].held,
    /** Who can open one of these chats, and so can be given a follow-up about them. */
    helpers: helpersIn(null),
  };
}

/** The account number stays on the server. Staff see the masked hint the website gave. */
const linkedTo = async (tx: Transaction, contact: string): Promise<Account[]> =>
  (await accountsOf(tx, contact)).map(({ id, hint, method, linked_at }) => ({ id, hint, method, linked_at }));

const sellsOnline = async (tx: Transaction) =>
  !!(
    await tx.query(
      "select 1 from integrations where kind='commerce' and status='active' and endpoint is not null",
    )
  ).rows.length;

export type Heard = {
  id: string;
  source: string;
  medium: string | null;
  campaign: string | null;
  evidence: 'platform' | 'link' | 'told';
  at: string;
};
/** How this customer arrived, first visit first. */
const touchesIn = async (tx: Transaction, conversations: string[]) =>
  (
    await tx.query<Heard>(
      `select id,source,medium,coalesce(campaign,campaign_ref) campaign,evidence,occurred_at at from touches
       where conversation_id=any($1::uuid[]) order by occurred_at,id limit 20`,
      [conversations],
    )
  ).rows;

const helpIn = async (tx: Transaction) => {
  const drafts = await featureUsability(tx, await featureRow(tx, 'draft_reply'));
  const voice = await featureUsability(tx, await featureRow(tx, 'transcribe_voice'));
  return { drafts: drafts.usable, voice: voice.usable };
};

/** The agent's part in one chat, or null where it never had one. */
async function agentIn(tx: Transaction, conversation: string, actor: string, role: Membership['role']) {
  const ready = await readyIn(tx, conversation);
  const { rows } = await tx.query<{
    assignee: string | null;
    stopped: boolean;
    handover: { reason: string; at: string; summary: HandoverSummary; fresh: boolean } | null;
  }>(
    `select c.assignee,exists (select 1 from agent_chats a where a.conversation_id=c.id and a.stopped_at is not null) stopped,
       (select json_build_object('reason',h.reason,'at',h.at,'summary',h.summary,'fresh',not exists (select 1 from messages m
           where m.conversation_id=c.id and m.direction='outgoing' and not m.automated and m.state is distinct from 'failed' and m.created_at>h.at)
           and exists (select 1 from agent_chats a where a.conversation_id=c.id and a.stopped_at is not null))
         from agent_handovers h where h.conversation_id=c.id order by h.at desc limit 1) handover
     from conversations c where c.id=$1`,
    [conversation],
  );
  const { assignee, stopped, handover } = rows[0];
  const draft = await readyDraft(tx, conversation);
  if (ready !== 'automatic' && !handover && !draft) return null;
  const automatic = ready === 'automatic';
  return {
    /** Nobody but the agent answers here now. */
    answers: automatic && !stopped && !assignee,
    stopped: automatic && (stopped || !!assignee),
    mayRestart:
      automatic && (stopped || !!assignee) && (assignee === actor || role === 'owner' || role === 'manager'),
    handover,
    draft,
  };
}

export type PlannedMessage = {
  id: string;
  workflow: OutreachKind;
  text: string | null;
  due_at: string;
  state: 'scheduled' | 'sent' | 'stopped' | 'task';
  reason: string | null;
  settled_at: string | null;
  opportunity_id: string | null;
  /** Null on what follows a rule of the business. */
  planned_by: string | null;
  /** The name of the reminder rule, for one that goes by a date. */
  rule: string | null;
  /** What the customer agreed to, the words in which they did, and the clock the time was chosen on. */
  purpose: string | null;
  agreed_in: { text: string; at: string } | null;
  time_zone: string | null;
};
/** What is planned for this chat, then what recently went or did not go, so staff can see why. */
const outreachIn = async (tx: Transaction, conversation: string) =>
  (
    await tx.query<PlannedMessage>(
      `select id,workflow,text,due_at,state,reason,settled_at,opportunity_id,purpose,time_zone,
         (select r.name from reminder_steps t join reminder_rules r on r.id=t.rule_id where t.id=o.step_id) rule,
         (select json_build_object('text',left(m.text,300),'at',m.created_at) from messages m where m.id=o.agreed_message_id) agreed_in,
         case when workflow in ('manual','agreed') then (select s.name from memberships s
           where (s.workspace_id,s.user_id)=(o.workspace_id,o.created_by)) end planned_by
       from outreach o where conversation_id=$1
       order by state='scheduled' desc,case when state='scheduled' then due_at end,settled_at desc,id limit 12`,
      [conversation],
    )
  ).rows;

export function readConversation(actor: string, workspace: string, id: string, before?: string) {
  uuid.parse(workspace);
  uuid.parse(id);
  if (before) uuid.parse(before);
  return reading(
    actor,
    workspace,
    async (tx) => {
      const member = await readable(tx, workspace, actor);
      const conversation = (
        await tx.query<{
          id: string;
          contact_id: string;
          channel: string;
          channel_id: string | null;
          assignee: string | null;
          assignee_name: string | null;
          team_id: string | null;
          team_name: string | null;
          kind: ChannelKind | null;
          live: boolean;
          window_until: string | null;
          resolved_at: string | null;
          resolved_by: string | null;
          held_at: string | null;
          held_by: string | null;
          lead: Lead | null;
          subject: string | null;
          /** Staff can call this customer from here. */
          callable: boolean;
          /** The number, Page or account the customer writes to, as they see it. */
          account: string | null;
          surface: 'instagram' | null;
        }>(
          `select c.id,c.contact_id,c.channel,c.channel_id,c.assignee,m.name assignee_name,t.id team_id,t.name team_name,h.kind,
             ${canSend} live,c.subject,c.resolved_at,c.outreach_held_at held_at,case when ${isLead} then ${leadJson} end lead,
             (select s.name from memberships s where (s.workspace_id,s.user_id)=(c.workspace_id,c.resolved_by)) resolved_by,
             (select s.name from memberships s where (s.workspace_id,s.user_id)=(c.workspace_id,c.outreach_held_by)) held_by,
             case when h.kind=any($2::text[]) then coalesce((select max(i.created_at) from messages i
               where i.conversation_id=c.id and i.direction='incoming'),to_timestamp(0))+${staffWindow()} end window_until,
             case when c.surface='instagram' then '@'||h.linked_name else h.address end account,c.surface,
             coalesce(h.kind='whatsapp' and c.person_key like 'phone:%' and h.address !~ '^[+]?(1|20|84|234)'
               and exists (select 1 from call_lines l where l.channel_id=c.channel_id and l.state='on'),false) callable
           from conversations c ${leadOf}
           left join memberships m on (m.workspace_id,m.user_id)=(c.workspace_id,c.assignee)
           left join teams t on (t.workspace_id,t.id)=(c.workspace_id,c.team_id) and t.archived_at is null
           left join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
           where c.id=$1 and ${inScope('c')}`,
          [id, windowed],
        )
      ).rows[0];
      if (!conversation) throw new ClientError(404, 'missing', await outOfReach(tx, id));
      const found = (
        await tx.query<Omit<Message, 'mail'> & { email: MailFields | null }>(
          `select id,text,email,context,direction,created_at,automated,answers_id is not null answers,imported,sent_from,state,failure,${senderKind('m')} sender,
             case when m.actor=$3 then m.request_id end request,
             coalesce((select s.name from memberships s where (s.workspace_id,s.user_id)=(m.workspace_id,m.actor)),m.sender_name) author,
             m.actor is not null and m.outreach_id is not null scheduled,
             (select case when a.edited then 'edited' else 'unchanged' end from ai_drafts a
               where (a.workspace_id,a.conversation_id,a.message_id)=(m.workspace_id,m.conversation_id,m.id) and m.actor is not null limit 1) drafted,
             coalesce((select array_agg(s.name order by s.name) from message_mentions n join memberships s
               on (s.workspace_id,s.user_id)=(n.workspace_id,n.user_id) where n.message_id=m.id),'{}') mentions,
             coalesce((select json_agg(json_build_object('id',f.id,'message_id',f.message_id,'name',f.name,
               'media_type',f.media_type,'byte_count',f.byte_count,'voice',f.voice,'ready',f.ready_at is not null,
               'failure',f.failure,'transcript',(select json_build_object('text',t.text,'language',t.language,'machine',t.confirmed_at is null,
                 'unclear',t.unclear,'failure',t.failure,'confirmed_by',(select s.name from memberships s
                   where (s.workspace_id,s.user_id)=(t.workspace_id,t.confirmed_by))) from transcripts t where t.attachment_id=f.id)) order by f.created_at,f.id) from attachments f where f.message_id=m.id),'[]'::json) files,
             (select a.score from survey_answers a where a.message_id=m.id) score,
             (select json_build_object('direction',k.direction,'state',k.state,
                 'seconds',case when k.answered_at is not null then round(extract(epoch from k.ended_at-k.answered_at))::int end,
                 'by',(select s.name from memberships s where (s.workspace_id,s.user_id)=(k.workspace_id,k.person)))
               from calls k where k.message_id=m.id) "call",
             case when m.direction='outgoing' and (m.actor=$3 or $4::boolean) then coalesce((select json_agg(json_build_object(
                 'excerpt',r.excerpt,'correction',r.correction,'category',r.category) order by r.decided_at,r.id) from reviews r
               where r.message_id=m.id and r.state in ('accepted','amended') and not r.silent),'[]'::json) else '[]'::json end corrections
           from messages m where conversation_id=$1
           and ($2::uuid is null or (created_at,arrival)<(select created_at,arrival from messages where id=$2 and conversation_id=$1))
           order by created_at desc,arrival desc limit ${messagePage + 1}`,
          [id, before ?? null, actor, member.role === 'owner' || member.role === 'manager'],
        )
      ).rows;
      const messages = found.slice(0, messagePage).reverse();
      const events = await eventsIn(
        tx,
        workspace,
        id,
        found[messagePage]?.id ?? null,
        before ? (messages.at(-1)?.id ?? before) : null,
      );
      const waited = await waitsOf(tx, workspace, { chats: [id] });
      const waits = new Map(waited.map((wait) => [wait.reply, wait]));
      for (const message of messages) {
        message.events = events.get(message.id) ?? [];
        const wait = waits.get(message.id);
        message.waited = wait
          ? {
              first: wait.first,
              asked: wait.asked,
              elapsed: wait.elapsed,
              working: wait.working,
              late: wait.late,
            }
          : null;
      }
      const handling = await handlingIn(tx, workspace, id, waited);
      const latest = (
        await tx.query<{ id: string }>(
          'select id from messages where conversation_id=$1 order by arrival desc limit 1',
          [id],
        )
      ).rows[0];
      const { rows: notes } = await tx.query<{ text: string; at: string; author: string | null }>(
        `select m.text,m.created_at at,(select s.name from memberships s where (s.workspace_id,s.user_id)=(m.workspace_id,m.actor)) author
         from messages m where m.conversation_id=$1 and m.direction='note'
           and not exists (select 1 from calls k where k.message_id=m.id) order by m.created_at desc,m.arrival desc limit 1`,
        [id],
      );
      const contact = await contactIn(tx, conversation.contact_id);
      const known = contact.identities.flatMap(({ kind, value }) =>
        kind === 'email' ? value.toLowerCase() : [],
      );
      const home = conversation.kind === 'email' ? await ownAddresses(tx) : [];
      const accounts = await linkedTo(tx, contact.id);
      const site = await sellsOnline(tx);
      await auditOnce(tx, workspace, actor, 'contact.viewed', contact.id);
      await seen(tx, workspace, actor, 'conversation', id);
      return {
        conversation,
        contact,
        accounts,
        /** Whether accounts can be looked up and linked, which needs the business's own website. */
        site,
        heard: await touchesIn(tx, [id]),
        outreach: await outreachIn(tx, id),
        handling,
        /** Since when the customer waits for a person, and by when the business wants to have answered. */
        waiting: handling.now && {
          since: handling.now.since,
          due: await dueFor(tx, workspace, handling.now.since),
        },
        /** Which kinds of help are switched on here, so a screen offers only what works. */
        ai: await helpIn(tx),
        agent: await agentIn(tx, id, actor, member.role),
        notes: await notesIn(tx, id),
        /** Approved wording for writing to this customer after the reply window has closed. */
        templates: conversation.channel_id
          ? (await readyTemplates(tx, conversation.channel_id)).filter((one) => suits('manual', one))
          : [],
        /** The newest message to reach this app, which a reply must have seen. */
        latest: latest?.id ?? null,
        /** Where a payment link of this business starts. */
        home: await homeOf(tx),
        /** Who else can open the chat, and so can be called in a private note. */
        readers: (
          await tx.query<{ user_id: string }>(
            `select m.user_id from memberships m join conversations c on c.workspace_id=m.workspace_id and c.id=$1
             where m.revoked_at is null and m.user_id<>$2 and ${opensFor('m', 'c')}`,
            [id, actor],
          )
        ).rows.map(({ user_id }) => user_id),
        /** The newest private note, which may be older than the messages here. */
        lastNote: notes[0] ?? null,
        /** What a reply by email starts from. Null on every other channel. */
        mail: conversation.kind === 'email' ? await mailIn(tx, id, known, home) : null,
        messages: messages.map(({ email, ...message }): Message => ({
          ...message,
          mail: email && shownMail(email, { subject: conversation.subject, known, home }),
        })),
        /** What happened to the chat since its newest message. */
        events: events.get(null) ?? [],
        earlier: found.length > messagePage,
        ...(await dealsIn(tx, [id], conversation.contact_id, actor, member.role === 'agent' ? actor : null)),
      };
    },
    'conversation.read',
  );
}
export type ConversationRecord = Awaited<ReturnType<typeof readConversation>>;

export type HistoryEvent = {
  id: string;
  kind:
    | 'enquiry'
    | 'opportunity'
    | 'quote'
    | 'checkout'
    | 'paid'
    | 'renewal'
    | 'top_up'
    | 'refund'
    | 'dispatched'
    | 'active'
    | 'ended'
    | 'lost'
    | 'reopened';
  at: string;
  conversation: string;
  opportunity: string | null;
  name: string;
  amount: number | null;
  currency: string | null;
};

export function readContact(actor: string, workspace: string, id: string) {
  uuid.parse(workspace);
  uuid.parse(id);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const member = await readable(tx, workspace, actor);
      const contact = await contactIn(tx, id);
      const conversations = contact.conversations.map((row) => row.id);
      const history = (
        await tx.query<HistoryEvent>(
          `with deal as (select * from opportunities where conversation_id=any($1::uuid[])),
            sale as (select d.id deal,d.conversation_id,q.*,o.ref,o.sent_at,o.settled_at,o.fulfilled_at,o.dispatched_at,
                o.access_ended_at from deal d
              join quotes q on (q.workspace_id,q.opportunity_id)=(d.workspace_id,d.id)
              join orders o on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id))
           select * from (
            select 'enquiry:'||id id,'enquiry' kind,created_at at,id conversation,null::uuid opportunity,channel name,
              null::int amount,null::text currency from conversations where id=any($1::uuid[])
            union all select 'opportunity:'||id,'opportunity',created_at,conversation_id,id,name,null,null from deal
            union all select 'quote:'||id,'quote',created_at,conversation_id,deal,name,amount,currency from sale
              where kind='initial'
            union all select 'checkout:'||id,'checkout',sent_at,conversation_id,deal,name,amount,currency from sale
              where sent_at is not null and kind='initial'
            union all select 'paid:'||id,case when kind='initial' then 'paid' else kind end,settled_at,conversation_id,deal,
              name,amount,currency from sale where settled_at is not null
            union all select 'refund:'||s.ref||r.refund_id,'refund',r.refunded_at,s.conversation_id,s.deal,s.name,r.amount,
              s.currency from sale s join refunds r on (r.workspace_id,r.ref)=(s.workspace_id,s.ref)
            union all select 'dispatched:'||id,'dispatched',dispatched_at,conversation_id,deal,name,null,null from sale
              where dispatched_at is not null
            union all select 'ended:'||id,'ended',access_ended_at,conversation_id,deal,name,null,null from sale
              where access_ended_at is not null
            union all select 'active:'||id,'active',fulfilled_at,conversation_id,deal,name,null,null from sale where fulfilled_at is not null
            union all select 'lost:'||l.id,'lost',l.lost_at,d.conversation_id,d.id,d.name,null,null
              from opportunity_losses l join deal d on (d.workspace_id,d.id)=(l.workspace_id,l.opportunity_id)
            union all select 'reopened:'||l.id,'reopened',l.reopened_at,d.conversation_id,d.id,d.name,null,null
              from opportunity_losses l join deal d on (d.workspace_id,d.id)=(l.workspace_id,l.opportunity_id)
              where l.reopened_at is not null
           ) events order by at desc,id limit 200`,
          [conversations],
        )
      ).rows;
      await auditOnce(tx, workspace, actor, 'contact.viewed', contact.id);
      await seen(tx, workspace, actor, 'customer', contact.id);
      return {
        contact,
        history,
        accounts: await linkedTo(tx, contact.id),
        site: await sellsOnline(tx),
        heard: await touchesIn(tx, conversations),
        ...(await dealsIn(tx, conversations, contact.id, actor, member.role === 'agent' ? actor : null)),
      };
    },
    'contact.read',
  );
}
export type ContactRecord = Awaited<ReturnType<typeof readContact>>;

const term = z.string().trim().min(1).max(60);
export const terms = term
  .array()
  .max(20)
  .transform((values) => [...new Set(values)]);
const optional = (schema: z.ZodString) =>
  z.preprocess((value) => (value === '' ? null : value), schema.nullable());

export const contactChange = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('profile'),
    revision: z.iso.datetime({ precision: 6 }),
    name: z.string().trim().min(1).max(200),
    country: optional(z.string().regex(/^[A-Z]{2}$/)),
    language: optional(z.string().regex(/^[a-z]{2,3}$/)),
    /** Left as it is when a caller does not name it. */
    timeZone: optional(z.string().refine(isZone)).optional(),
    /** Values by the id of their field. A field that is not named keeps what it has. */
    fields: z.record(uuid, z.union([z.string().max(1000), z.number()]).nullable()).default({}),
    interests: terms,
  }),
  z.object({
    action: z.literal('add-phone'),
    value: z
      .string()
      .trim()
      .regex(/^\+?[\d\s().-]{5,30}$/)
      .transform((value) => (value.startsWith('+') ? '+' : '') + value.replace(/\D/g, ''))
      .refine((value) => /^\+?\d{5,15}$/.test(value)),
  }),
  z.object({
    action: z.literal('add-email'),
    value: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  }),
  z.object({ action: z.literal('remove-identity'), id: uuid }),
  /** Agrees to the suggested zone in one step. It never replaces one that somebody chose. */
  z.object({ action: z.literal('time-zone'), value: z.string().refine(isZone) }),
  z.object({ action: z.literal('add-label'), label: uuid }),
  z.object({ action: z.literal('remove-label'), label: uuid }),
]);

export function changeContact(
  actor: string,
  workspace: string,
  id: string,
  change: z.infer<typeof contactChange>,
) {
  uuid.parse(workspace);
  uuid.parse(id);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      if (!worksInbox((await membership(tx, workspace, actor)).role)) throw new ClientError(403, 'denied');
      const held = await tx.query(
        `select id from contacts p where id=$1 and p.erased_at is null and ${reach} for update`,
        [id],
      );
      if (!held.rows.length && (await contactIn(tx, id)).id !== id)
        throw new ClientError(409, 'contactChanged');
      if (!held.rows.length) throw new ClientError(404, 'missing', { subject: id });
      if (change.action === 'profile') {
        const saved = await tx.query(
          `update contacts set name=$2,country=$3,language=$4,interests=$5,updated_at=clock_timestamp(),
             time_zone=case when $7 then $8 else time_zone end
           where id=$1 and updated_at=$6::timestamptz returning id`,
          [
            id,
            change.name,
            change.country,
            change.language,
            change.interests,
            change.revision,
            change.timeZone !== undefined,
            change.timeZone ?? null,
          ],
        );
        if (!saved.rows.length) throw new ClientError(409, 'contactChanged');
        await leaveMissed(tx, workspace, await saveFields(tx, workspace, id, change.fields));
        await followDates(tx, workspace, [id]);
      } else if (change.action === 'time-zone') {
        const { rows } = await tx.query(
          'update contacts set time_zone=$2,updated_at=clock_timestamp() where id=$1 and time_zone is null returning id',
          [id, change.value],
        );
        if (!rows.length) return contactIn(tx, id);
        await followDates(tx, workspace, [id]);
      } else if (change.action === 'add-label' || change.action === 'remove-label') {
        // The form of this customer goes by `updated_at`, which stays, so a tap never spoils an edit.
        const changed = await labelContact(tx, workspace, id, {
          label: change.label,
          on: change.action === 'add-label',
        });
        if (!changed) return contactIn(tx, id);
        await audit(tx, workspace, actor, `contact.${change.action}`, id, { after: { label: change.label } });
        return contactIn(tx, id);
      } else if (change.action === 'remove-identity') {
        const removed = await tx.query(
          'delete from contact_identities where id=$1 and contact_id=$2 and verified_at is null returning id',
          [change.id, id],
        );
        if (!removed.rows.length) throw new ClientError(409, 'verifiedIdentity');
      } else {
        const { rows } = await tx.query<{ total: number }>(
          'select count(*)::int total from contact_identities where contact_id=$1',
          [id],
        );
        if (rows[0].total >= 20) throw new ClientError(409, 'identityLimit');
        await tx.query(
          `insert into contact_identities (workspace_id,id,contact_id,kind,value) values ($1,$2,$3,$4,$5)
           on conflict (workspace_id,contact_id,kind,value) do nothing`,
          [
            workspace,
            crypto.randomUUID(),
            id,
            change.action === 'add-phone' ? 'phone' : 'email',
            change.value,
          ],
        );
      }
      await audit(tx, workspace, actor, `contact.${change.action}`, id);
      return contactIn(tx, id);
    },
    'contact.change',
  );
}

export const contactFilters = z
  .object({
    q: z.string().trim().max(140).optional(),
    /** The business's own fields, as the same list that a broadcast keeps. */
    fields: z
      .string()
      .max(8000)
      .transform((text) => JSON.parse(text) as unknown)
      .pipe(fieldFilters)
      .optional(),
    label: uuid.optional(),
    cursor: cursor.optional(),
  })
  .strict();
export type ContactRow = {
  id: string;
  name: string;
  phone: string | null;
  labels: Label[];
  channels: string[];
  at: string;
};
const contactPage = 50;

export function listContacts(actor: string, workspace: string, filters: z.infer<typeof contactFilters>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      await readable(tx, workspace, actor);
      await seen(tx, workspace, actor, 'list', 'customers');
      const { pattern, digits } = searchPatterns(filters.q);
      const asked = await checkFilters(tx, filters.fields ?? []);
      const { rows } = await tx.query<ContactRow>(
        `with mine as (select c.contact_id id,max(coalesce(c.last_message_at,c.created_at)) at,
            array_agg(distinct c.channel order by c.channel) channels
          from conversations c where ${inScope('c')} group by c.contact_id)
         select p.id,p.name,${labelsOf('p')} labels,mine.channels,
          (select value from contact_identities i where i.contact_id=p.id and i.kind='phone'
            order by i.created_at,i.id limit 1) phone,
          to_char(mine.at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') at
         from mine join contacts p on p.id=mine.id
         where p.erased_at is null and ($1::text is null or p.name ilike $1 or exists (select 1 from contact_identities i where i.contact_id=p.id
            and ((i.kind='email' and i.verified_at is not null and i.value ilike $1)
              or (i.kind='phone' and regexp_replace(i.value,'\\D','','g') like $2)))
            or ${fieldsMatch('p', '$1')}
            or exists (select 1 from conversations c where (c.workspace_id,c.contact_id)=(p.workspace_id,p.id) and ${inScope('c')}
              and ${soldAs('c', '$7::text')}))
          and ${meetsFilters('p', '$5::jsonb')}
          and ($6::uuid is null or ${hasLabel('p', 'array[$6::uuid]')})
          and ($3::timestamptz is null or (mine.at,p.id)<($3::timestamptz,$4::uuid))
         order by mine.at desc,p.id desc limit ${contactPage + 1}`,
        [
          pattern,
          digits,
          filters.cursor?.[0] ?? null,
          filters.cursor?.[1] ?? null,
          JSON.stringify(asked),
          filters.label ?? null,
          orderSought(filters.q),
        ],
      );
      const page = rows.slice(0, contactPage);
      const last = page.at(-1);
      return { rows: page, next: rows.length > contactPage && last ? encodeCursor(last.at, last.id) : null };
    },
    'contact.list',
  );
}
