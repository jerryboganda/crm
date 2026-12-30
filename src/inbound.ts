import { stopAgent } from './ai/agent-chat.ts';
import { agentTakes } from './ai/arrival.ts';
import { inLatinLetters } from './arabizi.ts';
import type { ChannelKind } from './channels.ts';
import type { WireContact, WireMessage } from './chatwoot.ts';
import { audit } from './access.ts';
import type { Transaction } from './db.ts';
import { copiedOutside, fromRobot, mailFailure, mailFields, readLetter, recordReturn } from './email.ts';
import { withoutRe } from './email-text.ts';
import { uuid } from './http.ts';
import { enqueue } from './jobs.ts';
import { maximumFile } from './media.ts';
import { recordStop } from './consent.ts';
import { contextOf, takeNotes } from './meta-messages.ts';
import { stopAgreed, stopOutreach } from './outreach-stop.ts';
import { routeConversation } from './routing.ts';
import { endsAgreed } from './stop-words.ts';
import { ratingFor, recordRating } from './surveys.ts';
import { recordTouch, touchFromAddress, touchFromReferral } from './touches.ts';

export type Channel = {
  id: string;
  integration_id: string;
  external_id: string;
  kind: ChannelKind;
  name: string | null;
  team_id: string | null;
  connected_at: Date;
};
export const channelFields = 'id,integration_id,external_id,kind,name,team_id,connected_at';

const files = ['image', 'audio', 'video', 'file', 'ig_reel', 'ig_story', 'ig_post', 'story_mention', 'share'];
/** Clocks differ between servers. Anything older than this before connecting is history, not a new enquiry. */
const historyMargin = 60_000;

export const languageOf = (text: string) =>
  /\p{Script=Arabic}/u.test(text) || inLatinLetters(text)
    ? 'ar'
    : /\p{Script=Latin}{2}/u.test(text)
      ? 'en'
      : null;

/** Places, contact cards and links have no file to fetch, so they are written out where the message is read. */
function wording(message: WireMessage) {
  const lines = [message.content?.trim() ?? ''];
  for (const part of message.attachments ?? []) {
    if (part.file_type === 'location')
      lines.push(
        [part.fallback_title, `https://maps.google.com/?q=${part.coordinates_lat},${part.coordinates_long}`]
          .filter(Boolean)
          .join(' '),
      );
    else if (!files.includes(part.file_type ?? '')) lines.push(part.fallback_title ?? '');
  }
  return lines.filter(Boolean).join('\n').slice(0, 20_000);
}

function fileName(url: string | null | undefined, extension: string | null | undefined, id: number) {
  let name = '';
  try {
    name = decodeURIComponent(new URL(url ?? '').pathname.split('/').at(-1) ?? '');
  } catch {}
  name = name.replace(/[/\\:\p{C}]/gu, '').trim();
  const ending = extension?.replace(/[^a-z0-9]/gi, '').slice(0, 10);
  if (!name) name = `file-${id}${ending ? `.${ending}` : ''}`;
  return name.length <= 120 ? name : `${name.slice(0, 100)}${/\.[a-z0-9]{1,10}$/i.exec(name)?.[0] ?? ''}`;
}

/** A refusal at the moment of sending reaches us in words alone, so the ones with a cure are known by them. */
const wordings = [
  [/access token|oauth|authentication error|session has (expired|been invalidated)/i, '190'],
  [/template not found|invalid template name/i, '132001'],
] as const;

