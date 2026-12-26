import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  audit,
  can,
  inMoneyScope,
  membership,
  readsInbox,
  requireConversation,
  worksInbox,
} from './access.ts';
import { refusalOf, type Variant } from './channel-files.ts';
import type { ChannelKind } from './channels.ts';
import { Chatwoot } from './chatwoot.ts';
import { chatwootPublic, chatwootServer } from './config.ts';
import { database, scoped, type Transaction } from './db.ts';
import { readLetter } from './email.ts';
import { ClientError, uuid } from './http.ts';
import { credentialsFor } from './integrations.ts';
import { enqueue, type Job } from './jobs.ts';
import { limit } from './limits.ts';
import { maximumFile, mediaType, variantOf } from './media.ts';
import { objectStore } from './object-store.ts';
import { download, TooLarge } from './outbound.ts';
import { uploadBytes } from './uploads.ts';
import { pictureKey } from './knowledge.ts';
import { pictureNow } from './library.ts';
import { assertRoom } from './platform/usage.ts';
import { seen } from './views.ts';

const lifetime = 90;
const fields = 'id,conversation_id,name,media_type,byte_count,created_at';

type Attachment = {
  id: string;
  conversation_id: string;
  name: string;
  media_type: string;
  byte_count: number;
  created_at: string;
};

async function inboxMember(tx: Transaction, actor: string, workspace: string) {
  const member = await membership(tx, workspace, actor);
  if (!worksInbox(member.role)) throw new ClientError(403, 'denied');
  return member;
}

async function access(tx: Transaction, actor: string, workspace: string, conversation: string) {
  await inboxMember(tx, actor, workspace);
  await requireConversation(tx, conversation);
}

/** The app the customer uses. Instagram through a Page takes what Instagram takes, not what Messenger does. */
const channelOf = async (tx: Transaction, conversation: string) =>
  (
    await tx.query<{ kind: ChannelKind }>(
      `select coalesce(c.surface,h.kind) kind from conversations c join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
       where c.id=$1`,
      [conversation],
    )
  ).rows[0]?.kind ?? null;

export async function listAttachments(actor: string, workspace: string, conversation: string) {
  uuid.parse(workspace);
  uuid.parse(conversation);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      await access(tx, actor, workspace, conversation);
      const kind = await channelOf(tx, conversation);
      const { rows } = await tx.query<Attachment & { variant: Variant | null; sendable: boolean }>(
        `select ${fields},variant,message_id is null and uploaded_by=$3 sendable from attachments where workspace_id=$1
      and conversation_id=$2 and ready_at is not null order by created_at desc,id desc limit 100`,
        [workspace, conversation, actor],
      );
      return rows.map(({ variant, sendable, ...file }) => ({
        ...file,
        sendable: sendable && !refusalOf(kind, { ...file, variant }),
      }));
    },
    'attachment.list',
  );
}

