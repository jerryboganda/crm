import { createHmac, timingSafeEqual } from 'node:crypto';
import { audit, membership, requireConversation } from './access.ts';
import { database, scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { limit } from './limits.ts';
import { objectStore } from './object-store.ts';

const maximum = 4 * 1024 * 1024;
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pngEnd = Buffer.from([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);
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
  if (member.role === 'finance') throw new ClientError(403, 'denied');
  return member;
}

async function access(tx: Transaction, actor: string, workspace: string, conversation: string) {
  await inboxMember(tx, actor, workspace);
  await requireConversation(tx, conversation);
}

function format(bytes: Buffer, name: string) {
  if (/\.png$/i.test(name) && bytes.subarray(0, 8).equals(png) && bytes.subarray(-12).equals(pngEnd))
    return 'image/png';
  if (
    /\.jpe?g$/i.test(name) &&
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255 &&
    bytes.at(-2) === 255 &&
    bytes.at(-1) === 217
  )
    return 'image/jpeg';
  if (
    /\.pdf$/i.test(name) &&
    /^%PDF-[12]\.\d/.test(bytes.subarray(0, 8).toString('ascii')) &&
    /%%EOF\s*$/.test(bytes.subarray(-1024).toString('ascii'))
  )
    return 'application/pdf';
  throw new ClientError(415, 'unsupportedFile');
}

async function uploadBytes(request: Request) {
  if (Number(request.headers.get('content-length')) > maximum) throw new ClientError(413, 'fileTooLarge');
  const stream = request.body?.getReader();
  if (!stream) throw new ClientError(400, 'invalid');
  let length = 0;
  const buffers = [];
  try {
    for (;;) {
      const chunk = await stream.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > maximum) {
        await stream.cancel();
        throw new ClientError(413, 'fileTooLarge');
      }
      buffers.push(chunk.value);
    }
  } finally {
    stream.releaseLock();
  }
  return Buffer.concat(buffers, length);
}

export async function listAttachments(actor: string, workspace: string, conversation: string) {
  uuid.parse(workspace);
  uuid.parse(conversation);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      await access(tx, actor, workspace, conversation);
      return (
        await tx.query<Attachment>(
          `select ${fields} from attachments where workspace_id=$1
      and conversation_id=$2 and ready_at is not null order by created_at desc,id desc limit 100`,
          [workspace, conversation],
        )
      ).rows;
    },
    'attachment.list',
  );
}

export async function uploadAttachment(
  request: Request,
  actor: string,
  workspace: string,
  conversation: string,
) {
  uuid.parse(workspace);
  uuid.parse(conversation);
  await limit('upload', actor);
  await scoped(actor, workspace, (tx) => access(tx, actor, workspace, conversation), 'attachment.upload');
  let name: string;
  try {
    name = decodeURIComponent(request.headers.get('x-file-name') ?? '')
      .normalize('NFC')
      .trim();
  } catch {
    throw new ClientError(400, 'invalid');
  }
  if (!name || name.length > 120 || /[/\\:\p{C}]/u.test(name)) throw new ClientError(400, 'invalid');
  const bytes = await uploadBytes(request);
  const mediaType = format(bytes, name);
  const id = crypto.randomUUID();
  await scoped(actor, workspace, async (tx) => {
    await access(tx, actor, workspace, conversation);
    await tx.query(
      `insert into attachments (workspace_id,id,conversation_id,uploaded_by,name,media_type,byte_count)
      values ($1,$2,$3,$4,$5,$6,$7)`,
      [workspace, id, conversation, actor, name, mediaType, bytes.byteLength],
    );
  });
  await objectStore().put(`${workspace}/${id}`, bytes, mediaType);
  return scoped(actor, workspace, async (tx) => {
    await access(tx, actor, workspace, conversation);
    const { rows } = await tx.query<Attachment>(
      `update attachments set ready_at=now() where workspace_id=$1
      and id=$2 returning ${fields}`,
      [workspace, id],
    );
    await audit(tx, workspace, actor, 'attachment.uploaded', id);
    return rows[0];
  });
}

async function visible(tx: Transaction, actor: string, workspace: string, id: string) {
  await inboxMember(tx, actor, workspace);
  const { rows } = await tx.query<Attachment>(
    `select ${fields} from attachments where workspace_id=$1
    and id=$2 and ready_at is not null`,
    [workspace, id],
  );
  if (!rows[0]) throw new ClientError(404, 'missing', { subject: id });
  await requireConversation(tx, rows[0].conversation_id);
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
