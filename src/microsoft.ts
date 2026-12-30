import { createHash } from 'node:crypto';
import { z } from 'zod';
import { audit } from './access.ts';
import { accountOf, channelIdOf, recordNew, requireOwner } from './channel-account.ts';
import { Chatwoot, ChatwootError } from './chatwoot.ts';
import { chatwootServer } from './config.ts';
import { scoped, type Transaction } from './db.ts';
import { readHtml } from './email-text.ts';
import { ClientError } from './http.ts';
import type { Job } from './jobs.ts';
import { assertRoom } from './platform/usage.ts';
import { digestOf, newToken } from './tokens.ts';
import { open, seal } from './vault.ts';

const loginUrl = () => process.env.CRM_MICROSOFT_LOGIN_URL ?? 'https://login.microsoftonline.com';
const graphUrl = () => process.env.CRM_GRAPH_URL ?? 'https://graph.microsoft.com/v1.0';
export const redirectPath = '/api/microsoft/callback';
const scopes = 'offline_access User.Read Mail.ReadWrite Mail.Send Mail.ReadWrite.Shared Mail.Send.Shared';
/** A sign-in that takes longer than this starts again. */
const signInMinutes = 15;
/** Graph takes a file up to this size in one request, and larger ones in pieces. */
const wholeFile = 3 * 1024 * 1024;
const piece = 4 * 1024 * 1024;
/** More than this stays in the mailbox, because the message server would refuse the letter whole. */
const mostBytes = 25 * 1024 * 1024;
const everySeconds = 60;

export const mailConnect = z.object({
  action: z.literal('connect-microsoft'),
  name: z.string().trim().min(1).max(80),
  mailbox: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  /** The directory (tenant) ID or domain of the company at Microsoft. */
  tenant: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9.-]{3,100}$/),
  clientId: z.uuid(),
  clientSecret: z.string().trim().min(8).max(300),
});

export class GraphError extends Error {
  status: number;
  constructor(status: number) {
    super(`Microsoft answered ${status}`);
    this.status = status;
  }
  get refused() {
    return this.status >= 400 && this.status < 500 && this.status !== 408 && this.status !== 429;
  }
}

type Account = {
  id: string;
  mailbox: string;
  tenant: string;
  client_id: string;
  client_secret: string;
  refresh_token: string | null;
  delta: string | null;
  since: Date;
  problem: string | null;
};
const fields = 'id,mailbox,tenant,client_id,client_secret,refresh_token,delta,since,problem';
const seals = (workspace: string, id: string, what: string) => `mail:${workspace}:${id}:${what}`;