/** Keeps a file with a chat. One meant for a reply is refused here if the chat's channel would refuse it. */
export async function uploadAttachment(
  request: Request,
  actor: string,
  workspace: string,
  conversation: string,
) {
  uuid.parse(workspace);
  uuid.parse(conversation);
  await limit('upload', actor);
  const kind = await scoped(
    actor,
    workspace,
    async (tx) => {
      await access(tx, actor, workspace, conversation);
      await assertRoom(tx, workspace, 'file');
      return channelOf(tx, conversation);
    },
    'attachment.upload',
  );
  let name: string;
  try {
    name = decodeURIComponent(request.headers.get('x-file-name') ?? '')
      .normalize('NFC')
      .trim();
  } catch {
    throw new ClientError(400, 'invalid');
  }
  if (!name || name.length > 120 || /[/\\:\p{C}]/u.test(name)) throw new ClientError(400, 'invalid');
  const bytes = await uploadBytes(request, maximumFile);
  const type = mediaType(bytes, name);
  if (!type) throw new ClientError(415, 'unsupportedFile');
  const variant = variantOf(bytes, type);
  const refused = refusalOf(kind, { media_type: type, byte_count: bytes.byteLength, variant });
  if (refused && request.headers.get('x-reply') === '1') throw new ClientError(415, refused);
  const voice = request.headers.get('x-voice') === '1' && /^(audio|video)\//.test(type);
  const id = crypto.randomUUID();
  await scoped(actor, workspace, async (tx) => {
    await access(tx, actor, workspace, conversation);
    await tx.query(
      `insert into attachments (workspace_id,id,conversation_id,uploaded_by,name,media_type,byte_count,voice,variant)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [workspace, id, conversation, actor, name, type, bytes.byteLength, voice, variant],
    );
  });
  await objectStore().put(`${workspace}/${id}`, bytes, type);
  return scoped(actor, workspace, async (tx) => {
    await access(tx, actor, workspace, conversation);
    const { rows } = await tx.query<Attachment>(
      `update attachments set ready_at=now() where workspace_id=$1
      and id=$2 returning ${fields}`,
      [workspace, id],
    );
    await audit(tx, workspace, actor, 'attachment.uploaded', id);
    return { ...rows[0], sendable: !refused };
  });
}

/** Writes down the copy of an approved picture, which only counts once its bytes are in place. */
async function copyOf(
  tx: Transaction,
  workspace: string,
  conversation: string,
  image: string,
  id: string,
  actor: string | null,
) {
  const found = await pictureNow(tx, image);
  if (!found) return null;
  const refused = refusalOf(await channelOf(tx, conversation), {
    media_type: found.type,
    byte_count: found.bytes,
  });
  if (refused) throw new ClientError(415, refused);
  await assertRoom(tx, workspace, 'file');
  const shown = found.products.map(({ name }) => name).join(' + ');
  const name = `${shown
    .replace(/[/\\:\p{C}]+/gu, ' ')
    .trim()
    .slice(0, 100)}.${found.type === 'image/png' ? 'png' : 'jpg'}`;
  await tx.query(
    `insert into attachments (workspace_id,id,conversation_id,uploaded_by,name,media_type,byte_count,image_id)
     values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [workspace, id, conversation, actor, name, found.type, found.bytes, image],
  );
  return found;
}

/** The same for the agent, which sends it with its answer. Nothing when that version no longer counts. */
export async function chatPicture(workspace: string, conversation: string, image: string) {
  const id = crypto.randomUUID();
  const picture = await scoped('', workspace, (tx) => copyOf(tx, workspace, conversation, image, id, null));
  if (!picture) return null;
  const bytes = await objectStore().get(pictureKey(workspace, picture.file), picture.bytes);
  await objectStore().put(`${workspace}/${id}`, bytes, picture.type);
  await scoped('', workspace, (tx) => tx.query('update attachments set ready_at=now() where id=$1', [id]));
  return { id, media_type: picture.type, byte_count: picture.bytes, caption: picture.caption };
}

/** Puts a copy of an approved picture with a chat, ready for this person's next reply. */
export async function attachImage(actor: string, workspace: string, conversation: string, image: string) {
  uuid.parse(workspace);
  uuid.parse(conversation);
  uuid.parse(image);
  await limit('upload', actor);
  const id = crypto.randomUUID();
  const picture = await scoped(
    actor,
    workspace,
    async (tx) => {
      await access(tx, actor, workspace, conversation);
      const found = await copyOf(tx, workspace, conversation, image, id, actor);
      if (!found) throw new ClientError(409, 'imageOver');
      return found;
    },
    'attachment.upload',
  );
  const bytes = await objectStore().get(pictureKey(workspace, picture.file), picture.bytes);
  await objectStore().put(`${workspace}/${id}`, bytes, picture.type);
  return scoped(actor, workspace, async (tx) => {
    await access(tx, actor, workspace, conversation);
    const { rows } = await tx.query<Attachment>(
      `update attachments set ready_at=now() where workspace_id=$1 and id=$2 returning ${fields}`,
      [workspace, id],
    );
    await audit(tx, workspace, actor, 'attachment.uploaded', id);
    return { ...rows[0], sendable: true, caption: picture.caption };
  });
}
/** A screenshot of a payment is for whoever checks payments, though they may not read the chat it came from. */
const shows = async (tx: Transaction, id: string) =>
  !!(
    await tx.query(
      `select 1 from payment_claims k join attachments f on (f.workspace_id,f.id)=(k.workspace_id,k.attachment_id)
         join conversations c on (c.workspace_id,c.id)=(f.workspace_id,f.conversation_id)
       where k.attachment_id=$1 and ${inMoneyScope('c')} limit 1`,
      [id],
    )
  ).rows.length;

async function visible(tx: Transaction, actor: string, workspace: string, id: string) {
  const member = await membership(tx, workspace, actor);
  const proof = can(member, 'verify_payments') && (await shows(tx, id));
  if (!proof && !readsInbox(member.role)) throw new ClientError(403, 'denied');
  const { rows } = await tx.query<Attachment>(
    `select ${fields} from attachments where workspace_id=$1
    and id=$2 and ready_at is not null`,
    [workspace, id],
  );
  if (!rows[0]) throw new ClientError(404, 'missing', { subject: id });
  if (!proof) await requireConversation(tx, rows[0].conversation_id);
  return rows[0];
}

async function sign(actor: string, workspace: string, id: string, expires: number) {
  const { secret } = await database();
  return createHmac('sha256', secret)
    .update(JSON.stringify(['attachment-download-v1', actor, workspace, id, expires]))
    .digest('hex');
}

export async function grantDownload(actor: string, workspace: string, id: string) {
  uuid.parse(workspace);
  uuid.parse(id);
  await scoped(actor, workspace, (tx) => visible(tx, actor, workspace, id), 'attachment.download');
  const expires = Math.floor(Date.now() / 1000) + lifetime;
  return { token: `${expires}.${await sign(actor, workspace, id, expires)}` };
}

export async function downloadAttachment(actor: string, workspace: string, id: string, token: string) {
  uuid.parse(workspace);
  uuid.parse(id);
  const parsed = /^(\d{10})\.([a-f0-9]{64})$/.exec(token);
  const now = Math.floor(Date.now() / 1000);
  const expires = parsed ? Number(parsed[1]) : 0;
  if (
    !parsed ||
    expires <= now ||
    expires > now + lifetime ||
    !timingSafeEqual(
      Buffer.from(parsed[2], 'hex'),
      Buffer.from(await sign(actor, workspace, id, expires), 'hex'),
    )
  )
    throw new ClientError(403, 'downloadExpired');
  const meta = await scoped(
    actor,
    workspace,
    async (tx) => {
      const row = await visible(tx, actor, workspace, id);
      await audit(tx, workspace, actor, 'attachment.download_authorized', id);
      await seen(tx, workspace, actor, 'file', id);
      return row;
    },
    'attachment.download',
  );
  const bytes = await objectStore().get(`${workspace}/${id}`, meta.byte_count);
  const encoded = encodeURIComponent(meta.name).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16)}`,
  );
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(meta.byte_count),
      'Content-Disposition': `attachment; filename*=UTF-8''${encoded}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

const playable = /^(image\/(png|jpeg|gif|webp)|(audio|video)\/[a-z0-9]+)$/;

/** Shows a picture or plays sound inside the chat. Any other type can only be downloaded. */
export async function viewAttachment(actor: string, workspace: string, id: string, range: string | null) {
  uuid.parse(workspace);
  uuid.parse(id);
  const meta = await scoped(
    actor,
    workspace,
    async (tx) => {
      const row = await visible(tx, actor, workspace, id);
      await seen(tx, workspace, actor, 'file', id);
      return row;
    },
    'attachment.view',
  );
  if (!playable.test(meta.media_type)) throw new ClientError(415, 'unsupportedFile');
  const size = meta.byte_count;
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range ?? '');
  const last = asked?.[1] ? (asked[2] ? Math.min(Number(asked[2]), size - 1) : size - 1) : size - 1;
  const first = asked ? (asked[1] ? Number(asked[1]) : Math.max(0, size - Number(asked[2]))) : 0;
  const headers = {
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=300',
    'Content-Disposition': 'inline',
    'Content-Type': meta.media_type,
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
  };
  if (first > last)
    return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
  const bytes = await objectStore().get(`${workspace}/${id}`, size);
  return new Response(new Uint8Array(bytes.subarray(first, last + 1)), {
    status: asked ? 206 : 200,
    headers: {
      ...headers,
      'Content-Length': String(last - first + 1),
      ...(asked && { 'Content-Range': `bytes ${first}-${last}/${size}` }),
    },
  });
}