/** The provider's reason, kept as a short code so no outside text reaches a screen. */
export function failureOf(message: WireMessage, kind?: ChannelKind | null) {
  const detail = String(message.content_attributes?.external_error ?? '');
  if (kind === 'email') return mailFailure(detail);
  const found = /^\s*(\d{1,10})\b|\(#(\d{1,10})\)/.exec(detail);
  const code = found?.[1] ?? found?.[2] ?? wordings.find(([words]) => words.test(detail))?.[1];
  if (['131047', '63016'].includes(code ?? '') || /24.?hour|outside.*window|re-?engagement/i.test(detail))
    return 'windowClosed';
  return code ? `refused:${code}` : 'refused';
}

const chargeable = ['marketing', 'utility', 'authentication'];
/** What a template sent on the message server's own screens counts as. Free text has none. */
export function chargeCategoryOf({ additional_attributes }: Pick<WireMessage, 'additional_attributes'>) {
  const sent = additional_attributes?.template_params;
  if (!sent || typeof sent !== 'object' || !Object.keys(sent).length) return null;
  const category = 'category' in sent && typeof sent.category === 'string' ? sent.category.toLowerCase() : '';
  return chargeable.includes(category) ? category : 'unknown';
}

async function contactFor(
  tx: Transaction,
  workspace: string,
  channel: Channel,
  contact: WireContact | null,
  fallback: string,
) {
  if (contact) {
    const known = await tx.query<{ contact_id: string }>(
      'select contact_id from contact_sources where integration_id=$1 and external_id=$2 for share',
      [channel.integration_id, contact.id],
    );
    if (known.rows[0]) return known.rows[0].contact_id;
  }
  const phone = contact?.phone_number?.replace(/[^\d+]/g, '');
  const email = contact?.email?.trim().toLowerCase();
  const id = crypto.randomUUID();
  await tx.query('insert into contacts (workspace_id,id,name) values ($1,$2,$3)', [
    workspace,
    id,
    (contact?.name?.trim() || phone || email || fallback).slice(0, 200),
  ]);
  if (contact)
    await tx.query(
      'insert into contact_sources (workspace_id,integration_id,external_id,contact_id) values ($1,$2,$3,$4)',
      [workspace, channel.integration_id, contact.id, id],
    );
  // WhatsApp proves the number by delivering from it. Every other address is only what the visitor typed.
  if (phone && /^\+?\d{5,15}$/.test(phone))
    await tx.query(
      `insert into contact_identities (workspace_id,id,contact_id,kind,value,verified_at)
       values ($1,gen_random_uuid(),$2,'phone',$3,case when $4::boolean then now() end)`,
      [workspace, id, phone, channel.kind === 'whatsapp'],
    );
  if (email && email.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(email))
    await tx.query(
      `insert into contact_identities (workspace_id,id,contact_id,kind,value)
       values ($1,gen_random_uuid(),$2,'email',$3)`,
      [workspace, id, email],
    );
  return id;
}

export const personKey = (contact: WireContact | null) => {
  const phone = contact?.phone_number?.replace(/\D/g, '');
  return phone ? `phone:${phone}` : null;
};

export async function conversationFor(
  tx: Transaction,
  workspace: string,
  channel: Channel,
  external: number,
  contact: WireContact | null,
  imported: boolean,
  surface: 'instagram' | null,
) {
  // Two deliveries about one new customer must not open two conversations.
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1,230023))', [
    `${channel.integration_id}:${contact ? `person:${contact.id}` : `chat:${external}`}`,
  ]);
  const known = await tx.query<{ id: string; surface: string | null }>(
    'select id,surface from conversations where channel_id=$1 and external_id=$2',
    [channel.id, external],
  );
  if (known.rows[0]) {
    const { id } = known.rows[0];
    // Chats from before this app told Instagram apart from the Page.
    if (surface && !known.rows[0].surface)
      await tx.query('update conversations set surface=$2 where id=$1', [id, surface]);
    return id;
  }
  const key = personKey(contact);
  if (key) {
    const earlier = await tx.query<{ id: string; contact_id: string }>(
      `update conversations set external_id=$3,source_person=$4 where id=(select id from conversations
         where channel_id=$1 and person_key=$2 and external_id is null order by created_at limit 1)
       returning id,contact_id`,
      [channel.id, key, external, contact!.id],
    );
    if (earlier.rows[0]) {
      await tx.query(
        `insert into contact_sources (workspace_id,integration_id,external_id,contact_id)
         values ($1,$2,$3,$4) on conflict do nothing`,
        [workspace, channel.integration_id, contact!.id, earlier.rows[0].contact_id],
      );
      return earlier.rows[0].id;
    }
  }
  const id = crypto.randomUUID();
  await tx.query(
    `insert into conversations (workspace_id,id,contact_id,channel,channel_id,external_id,person_key,team_id,imported,source_person,surface)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      workspace,
      id,
      await contactFor(tx, workspace, channel, contact, `#${external}`),
      channel.name ?? channel.kind,
      channel.id,
      external,
      key,
      channel.team_id,
      imported,
      contact?.id ?? null,
      surface,
    ],
  );
  return id;
}

