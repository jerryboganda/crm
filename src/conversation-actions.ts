import { z } from 'zod';
import {
  audit,
  inScope,
  inTurn,
  type Membership,
  nameOf,
  requireConversation,
  requireOwnChat,
} from './access.ts';
import type { Transaction } from './db.ts';
import { copiesOf } from './email.ts';
import { mostCopies } from './email-text.ts';
import { ClientError, uuid } from './http.ts';
import { enqueue } from './jobs.ts';
import type { NoticeKind } from './notice-kinds.ts';
import { requireOpenChannel, resolveDelivery } from './outbox.ts';
import { actOutreach, outreachActions } from './outreach-manual.ts';
import { stopOutreach } from './outreach-stop.ts';
import { changeHands, freeUp, notify } from './routing.ts';
import { refetchFile } from './attachments.ts';
import { recordTouch, toldSources } from './touches.ts';
import { useDraft } from './ai/drafts.ts';
import { priorities } from './leads.ts';

const person = z.string().min(1).max(100);
const text = z.string().trim().max(4000);
export const conversationActions = [
  z
    .object({
      action: z.literal('reply'),
      conversation: uuid,
      text,
      lastMessage: uuid.nullable(),
      request: uuid,
      private: z.boolean().optional(),
      offers: uuid.array().max(10).optional(),
      files: uuid.array().max(10).optional(),
      mentions: person.array().max(10).optional(),
      /** Who gets a copy, in a chat by email. Left out, nobody does. */
      cc: z.string().trim().toLowerCase().pipe(z.email().max(254)).array().max(mostCopies).optional(),
      /** The suggestion this reply started from. */
      draft: uuid.optional(),
    })
    .refine((reply) => reply.text || (reply.files?.length && !reply.private)),
  z.object({
    action: z.literal('assign'),
    conversation: uuid,
    /** Null puts the chat back in the shared queue. */
    member: person.nullable(),
    team: uuid.nullable().optional(),
    note: text.min(1).optional(),
    /** Who had the chat on the screen where this was decided. An old screen is refused. */
    owner: person.nullable().optional(),
  }),
  z.object({
    action: z.literal('take'),
    conversation: uuid,
    /** The colleague it is taken over from. Without it only a chat in the shared queue can be taken. */
    from: person.optional(),
  }),
  z.object({
    action: z.literal('delivery'),
    message: uuid,
    step: z.enum(['check', 'arrived', 'resend']),
  }),
  z.object({ action: z.literal('fetch-file'), file: uuid }),
  z.object({
    action: z.literal('heard-from'),
    conversation: uuid,
    source: z.enum(toldSources),
    campaign: text.min(1).max(200).optional(),
  }),
  z.object({
    action: z.literal('priority'),
    conversation: uuid,
    /** Null hands the decision back to the app. */
    priority: z.enum(priorities).nullable(),
    reason: text.min(1).max(200).optional(),
  }),
  z.object({ action: z.literal('away'), away: z.boolean() }),
  z.object({
    action: z.literal('languages'),
    member: person,
    languages: z.enum(['en', 'ar']).array().max(2),
  }),
  z.object({
    action: z.literal('read-notices'),
    conversation: uuid.optional(),
  }),
  z.object({
    action: z.literal('routing'),
    autoAssign: z.boolean(),
    awayReply: z
      .object({ on: z.boolean(), en: text.max(1000), ar: text.max(1000) })
      .refine(({ on, en, ar }) => !on || (en && ar)),
  }),
  ...outreachActions,
] as const;
type ConversationAction = z.infer<(typeof conversationActions)[number]>;
type Reply = Extract<ConversationAction, { action: 'reply' }>;
type Assign = Extract<ConversationAction, { action: 'assign' }>;

const supervises = (role: Membership['role']) => role === 'owner' || role === 'manager';