/** Copies a file a customer sent into private storage. The address is read again at each try because it can expire. */
export async function fetchFile({ workspace_id: workspace, subject: id, attempts }: Job) {
  const file = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ name: string; part: string; message: string; chat: string }>(
      `select f.name,f.external_id::text part,m.external_id::text message,c.external_id::text chat from attachments f
         join messages m on (m.workspace_id,m.id)=(f.workspace_id,f.message_id)
         join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
       where f.id=$1 and f.ready_at is null and f.failure is null and f.external_id is not null`,
      [id],
    );
    return rows[0] && { ...rows[0], api: await credentialsFor(tx, workspace, 'chatwoot', 'api') };
  });
  if (!file) return;
  const give = (failure: string) =>
    scoped('', workspace, (tx) => tx.query('update attachments set failure=$2 where id=$1', [id, failure]));
  if (!file.api?.secrets[0]) return void (await give('fileUnavailable'));
  try {
    const server = chatwootServer();
    const page = await new Chatwoot(server).messagePage(
      Number(file.api.external_id),
      file.api.secrets[0],
      Number(file.chat),
      Number(file.message) + 1,
    );
    const found = page.find((message) => message.id === Number(file.message));
    const part = found?.attachments?.find((entry) => entry.id === Number(file.part));
    // A picture that stood between the words of an email is counted from -1 down.
    const address =
      part?.data_url ||
      part?.external_url ||
      (found && Number(file.part) < 0 && readLetter(found)?.pictures[-1 - Number(file.part)]);
    if (!address) return void (await give('fileUnavailable'));
    const bytes = await download(address, {
      trusted: server,
      known: chatwootPublic(),
      maximum: maximumFile,
    });
    if (!bytes.byteLength) return void (await give('fileUnavailable'));
    const type = mediaType(bytes, file.name) ?? 'application/octet-stream';
    await objectStore()
      .put(`${workspace}/${id}`, bytes, type)
      .catch((error) => {
        // A try that stopped after storing the file left this same object behind.
        if (!['EEXIST', 'PreconditionFailed'].includes(error.code ?? error.name)) throw error;
      });
    await scoped('', workspace, (tx) =>
      tx.query('update attachments set media_type=$2,byte_count=$3,ready_at=now() where id=$1', [
        id,
        type,
        bytes.byteLength,
      ]),
    );
  } catch (error) {
    if (error instanceof TooLarge) return void (await give('fileTooLarge'));
    if (attempts >= 6) return void (await give('fileUnavailable'));
    throw error;
  }
}

/** Starts a failed copy again at a person's request. */
export async function refetchFile(tx: Transaction, workspace: string, id: string) {
  const { rows } = await tx.query<{ conversation_id: string }>(
    `update attachments set failure=null where id=$1 and failure='fileUnavailable' and ready_at is null
     returning conversation_id`,
    [id],
  );
  if (!rows[0]) throw new ClientError(404, 'missing', { subject: id });
  await requireConversation(tx, rows[0].conversation_id);
  await enqueue(tx, workspace, 'file.fetch', id);
}