const tokenAnswer = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.coerce.number().positive(),
});
async function askForToken(tenant: string, form: Record<string, string>) {
  const response = await fetch(`${loginUrl()}/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: 'POST',
    body: new URLSearchParams({ scope: scopes, ...form }),
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new GraphError(response.status);
  return tokenAnswer.parse(await response.json());
}

/** An access key lasts about an hour. It is kept in memory only, and asked for again with the refresh key. */
const held = new Map<string, { key: string; until: number }>();
async function accessKey(workspace: string, account: Account) {
  const known = held.get(account.id);
  if (known && known.until > Date.now() + 60_000) return known.key;
  if (!account.refresh_token) throw new GraphError(401);
  let answer;
  try {
    answer = await askForToken(account.tenant, {
      grant_type: 'refresh_token',
      client_id: account.client_id,
      client_secret: await open(seals(workspace, account.id, 'secret'), account.client_secret),
      refresh_token: await open(seals(workspace, account.id, 'refresh'), account.refresh_token),
    });
  } catch (error) {
    // Somebody took the permission away, or the client secret ran out. Trying again cannot help.
    if (!(error instanceof GraphError && error.refused)) throw error;
    await stop(workspace, account.id, 'signIn');
    throw new GraphError(401);
  }
  if (answer.refresh_token) {
    const sealed = await seal(seals(workspace, account.id, 'refresh'), answer.refresh_token);
    await scoped('', workspace, (tx) =>
      tx.query('update mail_accounts set refresh_token=$2 where id=$1', [account.id, sealed]),
    );
  }
  held.set(account.id, { key: answer.access_token, until: Date.now() + answer.expires_in * 1000 });
  return answer.access_token;
}

/** Shows the line as needing a person, who signs in again or gives the account its rights back. */
const stop = (workspace: string, id: string, problem: 'signIn' | 'access') =>
  scoped('', workspace, async (tx) => {
    held.delete(id);
    await tx.query('update mail_accounts set problem=$2 where id=$1', [id, problem]);
    await tx.query(
      "update channels set state='attention' where id=(select channel_id from mail_accounts where id=$1)",
      [id],
    );
  });

async function graph<T>(
  key: string,
  shape: z.ZodType<T>,
  path: string,
  { method, body }: { method?: 'PATCH' | 'POST'; body?: object } = {},
) {
  // A page address from Microsoft comes whole, and only Microsoft's own are followed.
  const url = path.startsWith('http') ? path : `${graphUrl()}${path}`;
  if (new URL(url).origin !== new URL(graphUrl()).origin) throw new GraphError(400);
  const response = await fetch(url, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: {
      authorization: `Bearer ${key}`,
      // Keeps a letter's id the same after it moves from Drafts to Sent.
      prefer: 'IdType="ImmutableId"',
      ...(body && { 'content-type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new GraphError(response.status);
  const text = await response.text();
  return shape.parse(text ? JSON.parse(text) : {});
}
const nothing = z.unknown();
const home = (mailbox: string) => `/users/${encodeURIComponent(mailbox)}`;

/** The first step: writes down what was typed and gives the address of Microsoft's sign-in page. */
export async function startMicrosoft(
  actor: string,
  workspace: string,
  action: z.infer<typeof mailConnect>,
  from: string,
) {
  const id = crypto.randomUUID();
  const state = newToken();
  const verifier = newToken();
  await scoped(actor, workspace, async (tx) => {
    await requireOwner(tx, workspace, actor);
    await accountOf(tx, workspace);
    const { rows } = await tx.query(
      'select 1 from mail_accounts where mailbox=$1 and channel_id is not null',
      [action.mailbox],
    );
    if (!rows.length) await assertRoom(tx, workspace, 'channel');
    await tx.query('delete from mail_accounts where channel_id is null and state_until<now()');
    await tx.query(
      `insert into mail_accounts (workspace_id,id,name,mailbox,tenant,client_id,client_secret,verifier,
         state_digest,state_until,asked_by,asked_from)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,now()+make_interval(mins=>$10),$11,$12)`,
      [
        workspace,
        id,
        action.name,
        action.mailbox,
        action.tenant,
        action.clientId,
        await seal(seals(workspace, id, 'secret'), action.clientSecret),
        await seal(seals(workspace, id, 'verifier'), verifier),
        digestOf(state),
        signInMinutes,
        actor,
        from,
      ],
    );
  });
  const query = new URLSearchParams({
    client_id: action.clientId,
    response_type: 'code',
    redirect_uri: `${from}${redirectPath}`,
    response_mode: 'query',
    scope: scopes,
    state: `${workspace}.${state}`,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
    login_hint: action.mailbox,
  });
  return `${loginUrl()}/${encodeURIComponent(action.tenant)}/oauth2/v2.0/authorize?${query}`;
}

export type SignInEnd = 'connected' | 'refused' | 'noAccess' | 'expired' | 'full';
/** The second step, when Microsoft sends the person back. */
export async function finishMicrosoft(actor: string, state: string, code: string): Promise<SignInEnd> {
  const [workspace, token] = state.split('.');
  if (!z.uuid().safeParse(workspace).success || !/^[0-9a-f]{64}$/.test(token ?? '')) return 'expired';
  const pending = await scoped(actor, workspace, async (tx) => {
    await requireOwner(tx, workspace, actor);
    const { rows } = await tx.query<Account & { name: string; verifier: string; asked_from: string }>(
      `update mail_accounts set state_digest=null where state_digest=$1 and asked_by=$2 and state_until>now()
       returning ${fields},name,verifier,asked_from`,
      [digestOf(token), actor],
    );
    return rows[0];
  });
  if (!pending) return 'expired';
  if (!code) return 'refused';
  const drop = () =>
    scoped(actor, workspace, (tx) => tx.query('delete from mail_accounts where id=$1', [pending.id]));
  const secret = await open(seals(workspace, pending.id, 'secret'), pending.client_secret);
  let answer;
  try {
    answer = await askForToken(pending.tenant, {
      grant_type: 'authorization_code',
      client_id: pending.client_id,
      client_secret: secret,
      code,
      redirect_uri: `${pending.asked_from}${redirectPath}`,
      code_verifier: await open(seals(workspace, pending.id, 'verifier'), pending.verifier),
    });
    if (!answer.refresh_token) throw new GraphError(400);
    // Proves that the person who signed in may read this mailbox, before anything is kept.
    await graph(answer.access_token, nothing, `${home(pending.mailbox)}/mailFolders/inbox?$select=id`);
  } catch (error) {
    await drop();
    if (error instanceof GraphError)
      return error.status === 403 || error.status === 404 ? 'noAccess' : 'refused';
    throw error;
  }
  const refresh = answer.refresh_token!;
  const target = await scoped(actor, workspace, async (tx) => {
    const { rows } = await tx.query<{ id: string; channel_id: string }>(
      'select id,channel_id from mail_accounts where mailbox=$1 and channel_id is not null',
      [pending.mailbox],
    );
    return { ...(await accountOf(tx, workspace)), known: rows[0] };
  });
  if (target.known) {
    // Signing in again gives the line its new keys and keeps its chats and where reading had got to.
    const id = target.known.id;
    held.delete(id);
    const [sealedSecret, sealedRefresh] = await Promise.all([
      seal(seals(workspace, id, 'secret'), secret),
      seal(seals(workspace, id, 'refresh'), refresh),
    ]);
    await scoped(actor, workspace, async (tx) => {
      await tx.query(
        `update mail_accounts set tenant=$2,client_id=$3,client_secret=$4,refresh_token=$5,problem=null where id=$1`,
        [id, pending.tenant, pending.client_id, sealedSecret, sealedRefresh],
      );
      await tx.query("update channels set state='connected' where id=$1", [target.known.channel_id]);
      await tx.query('delete from mail_accounts where id=$1', [pending.id]);
      await audit(tx, workspace, actor, 'channel.renewed', target.known.channel_id);
    });
    return 'connected';
  }
  const server = new Chatwoot(chatwootServer());
  const inbox = await server.createInbox(target.account, target.token, pending.name, {
    type: 'api',
    additional_attributes: { crm_mailbox: pending.mailbox },
  });
  const sealedRefresh = await seal(seals(workspace, pending.id, 'refresh'), refresh);
  const record = scoped(actor, workspace, async (tx) => {
    const over = await recordNew(tx, workspace, target.integration, inbox, 'channel');
    if (over) {
      await tx.query('delete from mail_accounts where id=$1', [pending.id]);
      return 'full';
    }
    const channel = await channelIdOf(tx, target.integration, inbox.id);
    await tx.query(
      `update mail_accounts set channel_id=$2,refresh_token=$3,verifier=null,state_until=null,since=now()
       where id=$1`,
      [pending.id, channel, sealedRefresh],
    );
    await audit(tx, workspace, actor, 'channel.connected', String(inbox.id));
    return 'connected';
  });
  return record.catch(async (error) => {
    // Left behind, the inbox would later show up as a mailbox that reads nothing and sends nothing.
    await server.deleteInbox(target.account, target.token, inbox.id).catch(() => {});
    throw error;
  });
}

let nextRound = 0;
/** Asks each mailbox to be read again. */
export async function scheduleMail(clock = Date.now()) {
  if (clock < nextRound) return;
  nextRound = clock + everySeconds * 1000;
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ workspace_id: string; id: string }>('select workspace_id,id from mail_accounts_due()'),
  );
  for (const { workspace_id, id } of rows)
    await scoped('', workspace_id, (tx) =>
      tx.query(
        `insert into jobs (workspace_id,kind,subject) values ($1,'mail.fetch',$2)
         on conflict (workspace_id,kind,subject) do update
           set run_at=now(),attempts=0,failed_at=null,last_error=null,id=gen_random_uuid()
           where jobs.failed_at<now()-interval '5 minutes'`,
        [workspace_id, id],
      ),
    );
}

type Line = Account & { channel_id: string; inbox: number; account: number; token: string };
async function lineOf(tx: Transaction, workspace: string, id: string) {
  const { rows } = await tx.query<Account & { channel_id: string; external_id: string }>(
    `select ${fields
      .split(',')
      .map((field) => `a.${field}`)
      .join(',')},a.channel_id,h.external_id
     from mail_accounts a join channels h on (h.workspace_id,h.id)=(a.workspace_id,a.channel_id)
     where a.id=$1 and h.archived_at is null and a.problem is null`,
    [id],
  );
  if (!rows[0]) return null;
  const { account, token } = await accountOf(tx, workspace);
  return { ...rows[0], inbox: Number(rows[0].external_id), account, token } as Line;
}

const page = z.object({
  value: z.array(z.looseObject({ id: z.string(), '@removed': z.unknown().optional() })),
  '@odata.nextLink': z.string().optional(),
  '@odata.deltaLink': z.string().optional(),
});

/** Reads what arrived in one mailbox since the last time. */
export async function fetchMail({ workspace_id: workspace, subject: id }: Job) {
  const line = await scoped('', workspace, (tx) => lineOf(tx, workspace, id));
  if (!line) return;
  let key: string;
  try {
    key = await accessKey(workspace, line);
  } catch (error) {
    // The line already shows that somebody has to sign in.
    if (error instanceof GraphError && error.status === 401) return;
    throw error;
  }
  let next =
    line.delta ??
    `${home(line.mailbox)}/mailFolders/inbox/messages/delta?${new URLSearchParams({
      $select: 'id',
      $filter: `receivedDateTime ge ${line.since.toISOString()}`,
      $orderby: 'receivedDateTime desc',
    })}`;
  const found: string[] = [];
  let delta: string | undefined;
  try {
    while (next) {
      const read = await graph(key, page, next);
      found.push(...read.value.filter((one) => !one['@removed']).map((one) => one.id));
      next = read['@odata.nextLink'] ?? '';
      delta = read['@odata.deltaLink'];
    }
    // The newest come first, and each chat should read in the order it happened.
    for (const letter of found.reverse())
      await bringIn(workspace, line, key, letter).catch(async (error) => {
        // A letter that can never be taken in must not hold up every one after it. It stays in the mailbox.
        const never =
          error instanceof z.ZodError ||
          (error instanceof ChatwootError && [400, 413, 422].includes(error.status));
        if (!never) throw error;
        console.error('A letter was left in the mailbox:', error.message);
        await scoped('', workspace, (tx) =>
          tx.query(
            'insert into mail_seen (workspace_id,account_id,letter) values ($1,$2,$3) on conflict do nothing',
            [workspace, line.id, letter],
          ),
        );
      });
  } catch (error) {
    if (error instanceof GraphError && (error.status === 401 || error.status === 403))
      return void (await stop(workspace, line.id, error.status === 401 ? 'signIn' : 'access'));
    // Where reading had got to is too old for Microsoft. It starts again from the day of connecting, and what was
    // already taken in is passed over.
    if (error instanceof GraphError && error.status === 410)
      return void (await scoped('', workspace, (tx) =>
        tx.query('update mail_accounts set delta=null where id=$1', [id]),
      ));
    throw error;
  }
  if (delta)
    await scoped('', workspace, (tx) =>
      tx.query('update mail_accounts set delta=$2 where id=$1', [id, delta]),
    );
}

const person = z.object({
  emailAddress: z.object({ address: z.string().nullish(), name: z.string().nullish() }),
});
const letterShape = z.object({
  isDraft: z.boolean().optional(),
  subject: z.string().nullish(),
  from: person.nullish(),
  toRecipients: z.array(person).nullish(),
  ccRecipients: z.array(person).nullish(),
  body: z.object({ contentType: z.string(), content: z.string() }).nullish(),
  internetMessageId: z.string().nullish(),
  conversationId: z.string(),
  hasAttachments: z.boolean().optional(),
  internetMessageHeaders: z.array(z.object({ name: z.string(), value: z.string() })).nullish(),
});
const attachments = z.object({
  value: z.array(
    z.looseObject({
      '@odata.type': z.string(),
      name: z.string().nullish(),
      contentType: z.string().nullish(),
      contentBytes: z.string().nullish(),
      size: z.number().optional(),
    }),
  ),
});
const bare = (value: string) => value.replace(/[<>\s]/g, '');

async function bringIn(workspace: string, line: Line, key: string, letter: string) {
  const seen = await scoped('', workspace, (tx) =>
    tx.query('select 1 from mail_seen where account_id=$1 and letter=$2', [line.id, letter]),
  );
  if (seen.rows.length) return;
  const at = `${home(line.mailbox)}/messages/${encodeURIComponent(letter)}`;
  let mail;
  try {
    mail = await graph(
      key,
      letterShape,
      `${at}?$select=isDraft,subject,from,toRecipients,ccRecipients,body,internetMessageId,conversationId,hasAttachments,internetMessageHeaders`,
    );
  } catch (error) {
    // Deleted or moved away before it was read.
    if (error instanceof GraphError && error.status === 404) return;
    throw error;
  }
  const note = (tx: Transaction) =>
    tx.query(
      'insert into mail_seen (workspace_id,account_id,letter) values ($1,$2,$3) on conflict do nothing',
      [workspace, line.id, letter],
    );
  const from = mail.from?.emailAddress.address?.toLowerCase();
  const source = mail.internetMessageId ? bare(mail.internetMessageId) : letter;
  // A copy of what the business sent itself, or a letter that was brought in before a crash, adds nothing.
  const known = await scoped('', workspace, (tx) =>
    tx.query(
      `select 1 from messages m join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
       where c.channel_id=$1 and translate(m.source_id,'<>','')=$2 limit 1`,
      [line.channel_id, source],
    ),
  );
  if (mail.isDraft || !from || from === line.mailbox || known.rows.length)
    return void (await scoped('', workspace, note));

  const server = new Chatwoot(chatwootServer());
  const thread = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ chat: string }>(
      'select chat from mail_threads where account_id=$1 and thread=$2',
      [line.id, mail.conversationId],
    );
    return rows[0];
  });
  const chat = thread
    ? Number(thread.chat)
    : (
        await server.openChat(line.account, line.token, line.inbox, {
          email: from,
          name: mail.from?.emailAddress.name?.trim() || from,
        })
      ).chat;
  let left = mostBytes;
  const files: { name: string; type: string; bytes: Uint8Array }[] = [];
  if (mail.hasAttachments)
    for (const file of (await graph(key, attachments, `${at}/attachments`)).value) {
      // A letter carried inside a letter, or a link to a file in the cloud, stays in the mailbox.
      if (file['@odata.type'] !== '#microsoft.graph.fileAttachment' || !file.contentBytes) continue;
      const bytes = Buffer.from(file.contentBytes, 'base64');
      if (bytes.length > left) continue;
      left -= bytes.length;
      files.push({
        name: (file.name ?? 'file').slice(0, 200),
        type: file.contentType ?? 'application/octet-stream',
        bytes,
      });
    }
  const header = (name: string) =>
    mail.internetMessageHeaders?.find((one) => one.name.toLowerCase() === name)?.value;
  const html = mail.body?.contentType.toLowerCase() === 'html' ? mail.body.content : null;
  const plain = html ? readHtml(html, () => false).text : (mail.body?.content ?? '');
  const addresses = (people: z.infer<typeof person>[] | null | undefined) =>
    (people ?? []).map((one) => one.emailAddress.address ?? '').filter(Boolean);
  const auto = header('auto-submitted');
  await server.incomingMessage(line.account, line.token, chat, {
    content: plain.slice(0, 100_000) || mail.subject || '',
    source,
    files,
    email: {
      subject: mail.subject ?? null,
      from: [from],
      to: addresses(mail.toRecipients),
      cc: addresses(mail.ccRecipients),
      in_reply_to: header('in-reply-to') ? bare(header('in-reply-to')!) : null,
      references: header('references')?.split(/\s+/).map(bare).filter(Boolean) ?? null,
      auto_reply: !!auto && auto.toLowerCase() !== 'no',
      text_content: { full: plain.slice(0, 100_000) },
      ...(html && { html_content: { full: html.slice(0, 500_000) } }),
    },
  });
  await scoped('', workspace, async (tx) => {
    await tx.query(
      `insert into mail_threads (workspace_id,account_id,thread,chat,latest) values ($1,$2,$3,$4,$5)
       on conflict (workspace_id,account_id,thread) do update set latest=excluded.latest`,
      [workspace, line.id, mail.conversationId, chat, letter],
    );
    await note(tx);
  });
}

export type Outgoing = {
  html: string;
  cc: string[];
  subject: string | null;
  files: { name: string; type: string; bytes: Uint8Array }[];
};
const draftShape = z.object({
  id: z.string().min(1),
  conversationId: z.string().nullish(),
  internetMessageId: z.string().nullish(),
  body: z.object({ content: z.string() }).nullish(),
});
const recipients = (addresses: string[]) => addresses.map((address) => ({ emailAddress: { address } }));

async function attach(key: string, at: string, file: Outgoing['files'][number]) {
  if (file.bytes.length <= wholeFile)
    return void (await graph(key, nothing, `${at}/attachments`, {
      body: {
        '@odata.type': '#microsoft.graph.fileAttachment',
        name: file.name,
        contentType: file.type,
        contentBytes: Buffer.from(file.bytes).toString('base64'),
      },
    }));
  const { uploadUrl } = await graph(
    key,
    z.object({ uploadUrl: z.string() }),
    `${at}/attachments/createUploadSession`,
    { body: { AttachmentItem: { attachmentType: 'file', name: file.name, size: file.bytes.length } } },
  );
  for (let start = 0; start < file.bytes.length; start += piece) {
    const part = file.bytes.subarray(start, start + piece);
    // The address carries its own permission, so no key goes with it.
    const response = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'content-range': `bytes ${start}-${start + part.length - 1}/${file.bytes.length}` },
      body: new Uint8Array(part),
      redirect: 'error',
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) throw new GraphError(response.status);
  }
}

/** Puts the letter into Drafts, once, and notes which one it is. */
async function draft(
  workspace: string,
  message: string,
  line: Line,
  key: string,
  to: string | null,
  out: Outgoing,
) {
  const last = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ latest: string | null }>(
      `select t.latest from messages m join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
         join mail_threads t on t.account_id=$2 and t.chat::text=c.external_id::text
       where m.id=$1 order by t.latest is null limit 1`,
      [message, line.id],
    );
    return rows[0]?.latest;
  });
  const at = home(line.mailbox);
  let made: z.infer<typeof draftShape>;
  if (last) {
    made = await graph(key, draftShape, `${at}/messages/${encodeURIComponent(last)}/createReply`, {
      method: 'POST',
    });
    // Our words go above the earlier letters that Microsoft put into the draft.
    await graph(key, nothing, `${at}/messages/${encodeURIComponent(made.id)}`, {
      method: 'PATCH',
      body: {
        body: { contentType: 'HTML', content: `${out.html}<br>${made.body?.content ?? ''}` },
        // The newest letter may come from a colleague in copy or from a mail server. The reply goes to the customer.
        ...(to && { toRecipients: recipients([to]) }),
        ccRecipients: recipients(out.cc),
        ...(out.subject && { subject: out.subject }),
      },
    });
  } else {
    if (!to) throw new GraphError(400);
    made = await graph(key, draftShape, `${at}/messages`, {
      body: {
        subject: out.subject ?? '',
        body: { contentType: 'HTML', content: out.html },
        toRecipients: recipients([to]),
        ccRecipients: recipients(out.cc),
      },
    });
  }
  for (const file of out.files) await attach(key, `${at}/messages/${encodeURIComponent(made.id)}`, file);
  await scoped('', workspace, async (tx) => {
    await tx.query('update messages set mail_draft=$2,source_id=coalesce(source_id,$3) where id=$1', [
      message,
      made.id,
      made.internetMessageId ? bare(made.internetMessageId) : null,
    ]);
    // A letter the business began has its own conversation at Microsoft, and the answer must find this chat.
    if (made.conversationId)
      await tx.query(
        `insert into mail_threads (workspace_id,account_id,thread,chat)
         select $1,$2,$3,c.external_id::bigint from messages m
           join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
         where m.id=$4 and c.external_id is not null on conflict do nothing`,
        [workspace, line.id, made.conversationId, message],
      );
  });
  return made.id;
}

/**
 * Sends one reply through the mailbox. A second call for the same message finds the letter already made, and sends it
 * only while it still waits in Drafts, so a customer never gets it twice.
 */
export async function sendByMail(workspace: string, account: string, message: string, out: Outgoing) {
  const found = await scoped('', workspace, async (tx) => {
    const line = await lineOf(tx, workspace, account);
    const { rows } = await tx.query<{ mail_draft: string | null; to: string | null }>(
      `select m.mail_draft,(select lower(i.value) from contact_identities i
           where (i.workspace_id,i.contact_id)=(c.workspace_id,c.contact_id) and i.kind='email' limit 1) "to"
       from messages m join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
       where m.id=$1`,
      [message],
    );
    return line && { line, ...rows[0] };
  });
  // The mailbox was disconnected, or needs a sign-in.
  if (!found) throw new GraphError(401);
  const { line } = found;
  const key = await accessKey(workspace, line);
  try {
    const id = found.mail_draft ?? (await draft(workspace, message, line, key, found.to, out));
    const at = `${home(line.mailbox)}/messages/${encodeURIComponent(id)}`;
    const { isDraft } = await graph(key, z.object({ isDraft: z.boolean() }), `${at}?$select=isDraft`);
    if (isDraft) await graph(key, nothing, `${at}/send`, { method: 'POST' });
  } catch (error) {
    if (error instanceof GraphError && (error.status === 401 || error.status === 403))
      await stop(workspace, account, error.status === 401 ? 'signIn' : 'access');
    throw error;
  }
}

/** The key of a mailbox behind one channel, when that channel is one. */
export const mailOfChannel = async (tx: Transaction, conversation: string) =>
  (
    await tx.query<{ id: string }>(
      `select a.id from conversations c join mail_accounts a
         on (a.workspace_id,a.channel_id)=(c.workspace_id,c.channel_id) where c.id=$1`,
      [conversation],
    )
  ).rows[0]?.id;

/** A removed line keeps its chats, and its keys go. */
export const forgetMailbox = (tx: Transaction, channel: string) =>
  tx.query('delete from mail_accounts where channel_id=$1', [channel]);