/** Only people who can open the chat may be called to it, so a mention never points at a locked door. */
async function requireReaders(tx: Transaction, conversation: string, people: string[]) {
  const { rows: readers } = await tx.query(
    `select m.user_id from memberships m join conversations c on c.id=$1 and c.workspace_id=m.workspace_id
     where m.user_id=any($2::text[]) and m.revoked_at is null and m.role<>'finance' and (m.role='owner' or (m.role='manager' and m.scope='workspace') or c.assignee=m.user_id
       or exists (select 1 from team_members t where (t.workspace_id,t.user_id,t.team_id)=(m.workspace_id,m.user_id,c.team_id)
         and (m.role='manager' or c.assignee is null)))`,
    [conversation, people],
  );
  if (readers.length !== people.length) throw new ClientError(409, 'cannotOpen');
}

async function addNote(
  tx: Transaction,
  workspace: string,
  conversation: string,
  actor: string,
  body: string,
  mentions: string[] = [],
  id: string = crypto.randomUUID(),
  request: string | null = null,
) {
  await tx.query(
    `insert into messages (workspace_id,id,conversation_id,direction,actor,text,request_id)
     values ($1,$2,$3,'note',$4,$5,$6)`,
    [workspace, id, conversation, actor, body, request],
  );
  const people = [...new Set(mentions)];
  if (people.length) {
    await tx.query(
      'insert into message_mentions (workspace_id,message_id,user_id) select $1,$2,unnest($3::text[])',
      [workspace, id, people],
    );
    await notify(
      tx,
      workspace,
      people.filter((name) => name !== actor),
      'mention',
      conversation,
      id,
    );
  }
  return id;
}

/** A price or stock count that moved after the offer was prepared must not reach the customer as if it still held. */
async function requireCurrent(tx: Transaction, quote: string) {
  const { rows } = await tx.query<{ changed: boolean; short: boolean }>(
    `select bool_or(p.amount<>l.unit_amount or p.currency<>q.currency or not p.active) changed,
       coalesce(bool_or(p.stock<l.quantity),false) short
     from quotes q join orders o on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
       join quote_lines l on (l.workspace_id,l.quote_id)=(q.workspace_id,q.id)
       join products p on (p.workspace_id,p.id)=(l.workspace_id,l.product_id)
     where q.id=$1 and q.source_id is null and o.sent_at is null`,
    [quote],
  );
  if (rows[0]?.changed) throw new ClientError(409, 'priceChanged');
  if (rows[0]?.short) throw new ClientError(409, 'outOfStock');
}

/** Every offer and checkout link in a reply must still be valid at the moment it is sent. */
async function checkOffers(tx: Transaction, actor: string, reply: Reply) {
  for (const quote of new Set(reply.offers)) {
    const match = (
      await tx.query<{ opportunity_id: string; name: string }>(
        `select p.id opportunity_id,q.name from quotes q join opportunities p
           on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
         where q.id=$1 and p.conversation_id=$2 and q.expires_at>now()
           and p.stage not in ('Lost','Paid','Active','Fulfilled') for update of p`,
        [quote, reply.conversation],
      )
    ).rows[0];
    if (!match) throw new ClientError(409, 'invalidQuote');
    if (!reply.text.includes(match.name)) throw new ClientError(409, 'offerMissing');
    await requireCurrent(tx, quote);
    await tx.query(
      `update opportunities set sales_owner=coalesce(sales_owner,$1),
         stage=case when stage='Awaiting payment' then stage else 'Offer sent' end where id=$2`,
      [actor, match.opportunity_id],
    );
  }
  const refs = new Set([...reply.text.matchAll(/\/pay\/([0-9a-f]{32})\b/g)].map((match) => match[1]));
  for (const ref of refs) {
    const match = (
      await tx.query<{ opportunity_id: string; quote_id: string }>(
        `select p.id opportunity_id,q.id quote_id from orders o join quotes q on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
           join opportunities p on (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id)
         where o.ref=$1 and p.conversation_id=$2 and o.status='awaiting' and q.expires_at>now()
           and p.stage not in ('Lost','Paid','Active','Fulfilled') for update of p`,
        [ref, reply.conversation],
      )
    ).rows[0];
    if (!match) throw new ClientError(409, 'invalidQuote');
    await requireCurrent(tx, match.quote_id);
    await tx.query('update orders set sent_at=coalesce(sent_at,now()) where ref=$1', [ref]);
    await tx.query(
      "update opportunities set stage='Awaiting payment',sales_owner=coalesce(sales_owner,$1) where id=$2",
      [actor, match.opportunity_id],
    );
  }
}

