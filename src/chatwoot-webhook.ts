import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { chatwootMessageEvents } from './chatwoot';
import { scoped } from './db';
import { ClientError, uuid } from './http';

const providerId = z.number().int().positive();
const account = z.object({ id: providerId });
const envelope = z.object({ account });
const messageEvent = envelope.extend({
  event: z.enum(chatwootMessageEvents),
  id: providerId,
  inbox: z.object({ id: providerId }),
  conversation: z.object({ id: providerId, inbox_id: providerId, account }),
  message_type: z.enum(['incoming', 'outgoing', 'activity', 'template']),
  private: z.boolean(),
  status: z.enum(['sent', 'delivered', 'read', 'failed']).nullish(),
  created_at: z.iso.datetime({ offset: true }),
});
const bindings = z
  .array(
    z
      .object({
        workspace: uuid.transform((value) => value.toLowerCase()),
        account: providerId,
        inboxes: z.array(providerId).min(1),
        secret: z.string().regex(/^[a-zA-Z0-9_-]{24,256}$/),
      })
      .strict(),
  )
  .min(1);

function configuredBindings() {
  const configuration = process.env.CHATWOOT_WEBHOOK_BINDINGS;
  if (!configuration) throw new ClientError(404, 'missing');
  try {
    const value = bindings.parse(JSON.parse(configuration));
    for (const key of ['workspace', 'account', 'secret'] as const) {
      if (new Set(value.map((binding) => binding[key])).size !== value.length) {
        throw new Error('Ambiguous Chatwoot binding');
      }
    }
    return value;
  } catch {
    throw new ClientError(503, 'unavailable');
  }
}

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

export async function receiveChatwoot(request: Request) {
  const configuration = configuredBindings();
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
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch {
    throw new ClientError(400, 'invalid');
  }
  const candidate = envelope.safeParse(parsed);
  const binding = candidate.success
    ? configuration.find((item) => item.account === candidate.data.account.id)
    : undefined;
  if (!binding) throw new ClientError(401, 'unverified');

  const expected = createHmac('sha256', binding.secret)
    .update(timestamp + '.')
    .update(raw)
    .digest();
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'))) {
    throw new ClientError(401, 'unverified');
  }
  const event = messageEvent.parse(parsed);
  if (
    !binding.inboxes.includes(event.inbox.id) ||
    event.conversation.inbox_id !== event.inbox.id ||
    event.conversation.account.id !== binding.account
  ) {
    throw new ClientError(403, 'denied');
  }

  const delivery = request.headers.get('x-chatwoot-delivery');
  const deliveryId = delivery === null ? null : uuid.parse(delivery);
  // The delivery header is unsigned. Use the signed payload for replay detection.
  const fingerprint = createHash('sha256').update(raw).digest('hex');
  return scoped('', binding.workspace, async (tx) => {
    const workspace = await tx.query('select id from workspaces where id=$1', [binding.workspace]);
    if (!workspace.rows.length) throw new ClientError(403, 'denied');
    const persisted = await tx.query(
      `insert into chatwoot_events (
        workspace_id,body_sha256,delivery_id,account_id,inbox_id,conversation_id,message_id,
        event_name,message_type,private_note,status,source_created_at
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      on conflict do nothing returning message_id`,
      [
        binding.workspace,
        fingerprint,
        deliveryId,
        binding.account,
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
