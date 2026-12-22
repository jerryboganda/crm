import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { chatwootMessageEvents } from './chatwoot.ts';
import { scoped } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { credentialsFor } from './integrations.ts';

const providerId = z.number().int().positive();
const account = z.object({ id: providerId });
const messageEvent = z.object({
  account,
  event: z.enum(chatwootMessageEvents),
  id: providerId,
  inbox: z.object({ id: providerId }),
  conversation: z.object({ id: providerId, inbox_id: providerId, account }),
  message_type: z.enum(['incoming', 'outgoing', 'activity', 'template']),
  private: z.boolean(),
  status: z.enum(['sent', 'delivered', 'read', 'failed']).nullish(),
  created_at: z.iso.datetime({ offset: true }),
});
async function signedBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new ClientError(400, 'invalid');
  // shortcut: reject bodies over 2 MiB, revisit the limit before enabling larger channel payloads.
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

export async function receiveChatwoot(workspace: string, request: Request) {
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
    const { rows } = await tx.query<{ external_id: string }>(
      'select external_id from channels where integration_id=$1 and archived_at is null',
      [chatwoot.id],
    );
    return { ...chatwoot, inboxes: rows.map(({ external_id }) => external_id) };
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
  const event = messageEvent.parse(parsed);
  if (
    String(event.account.id) !== binding.external_id ||
    !binding.inboxes.includes(String(event.inbox.id)) ||
    event.conversation.inbox_id !== event.inbox.id ||
    event.conversation.account.id !== event.account.id
  ) {
    throw new ClientError(403, 'denied');
  }

  const delivery = request.headers.get('x-chatwoot-delivery');
  const deliveryId = delivery === null ? null : uuid.parse(delivery);
  // The delivery header is unsigned. Use the signed payload for replay detection.
  const fingerprint = createHash('sha256').update(raw).digest('hex');
  return scoped('', workspace, async (tx) => {
    const persisted = await tx.query(
      `insert into chatwoot_events (
        workspace_id,body_sha256,delivery_id,account_id,inbox_id,conversation_id,message_id,
        event_name,message_type,private_note,status,source_created_at
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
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
      ],
    );
    return { status: persisted.rows.length ? 'received' : 'duplicate' };
  });
}