async function reply(tx: Transaction, workspace: string, actor: string, action: Reply) {
  const { conversation, request } = action;
  const direction = action.private ? 'note' : 'outgoing';
  // A repeat of what already went out is confirmed first, whoever has the chat by now.
  await inTurn(tx, request);
  const existing = (
    await tx.query<{
      id: string;
      conversation_id: string;
      actor: string;
      text: string;
      direction: string;
      cc: string[];
    }>(
      `select id,conversation_id,actor,text,direction,coalesce(email->'cc','[]') cc from messages where request_id=$1`,
      [request],
    )
  ).rows[0];
  if (existing) {
    if (
      existing.conversation_id !== conversation ||
      existing.actor !== actor ||
      existing.text !== action.text ||
      existing.direction !== direction ||
      (!action.private &&
        String(existing.cc) !== String(await copiesOf(tx, existing.conversation_id, action.cc ?? [])))
    )
      throw new ClientError(409, 'changed');
    return { id: existing.id };
  }
  // A private note helps whoever has the chat. A message to the customer comes only from that person.
  const chat = action.private
    ? await requireConversation(tx, conversation)
    : await requireOwnChat(tx, conversation, actor);
  // Arrival, not the written time, decides what is new. A phone reply can reach this app late with an earlier time.
  const last = (
    await tx.query<{ id: string }>(
      'select id from messages where conversation_id=$1 order by arrival desc limit 1',
      [conversation],
    )
  ).rows[0];
  if ((last?.id ?? null) !== action.lastMessage) throw new ClientError(409, 'changed');
  const id = crypto.randomUUID();
  if (action.private) {
    const mentions = [...new Set(action.mentions)];
    if (mentions.length) await requireReaders(tx, conversation, mentions);
    await addNote(tx, workspace, conversation, actor, action.text, mentions, id, request);
    await audit(tx, workspace, actor, 'note', id);
    return { id };
  }
  const live = await requireOpenChannel(tx, conversation);
  const copies = await copiesOf(tx, conversation, action.cc ?? []);
  await checkOffers(tx, actor, action);
  await stopOutreach(tx, { conversation }, 'staffWrote', { automaticOnly: true });
  await tx.query(
    `insert into messages (workspace_id,id,conversation_id,direction,actor,text,request_id,state)
     values ($1,$2,$3,'outgoing',$4,$5,$6,$7)`,
    [workspace, id, conversation, actor, action.text, request, live ? 'queued' : null],
  );
  if (copies.length)
    await tx.query("update messages set email=jsonb_build_object('cc',$2::text[]) where id=$1", [id, copies]);
  const files = [...new Set(action.files)];
  if (files.length) {
    const { rows } = await tx.query(
      `update attachments set message_id=$2 where id=any($1::uuid[]) and conversation_id=$3 and uploaded_by=$4
         and message_id is null and ready_at is not null returning id`,
      [files, id, conversation, actor],
    );
    if (rows.length !== files.length) throw new ClientError(409, 'fileUnavailable');
  }
  if (action.draft) await useDraft(tx, action.draft, conversation, id, action.text);
  if (live) await enqueue(tx, workspace, 'message.send', id);
  // The message itself opened the chat again.
  if (chat.closed) await audit(tx, workspace, actor, 'conversation.reopened', conversation);
  await changeHands(tx, workspace, {
    chats: [conversation],
    to: actor,
    by: actor,
    action: 'conversation.taken',
  });
  await tx.query('delete from conversation_presence where conversation_id=$1 and user_id=$2', [
    conversation,
    actor,
  ]);
  await freeUp(tx, workspace);
  await audit(tx, workspace, actor, 'reply', id);
  return { id };
}

