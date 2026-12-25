import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  audit,
  can,
  inMoneyScope,
  inScope,
  inTurn,
  isColleague,
  isOwnTeam,
  type Membership,
  nameOf,
  opensFor,
  requireConversation,
  requireOwnChat,
  teamOf,
  worksInbox,
} from './access.ts';
import { messagesOf, refusalOf, type Variant } from './channel-files.ts';
import type { Transaction } from './db.ts';
import { copiesOf } from './email.ts';
import { mostCopies } from './email-text.ts';
import { ClientError, uuid } from './http.ts';
import { enqueue } from './jobs.ts';
import { carriesOldPicture } from './library.ts';
import { carriesOldLink } from './approved-links.ts';
import type { NoticeKind } from './notice-kinds.ts';
import { requireOpenChannel, resolveDelivery } from './outbox.ts';
import { actOutreach, outreachActions } from './outreach-manual.ts';
import { stopOutreach } from './outreach-stop.ts';
import { changeHands, freeUp, notify } from './routing.ts';
import { noteState } from './attendance.ts';
import { shareRules } from './share-rules.ts';
import { refetchFile } from './attachments.ts';
import { correctSource } from './deal-facts.ts';
import { recordTouch, toldSources } from './touches.ts';
import { useDraft } from './ai/drafts.ts';
import { priorities } from './leads.ts';

