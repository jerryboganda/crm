import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { chatwootMessageEvents, chatwootTypingEvents, wireContact, wireMessage } from './chatwoot.ts';
import { scoped } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { applyMessage, channelFields, noteTyping, type Channel } from './inbound.ts';
import { credentialsFor } from './integrations.ts';

const providerId = z.number().int().positive();
const account = z.object({ id: providerId });
const messageEvent = wireMessage.extend({
  account,
  event: z.enum(chatwootMessageEvents),
  inbox: z.object({ id: providerId }),
  conversation: z.object({
    id: providerId,
    inbox_id: providerId,
    account: account.optional(),
    additional_attributes: z.looseObject({ referer: z.unknown() }).partial().nullish().catch(null),
    meta: z
      .looseObject({ sender: wireContact.nullish().catch(null) })
      .nullish()
      .catch(null),
  }),
});
const typingEvent = z.object({
  event: z.enum(chatwootTypingEvents),
  /** A contact comes without a type, while staff and bots name theirs. */
  user: z.looseObject({ type: z.unknown() }).partial(),
  conversation: z.object({ id: providerId, inbox_id: providerId, account }),
});
async function signedBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new ClientError(400, 'invalid');
  // shortcut: reject bodies over 2 MiB. A longer email comes with the next catch-up, within about a minute.
  const max = 2 * 1024 * 1024;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const data = await reader.read();
      if (data.done) break;
      size += data.value.byteLength;
      if (size > max) {
        await reader.cancel();
        throw new ClientError(413, 'tooLarge');
      }
      chunks.push(data.value);
    }
    return Buffer.concat(chunks, size);
  } finally {
    reader.releaseLock();
  }
}

/** `began` is when the request arrived, on this process's own clock. */
export async function receiveChatwoot(workspace: string, request: Request, began = performance.now()) {
  if (!uuid.safeParse(workspace).success) throw new ClientError(401, 'unverified');
  const timestamp = request.headers.get('x-chatwoot-timestamp') ?? '';
  const signature = request.headers.get('x-chatwoot-signature') ?? '';
  if (
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
    !/^sha256=[a-f0-9]{64}$/.test(signature)
  ) {
    throw new ClientError(401, 'unverified');
  }
  const raw = await signedBody(request);
  const binding = await scoped('', workspace, async (tx) => {
    const chatwoot = await credentialsFor(tx, workspace, 'chatwoot');
    if (!chatwoot) return null;
    const { rows } = await tx.query<Channel>(
      `select ${channelFields} from channels where integration_id=$1 and archived_at is null`,
      [chatwoot.id],
    );
    return { ...chatwoot, channels: rows };
  });
  const received = Buffer.from(signature.slice(7), 'hex');
  if (
    !binding?.secrets.some((secret) =>
      timingSafeEqual(
        received,
        createHmac('sha256', secret)
          .update(timestamp + '.')
          .update(raw)
          .digest(),
      ),
    )
  )
    throw new ClientError(401, 'unverified');

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch {
    throw new ClientError(400, 'invalid');
  }
  const event = z.discriminatedUnion('event', [messageEvent, typingEvent]).parse(parsed);
  const typing = 'user' in event;
  const from = typing ? event.conversation.account : event.account;
  const channel = binding.channels.find(
    ({ external_id }) => external_id === String(event.conversation.inbox_id),
  );
  if (
    String(from.id) !== binding.external_id ||
    !channel ||
    (event.conversation.account && event.conversation.account.id !== from.id) ||
    (!typing && event.inbox.id !== event.conversation.inbox_id)
  ) {
    throw new ClientError(403, 'denied');
  }
  // Nothing is kept about typing except when it ends, so a repeat does no harm.
  if (typing) {
    if (!event.user.type)
      await scoped('', workspace, (tx) =>
        noteTyping(tx, channel, event.conversation.id, event.event === 'conversation_typing_on'),
      );
    return { status: 'received' };
  }

  const delivery = request.headers.get('x-chatwoot-delivery');
  const deliveryId = delivery === null ? null : uuid.parse(delivery);
  // The delivery header is unsigned, so replays are recognised by what was signed. A reply can be refused twice in
  // the same words, so a status report also counts its signing time.
  const fingerprint = createHash('sha256')
    .update(event.event === 'message_updated' ? `${timestamp}.` : '')
    .update(raw)
    .digest('hex');
  return scoped('', workspace, async (tx) => {
    const persisted = await tx.query(
      `insert into chatwoot_events (
        workspace_id,body_sha256,delivery_id,account_id,inbox_id,conversation_id,message_id,
        event_name,message_type,private_note,status,source_created_at,received_at
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,clock_timestamp()-make_interval(secs=>$13))
      on conflict do nothing returning message_id`,
      [
        workspace,
        fingerprint,
        deliveryId,
        event.account.id,
        event.inbox.id,
        event.conversation.id,
        event.id,
        event.event,
        event.message_type,
        event.private,
        event.status ?? null,
        event.created_at,
        // Waiting for a database connection is part of the delay a person notices.
        (performance.now() - began) / 1000,
      ],
    );
    if (!persisted.rows.length) return { status: 'duplicate' };
    const { id, meta, additional_attributes: more } = event.conversation;
    const chat = { id, contact: meta?.sender ?? null, page: more?.referer };
    await applyMessage(tx, workspace, channel, chat, event);
    return { status: 'received' };
  });
}