async function assign(tx: Transaction, { id: workspace, role }: Membership, actor: string, action: Assign) {
  const { rows: held } = await tx.query<{ assignee: string | null }>(
    'select assignee from conversations where id=$1',
    [action.conversation],
  );
  // Staff may hand over their own chat to a named colleague. Teams and other people's chats stay with supervisors.
  const shown = action.owner === undefined ? held[0]?.assignee : action.owner;
  const ownHandover = shown === actor && action.member !== null && action.team === undefined;
  if (!supervises(role) && !ownHandover) throw new ClientError(403, 'denied');
  const { assignee } = await requireConversation(tx, action.conversation);
  // Someone else may have moved it since this screen was drawn, or while this waited for the lock.
  if (action.owner !== undefined || !supervises(role)) {
    if (assignee && assignee !== shown)
      throw new ClientError(409, 'alreadyTaken', { owner: await nameOf(tx, assignee) });
    if (assignee !== shown) throw new ClientError(409, 'changed');
  }
  if (action.member) {
    const valid = await tx.query(
      `select user_id from memberships where workspace_id=$1 and user_id=$2 and role<>'finance' and revoked_at is null for share`,
      [workspace, action.member],
    );
    if (!valid.rows.length) throw new ClientError(404, 'missing');
  }
  if (action.team) {
    const team = await tx.query('select id from teams where id=$1 and archived_at is null for share', [
      action.team,
    ]);
    if (!team.rows.length) throw new ClientError(404, 'missing');
  }
  const note = action.note ? await addNote(tx, workspace, action.conversation, actor, action.note) : null;
  if (note && action.member)
    await tx.query('insert into message_mentions (workspace_id,message_id,user_id) values ($1,$2,$3)', [
      workspace,
      note,
      action.member,
    ]);
  const moved = await changeHands(tx, workspace, {
    chats: [action.conversation],
    to: action.member,
    team: action.team,
    by: actor,
    action: 'conversation.assigned',
    note,
  });
  if (note && !moved) await audit(tx, workspace, actor, 'note', note);
  if (action.member === null) await freeUp(tx, workspace);
  return { id: action.conversation };
}