const mostFiles = 10;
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
      files: uuid.array().max(mostFiles).optional(),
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
    /** Why, which is needed as soon as somebody has the chat and it goes to another person or to the queue. */
    note: text.min(1).optional(),
    /** Who had the chat on the screen where this was decided. An old screen is refused. */
    owner: person.nullable().optional(),
  }),
  z.object({
    action: z.literal('take'),
    conversation: uuid,
    /** The colleague it is taken over from. Without it only a chat in the shared queue can be taken. */
    from: person.optional(),
    /** Why, when a colleague has it. */
    note: text.min(1).optional(),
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
    /** The one deal this is about. Without it every open deal of the chat gets this source. */
    opportunity: uuid.optional(),
  }),
  z.object({
    action: z.literal('priority'),
    conversation: uuid,
    /** Null hands the decision back to the app. */
    priority: z.enum(priorities).nullable(),
    reason: text.min(1).max(200).optional(),
  }),
  z.object({
    action: z.literal('away'),
    away: z.boolean(),
    /** Left out, the person who asks. */
    member: person.optional(),
  }),
  z.object({
    action: z.literal('languages'),
    member: person,
    languages: z.enum(['en', 'ar']).array().max(2),
  }),
  z.object({
    action: z.literal('read-notices'),
    conversation: uuid.optional(),
    /** Whoever opens their cases has read about those, and about nothing else. */
    kind: z.literal('case').optional(),
  }),
  z.object({
    action: z.literal('routing'),
    autoAssign: z.boolean(),
    /** Left out, the rules stay as they are. */
    share: shareRules.optional(),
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
     where m.user_id=any($2::text[]) and m.revoked_at is null and ${opensFor('m', 'c')}`,
    [conversation, people],
  );
  if (readers.length !== people.length) throw new ClientError(409, 'cannotOpen');
}

export async function addNote(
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

/** One request can become several messages. Each gets a key that follows from it, so a repeat finds them all. */
const partKeys = (request: string) =>
  Array.from({ length: mostFiles + 1 }, (_, part) =>
    part
      ? createHash('sha256')
          .update(`${request}:${part}`)
          .digest('hex')
          .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, '$1-$2-$3-$4-$5')
      : request,
  );

/** The newest message of a reply that was already taken, when the same reply is sent again after a lost answer. */
async function sentBefore(tx: Transaction, actor: string, action: Reply, keys: string[]) {
  const { rows } = await tx.query<{
    id: string;
    conversation_id: string;
    actor: string;
    text: string;
    direction: string;
    files: string[];
    cc: string[];
  }>(
    `select id,conversation_id,actor,text,direction,coalesce(email->'cc','[]') cc,
       array(select f.id::text from attachments f where f.message_id=m.id) files
     from messages m where request_id=any($1::uuid[]) order by arrival`,
    [keys],
  );
  if (!rows.length) return null;
  const [first] = rows;
  const files = new Set(action.private ? [] : action.files);
  const attached = rows.flatMap((message) => message.files);
  if (
    first.conversation_id !== action.conversation ||
    first.actor !== actor ||
    first.text !== action.text ||
    first.direction !== (action.private ? 'note' : 'outgoing') ||
    attached.length !== files.size ||
    !attached.every((file) => files.has(file)) ||
    (!action.private && String(first.cc) !== String(await copiesOf(tx, action.conversation, action.cc ?? [])))
  )
    throw new ClientError(409, 'changed');
  return rows.at(-1)!.id;
}

/** This person's own unsent files, in the order they chose. */
async function chosenFiles(tx: Transaction, actor: string, { conversation, files = [] }: Reply) {
  const wanted = [...new Set(files)];
  if (!wanted.length) return [];
  const { rows } = await tx.query<{
    id: string;
    media_type: string;
    byte_count: number;
    variant: Variant | null;
  }>(
    `select id,media_type,byte_count,variant from attachments where id=any($1::uuid[]) and conversation_id=$2
       and uploaded_by=$3 and message_id is null and ready_at is not null for update`,
    [wanted, conversation, actor],
  );
  if (rows.length !== wanted.length) throw new ClientError(409, 'fileUnavailable');
  if (await carriesOldPicture(tx, wanted)) throw new ClientError(409, 'imageOver');
  return wanted.map((id) => rows.find((file) => file.id === id)!);
}

async function reply(tx: Transaction, workspace: string, actor: string, action: Reply) {
  const { conversation, request } = action;
  // A repeat of what already went out is confirmed first, whoever has the chat by now.
  await inTurn(tx, request);
  const keys = partKeys(request);
  const before = await sentBefore(tx, actor, action, keys);
  if (before) return { id: before };
  // A private note helps whoever has the chat. A message to the customer comes only from that person.
  const chat = action.private
    ? await requireConversation(tx, conversation)
    : await requireOwnChat(tx, conversation, actor);
  // Arrival, not the written time, decides what is new. A phone reply can reach this app late with an earlier time.
  if ((await latestIn(tx, conversation)) !== action.lastMessage) throw new ClientError(409, 'changed');
  if (action.private) {
    const id = crypto.randomUUID();
    const mentions = [...new Set(action.mentions)];
    if (mentions.length) await requireReaders(tx, conversation, mentions);
    await addNote(tx, workspace, conversation, actor, action.text, mentions, id, request);
    await audit(tx, workspace, actor, 'note', id);
    return { id };
  }
  const channel = await requireOpenChannel(tx, conversation);
  const files = await chosenFiles(tx, actor, action);
  const refused = files.map((file) => refusalOf(channel, file)).find(Boolean);
  if (refused) throw new ClientError(409, refused);
  const copies = await copiesOf(tx, conversation, action.cc ?? []);
  await checkOffers(tx, actor, action);
  if (await carriesOldLink(tx, action.text)) throw new ClientError(409, 'linkOver');
  await stopOutreach(tx, { conversation }, 'staffWrote', { automaticOnly: true });
  const ids: string[] = [];
  for (const [part, message] of messagesOf(channel, action.text, files).entries()) {
    const id = crypto.randomUUID();
    ids.push(id);
    await tx.query(
      `insert into messages (workspace_id,id,conversation_id,direction,actor,text,request_id,state)
       values ($1,$2,$3,'outgoing',$4,$5,$6,$7)`,
      [workspace, id, conversation, actor, message.text, keys[part], channel && 'queued'],
    );
    await tx.query('update attachments set message_id=$2 where id=any($1::uuid[])', [
      message.files.map((file) => file.id),
      id,
    ]);
    if (channel) await enqueue(tx, workspace, 'message.send', id);
  }
  // An email is one message, whatever it carries.
  if (copies.length)
    await tx.query("update messages set email=jsonb_build_object('cc',$2::text[]) where id=$1", [
      ids[0],
      copies,
    ]);
  if (action.draft) await useDraft(tx, action.draft, conversation, ids[0], action.text, { workspace, actor });
  // The message itself opened the chat again.
  if (chat.closed) await audit(tx, workspace, actor, 'conversation.reopened', conversation);
  await changeHands(tx, workspace, {
    chats: [conversation],
    to: actor,
    by: actor,
    action: 'conversation.taken',
    cause: 'replied',
  });
  await tx.query('delete from conversation_presence where conversation_id=$1 and user_id=$2', [
    conversation,
    actor,
  ]);
  await freeUp(tx, workspace);
  await audit(tx, workspace, actor, 'reply', ids[0]);
  // The next reply names the newest message it has seen, which is the last of these.
  return { id: ids.at(-1)! };
}

async function latestIn(tx: Transaction, conversation: string) {
  const { rows } = await tx.query<{ id: string }>(
    'select id from messages where conversation_id=$1 order by arrival desc limit 1',
    [conversation],
  );
  return rows[0]?.id ?? null;
}

/** The private note that says why a chat moves, and the message it follows. */
async function leaveReason(
  tx: Transaction,
  workspace: string,
  actor: string,
  conversation: string,
  text?: string,
) {
  if (!text) return null;
  const after = await latestIn(tx, conversation);
  return { note: await addNote(tx, workspace, conversation, actor, text), after };
}

async function assign(
  tx: Transaction,
  { id: workspace, role, scope }: Membership,
  actor: string,
  action: Assign,
) {
  const { rows: held } = await tx.query<{ assignee: string | null; team: string | null }>(
    `select assignee,${teamOf('c')} team from conversations c where id=$1`,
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
    const { rows } = await tx.query<{ near: boolean }>(
      `select ${isColleague('m')} near from memberships m
       where workspace_id=$1 and user_id=$2 and role<>'finance' and revoked_at is null for share`,
      [workspace, action.member],
    );
    if (!rows.length) throw new ClientError(404, 'missing');
    if (!rows[0].near && action.member !== assignee) throw new ClientError(403, 'outsideTeams');
  }
  if (action.team) {
    const { rows } = await tx.query<{ near: boolean }>(
      `select ${isOwnTeam('t')} near from teams t where id=$1 and archived_at is null for share`,
      [action.team],
    );
    if (!rows.length) throw new ClientError(404, 'missing');
    if (!rows[0].near) throw new ClientError(403, 'outsideTeams');
  }
  // Taking a chat out of every team would hand it to people this supervisor does not lead.
  if (action.team === null && scope === 'teams' && held[0]?.team) throw new ClientError(403, 'outsideTeams');
  const reason = await leaveReason(tx, workspace, actor, action.conversation, action.note);
  if (reason && action.member)
    await tx.query('insert into message_mentions (workspace_id,message_id,user_id) values ($1,$2,$3)', [
      workspace,
      reason.note,
      action.member,
    ]);
  const moved = await changeHands(tx, workspace, {
    chats: [action.conversation],
    to: action.member,
    // A chat whose team is archived shows none. Leaving it so must not undo the team it comes back to.
    team: action.team === null && !held[0]?.team ? undefined : action.team,
    by: actor,
    action: 'conversation.assigned',
    note: reason?.note,
  });
  if (reason && !moved) await audit(tx, workspace, actor, 'note', reason.note);
  if (action.member === null) await freeUp(tx, workspace);
  return { id: action.conversation, ...reason };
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
      // The same request again, after its answer was lost. A second note would say nothing new.
      if (assignee === actor) return { id: action.conversation };
      const reason = await leaveReason(tx, workspace, actor, action.conversation, action.note);
      await changeHands(tx, workspace, {
        chats: [action.conversation],
        to: actor,
        by: actor,
        action: 'conversation.taken',
        note: reason?.note,
      });
      // A reply that was started has seen everything before this note, so it can still go out.
      return { id: action.conversation, ...reason };
    }
    case 'delivery':
      return resolveDelivery(tx, workspace, actor, action.message, action.step);
    case 'fetch-file':
      await refetchFile(tx, workspace, action.file);
      return { id: action.file };
    case 'heard-from':
      await requireConversation(tx, action.conversation);
      await correctSource(tx, workspace, actor, {
        ...action,
        touch: await recordTouch(
          tx,
          workspace,
          action.conversation,
          { source: action.source, campaign: action.campaign, evidence: 'told' },
          new Date().toISOString(),
          { by: actor },
        ),
      });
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
      const whom = action.member ?? actor;
      if (whom !== actor && !supervises(role)) throw new ClientError(403, 'denied');
      const { rows } = await tx.query<{ was: boolean }>(
        `with before as (select away_since from memberships where workspace_id=$1 and user_id=$2)
         update memberships m set away_since=case when $3::boolean then coalesce(m.away_since,now()) end,
           seen_at=case when $4::boolean then now() else m.seen_at end
         from before where m.workspace_id=$1 and m.user_id=$2 and m.revoked_at is null and m.role<>'finance'
           and ${isColleague('m')} returning before.away_since is not null was`,
        [workspace, whom, action.away, whom === actor],
      );
      if (!rows.length) throw new ClientError(404, 'missing');
      if (rows[0].was !== action.away)
        await noteState(tx, workspace, whom, action.away ? 'busy' : 'available');
      if (!action.away) await freeUp(tx, workspace);
      const did = action.away ? 'staff.away' : 'staff.back';
      await audit(tx, workspace, actor, whom === actor ? did : `${did}.set`, whom);
      return { id: whom };
    }
    case 'languages': {
      if (action.member !== actor && !supervises(role)) throw new ClientError(403, 'denied');
      const { rows } = await tx.query(
        `update memberships m set languages=$3 where workspace_id=$1 and user_id=$2 and revoked_at is null
           and ${isColleague('m')} returning user_id`,
        [workspace, action.member, [...new Set(action.languages)].sort()],
      );
      if (!rows.length) throw new ClientError(404, 'missing');
      await audit(tx, workspace, actor, 'staff.languages', action.member);
      return { id: action.member };
    }
    case 'read-notices':
      await tx.query(
        `update notifications set read_at=now() where user_id=$1 and read_at is null
           and ($2::uuid is null or conversation_id=$2) and ($3::text is null or kind=$3)`,
        [actor, action.conversation ?? null, action.kind ?? null],
      );
      return { id: actor };
    case 'routing': {
      if (role !== 'owner') throw new ClientError(403, 'denied');
      await tx.query('update workspaces set auto_assign=$2,away_reply=$3 where id=$1', [
        workspace,
        action.autoAssign,
        action.awayReply,
      ]);
      if (action.share) {
        const { by, limit, awayMinutes } = action.share;
        await tx.query('update workspaces set share_by=$2,chat_limit=$3,away_minutes=$4 where id=$1', [
          workspace,
          by,
          limit,
          awayMinutes,
        ]);
      }
      if (action.autoAssign) await freeUp(tx, workspace);
      await audit(tx, workspace, actor, 'workspace.routing', workspace, {
        after: { autoAssign: action.autoAssign, ...action.share },
      });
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
  /** Null when this person checks payments and may not open the chat. */
  name: string | null;
  by: string | null;
  /** The message or private note it is about. */
  message: string | null;
  at: string;
};
/**
 * What this person was told and has not read, newest first: about chats they can still open, payments they may check and
 * cases they have. A notice that stands for how a chat is now counts only while that is still so: the customer waits for
 * this person, or the follow-up is still to be done.
 */
export const noticesFor = async (
  tx: Transaction,
  actor: string,
  member: Membership,
  conversation: string | null = null,
) =>
  (
    await tx.query<Notice>(
      `select n.id,n.kind,n.conversation_id conversation,
         case when n.kind='case' or ($2::boolean and ${inScope('c')}) then p.name end "name",
         b.name "by",n.created_at at,n.message_id message
       from notifications n
         join conversations c on (c.workspace_id,c.id)=(n.workspace_id,n.conversation_id)
         join contacts p on (p.workspace_id,p.id)=(c.workspace_id,c.contact_id)
         left join messages m on (m.workspace_id,m.id)=(n.workspace_id,n.message_id)
         left join memberships b on (b.workspace_id,b.user_id)=(m.workspace_id,m.actor) and b.user_id<>$1
       where n.user_id=$1 and n.read_at is null and ($4::uuid is null or n.conversation_id=$4)
         and (($2::boolean and ${inScope('c')}) or (n.kind='claim' and $3::boolean and ${inMoneyScope('c')})
           or (n.kind='case' and exists (select 1 from customer_cases k
             where k.conversation_id=c.id and k.owner_id=$1 and k.status<>'closed')))
         and case n.kind
           when 'message' then c.assignee=$1 and c.waiting_since is not null
           when 'task' then exists (select 1 from tasks t
             left join opportunities o on (o.workspace_id,o.id)=(t.workspace_id,t.opportunity_id)
             where (c.id=coalesce(o.conversation_id,t.conversation_id) or t.contact_id=c.contact_id)
               and (t.owner_id=$1 or t.owner_id is null) and t.status='scheduled' and t.notified_at is not null)
           when 'assigned' then n.message_id is not null or not exists (select 1 from notifications later
             where later.user_id=$1 and later.conversation_id=c.id and later.kind='message' and later.read_at is null
               and c.waiting_since is not null)
           when 'reply-due' then (c.assignee=$1 or c.assignee is null) and exists (select 1 from inbox_escalations e
             where e.conversation_id=c.id and e.warned_at is not null)
           when 'reply-overdue' then exists (select 1 from inbox_escalations e
             where e.conversation_id=c.id and e.escalated_at is not null)
           else true end
       order by n.created_at desc,n.id limit 50`,
      [actor, worksInbox(member.role), can(member, 'verify_payments'), conversation],
    )
  ).rows;