const answeredIn = async (tx: Transaction, conversation: string) =>
  !!(
    await tx.query("select 1 from messages where conversation_id=$1 and direction='outgoing' limit 1", [
      conversation,
    ])
  ).rows.length;

/** The message server's own screens stop showing it after this long too, because a visitor who leaves says nothing. */
const typingSeconds = 30;

export const noteTyping = (tx: Transaction, channel: Channel, chat: number, typing: boolean) =>
  tx.query(
    `update conversations set customer_typing_until=case when $3::boolean then now()+make_interval(secs=>${typingSeconds}) end
     where channel_id=$1 and external_id=$2 and ($3::boolean or customer_typing_until is not null)`,
    [channel.id, chat, typing],
  );

/**
 * Takes one message from the message server, whether a webhook brought it or a later read found it.
 * Applying the same message again changes nothing except to move its delivery state forward. True for a customer's
 * message that is new here.
 */
export async function applyMessage(
  tx: Transaction,
  workspace: string,
  channel: Channel,
  chat: { id: number; contact: WireContact | null; page?: unknown; type?: unknown },
  message: WireMessage,
) {
  if (message.message_type === 'activity') return false;
  const incoming = message.message_type === 'incoming';
  const reported = incoming || message.private ? null : (message.status ?? 'sent');
  const failure = reported === 'failed' ? failureOf(message, channel.kind) : null;

  // Before any message of the chat, the way every other change takes them.
  await tx.query('select 1 from conversations where channel_id=$1 and external_id=$2 for no key update', [
    channel.id,
    chat.id,
  ]);
  const marker = uuid.safeParse(message.content_attributes?.crm_message);
  if (marker.success && !incoming) {
    const own = await tx.query(
      `update messages m set external_id=$2,source_id=coalesce(m.source_id,$3),
         state=case when m.direction='outgoing' then next_state(m.state,$4) end,
         failure=case when m.direction='outgoing' and next_state(m.state,$4)='failed' then coalesce($5,m.failure) end
       from conversations c where m.id=$1 and (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
         and c.channel_id=$6 and c.external_id=$7 and (m.external_id is null or m.external_id=$2) returning m.id`,
      [marker.data, message.id, message.source_id || null, reported ?? 'sent', failure, channel.id, chat.id],
    );
    if (own.rows.length) return false;
  }

  // The list API drops fractions of a second. Rounding a customer's message down could place it before a reply it never got.
  const written = Date.parse(message.created_at);
  const sentAt = new Date(incoming && written % 1000 === 0 ? Math.min(written + 999, Date.now()) : written);
  const imported = sentAt.getTime() < channel.connected_at.getTime() - historyMargin;
  const letter = channel.kind === 'email' ? readLetter(message) : null;
  if (letter && (await recordReturn(tx, channel, chat.id, letter, sentAt))) return;
  const surface =
    channel.kind === 'messenger' && chat.type === 'instagram_direct_message' ? 'instagram' : null;
  const conversation = await conversationFor(
    tx,
    workspace,
    channel,
    chat.id,
    chat.contact,
    imported,
    surface,
  );
  const source = message.source_id?.slice(0, 500) || null;
  const known = await tx.query<{ id: string }>(
    `update messages set external_id=$2,source_id=coalesce(source_id,$3),
       state=case when direction='outgoing' then next_state(state,$4) end,
       failure=case when direction='outgoing' and next_state(state,$4)='failed' then coalesce($5,failure) end,
       imported=imported and $6::boolean
     where conversation_id=$1 and (external_id=$2 or (external_id is null and source_id=$3)) returning id`,
    [conversation, message.id, source, reported ?? 'sent', failure, imported],
  );
  if (known.rows.length) return false;

  const notes = incoming && source ? await takeNotes(tx, channel.id, source) : null;
  const context = incoming ? (contextOf(message) ?? notes?.context ?? null) : null;
  if (incoming && !imported) {
    const app = surface ?? (channel.kind === 'instagram' ? 'instagram' : 'facebook');
    const touches = [message.content_attributes?.referral, ...(notes?.referrals ?? [])].flatMap(
      (referral) => touchFromReferral(referral, app) ?? [],
    );
    const page = touchFromAddress(typeof chat.page === 'string' ? chat.page : null);
    for (const touch of touches.length ? touches : page ? [page] : [])
      await recordTouch(tx, workspace, conversation, touch, sentAt.toISOString());
  }

  const id = crypto.randomUUID();
  const text = letter?.text ?? wording(message);
  if (letter?.subject)
    await tx.query('update conversations set subject=$2 where id=$1 and subject is null', [
      conversation,
      withoutRe(letter.subject) || letter.subject,
    ]);
  // Somebody is away, or a mail server has something to say. Nobody has to answer that.
  const auto = !!letter && (fromRobot(letter) || (letter.auto && (await answeredIn(tx, conversation))));
  const fresh = incoming && !imported && !auto;
  const automated = message.message_type === 'template' || message.sender?.type === 'agent_bot';
  const rating = fresh ? await ratingFor(tx, conversation, text) : null;
  const outside = incoming ? null : message.content_attributes?.external_echo ? 'phone' : 'chatwoot';
  const { rows: closed } = await tx.query(
    'select 1 from conversations where id=$1 and resolved_at is not null for no key update',
    [conversation],
  );
  await tx.query(
    `insert into messages (workspace_id,id,conversation_id,direction,text,created_at,external_id,source_id,
       automated,imported,sent_from,state,failure,needs_answer,sender_name,charge_category,email,context)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
    [
      workspace,
      id,
      conversation,
      message.private ? 'note' : incoming ? 'incoming' : 'outgoing',
      text,
      sentAt.toISOString(),
      message.id,
      source,
      automated,
      imported,
      outside,
      reported,
      failure,
      !auto && (rating?.needsAnswer ?? true),
      outside === 'chatwoot' && !automated ? message.sender?.name?.trim().slice(0, 200) || null : null,
      outside && !message.private ? chargeCategoryOf(message) : null,
      letter
        ? mailFields(letter, auto)
        : channel.kind === 'email' && !incoming
          ? copiedOutside(message)
          : null,
      context,
    ],
  );
  const { rows: opened } = closed.length
    ? await tx.query('select 1 from conversations where id=$1 and resolved_at is null', [conversation])
    : { rows: [] };
  if (opened.length)
    await audit(tx, workspace, 'system', 'conversation.reopened', conversation, {
      reason: incoming ? 'customerWrote' : 'staffWrote',
    });
  // A picture between the words has no number of its own, so it gets one that no real file has.
  const pictures = (letter?.pictures ?? []).map((data_url, index) => ({
    id: -1 - index,
    file_type: 'image',
    data_url,
  }));
  for (const part of [...(message.attachments ?? []), ...pictures] as NonNullable<
    WireMessage['attachments']
  >) {
    if (!files.includes(part.file_type ?? '')) continue;
    const file = crypto.randomUUID();
    const tooLarge = (part.file_size ?? 0) > maximumFile;
    await tx.query(
      `insert into attachments (workspace_id,id,conversation_id,message_id,external_id,name,voice,failure)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        workspace,
        file,
        conversation,
        id,
        part.id,
        fileName(part.data_url, part.extension, part.id),
        part.file_type === 'audio',
        tooLarge ? 'fileTooLarge' : null,
      ],
    );
    if (!tooLarge) await enqueue(tx, workspace, 'file.fetch', file);
  }
  if (!incoming && !message.private && !automated && !imported) {
    await stopOutreach(tx, { conversation }, 'staffWrote', { automaticOnly: true });
    await stopAgent(tx, workspace, [conversation], 'taken');
  }
  if (fresh) {
    await noteTyping(tx, channel, chat.id, false);
    const language = languageOf(text);
    if (language)
      await tx.query('update conversations set language=$2 where id=$1 and language is distinct from $2', [
        conversation,
        language,
      ]);
    const ends = endsAgreed(text);
    const stops = ends === 'optedOut';
    if (ends === 'optedOut') await recordStop(tx, workspace, conversation, id);
    else {
      await stopAgreed(tx, conversation, ends);
      await stopOutreach(tx, { conversation }, 'replied');
    }
    if (rating) await recordRating(tx, workspace, conversation, id, rating);
    // Somebody who wants to be left alone is not answered by a machine.
    const taken =
      !stops &&
      (rating?.needsAnswer ?? true) &&
      (await agentTakes(tx, workspace, conversation, text, sentAt));
    if (!taken && (rating?.needsAnswer ?? true))
      await routeConversation(tx, workspace, conversation, id, !stops);
  }
  return fresh;
}