export async function actConversation(
  tx: Transaction,
  member: Membership,
  actor: string,
  action: ConversationAction,
): Promise<{ id: string }> {
  const { id: workspace, role } = member;
  switch (action.action) {
    case 'reply':
      return reply(tx, workspace, actor, action);
    case 'assign':
      return assign(tx, member, actor, action);
    case 'take': {
      const { assignee } = await requireConversation(tx, action.conversation);
      if (assignee && assignee !== actor && assignee !== action.from)
        throw new ClientError(409, 'alreadyTaken', { owner: await nameOf(tx, assignee) });
      await changeHands(tx, workspace, {
        chats: [action.conversation],
        to: actor,
        by: actor,
        action: 'conversation.taken',
      });
      return { id: action.conversation };
    }
    case 'delivery':
      return resolveDelivery(tx, workspace, actor, action.message, action.step);
    case 'fetch-file':
      await refetchFile(tx, workspace, action.file);
      return { id: action.file };
    case 'heard-from':
      await requireConversation(tx, action.conversation);
      await recordTouch(
        tx,
        workspace,
        action.conversation,
        { source: action.source, campaign: action.campaign, evidence: 'told' },
        new Date().toISOString(),
        actor,
      );
      await audit(tx, workspace, actor, 'conversation.heard-from', action.conversation);
      return { id: action.conversation };
    case 'priority':
      await requireConversation(tx, action.conversation);
      await tx.query(
        `update conversations set priority=$2,priority_reason=$3,priority_by=case when $2::text is not null then $4 end,
           priority_at=case when $2::text is not null then now() end where id=$1`,
        [action.conversation, action.priority, action.priority ? (action.reason ?? null) : null, actor],
      );
      await audit(tx, workspace, actor, 'conversation.priority', action.conversation, {
        after: { priority: action.priority },
      });
      return { id: action.conversation };
    case 'away': {
      await tx.query(
        `update memberships set away_since=case when $3::boolean then coalesce(away_since,now()) end,seen_at=now()
         where workspace_id=$1 and user_id=$2`,
        [workspace, actor, action.away],
      );
      if (!action.away) await freeUp(tx, workspace);
      await audit(tx, workspace, actor, action.away ? 'staff.away' : 'staff.back', actor);
      return { id: actor };
    }
    case 'languages': {
      if (action.member !== actor && !supervises(role)) throw new ClientError(403, 'denied');
      const { rows } = await tx.query(
        `update memberships set languages=$3 where workspace_id=$1 and user_id=$2 and revoked_at is null returning user_id`,
        [workspace, action.member, [...new Set(action.languages)].sort()],
      );
      if (!rows.length) throw new ClientError(404, 'missing');
      await audit(tx, workspace, actor, 'staff.languages', action.member);
      return { id: action.member };
    }
    case 'read-notices':
      await tx.query(
        `update notifications set read_at=now() where user_id=$1 and read_at is null
           and ($2::uuid is null or conversation_id=$2)`,
        [actor, action.conversation ?? null],
      );
      return { id: actor };
    case 'routing': {
      if (role !== 'owner') throw new ClientError(403, 'denied');
      await tx.query('update workspaces set auto_assign=$2,away_reply=$3 where id=$1', [
        workspace,
        action.autoAssign,
        action.awayReply,
      ]);
      if (action.autoAssign) await freeUp(tx, workspace);
      await audit(tx, workspace, actor, 'workspace.routing', workspace);
      return { id: workspace };
    }
    default:
      return actOutreach(tx, member, actor, action);
  }
}

export type Notice = {
  id: string;
  kind: NoticeKind;
  conversation: string;
  name: string;
  by: string | null;
  /** The message or private note it is about. */
  message: string | null;
  at: string;
};
/**
 * What this person was told and has not read, about chats they can still open, newest first. A notice that stands for
 * how a chat is now counts only while that is still so: the customer waits for this person, or the follow-up is still
 * to be done.
 */
export const noticesFor = async (tx: Transaction, actor: string, conversation: string | null = null) =>
  (
    await tx.query<Notice>(
      `select n.id,n.kind,n.conversation_id conversation,p.name,b.name "by",n.created_at at,n.message_id message
       from notifications n
         join conversations c on (c.workspace_id,c.id)=(n.workspace_id,n.conversation_id)
         join contacts p on (p.workspace_id,p.id)=(c.workspace_id,c.contact_id)
         left join messages m on (m.workspace_id,m.id)=(n.workspace_id,n.message_id)
         left join memberships b on (b.workspace_id,b.user_id)=(m.workspace_id,m.actor) and b.user_id<>$1
       where n.user_id=$1 and n.read_at is null and ($2::uuid is null or n.conversation_id=$2) and ${inScope('c')}
         and case n.kind
           when 'message' then c.assignee=$1 and c.waiting_since is not null
           when 'task' then exists (select 1 from tasks t
             join opportunities o on (o.workspace_id,o.id)=(t.workspace_id,t.opportunity_id)
             where o.conversation_id=c.id and t.owner_id=$1 and t.status='scheduled' and t.notified_at is not null)
           when 'assigned' then n.message_id is not null or not exists (select 1 from notifications later
             where later.user_id=$1 and later.conversation_id=c.id and later.kind='message' and later.read_at is null
               and c.waiting_since is not null)
           else true end
       order by n.created_at desc,n.id limit 50`,
      [actor, conversation],
    )
  ).rows;
