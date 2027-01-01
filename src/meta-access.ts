import { createHmac, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { audit } from './access.ts';
import type { ChannelKind } from './channels.ts';
import { Chatwoot, type Inbox } from './chatwoot.ts';
import { allowsMeta, chatwootServer, metaGraph, metaSignIn } from './config.ts';
import { origin, scoped, type Transaction } from './db.ts';
import { ClientError, rawBody } from './http.ts';
import { addressesOf } from './identity.ts';
import { credentialsFor } from './integrations.ts';
import { enqueue, type Job } from './jobs.ts';
import { sendMail } from './mail.ts';
import { homeOf } from './places.ts';
import { digestOf, sameText } from './tokens.ts';

/** Meta's clock and ours may differ by this much. */
const skew = 5 * 60_000;
/** Meta's word for "this person has not installed the app", which is what a key says once the app was removed. */
const notInstalled = 458;
const noticeDays = 30;

export type Ending = 'permission' | 'deletion' | 'account';

export function metaSecret() {
  const secret = process.env.CRM_META_APP_SECRET;
  if (!secret) throw new ClientError(503, 'unavailable');
  return secret;
}

/** Remembers which account at Meta a channel was opened with, and looks at its key once a day. */
export async function recordGrant(
  tx: Transaction,
  workspace: string,
  integration: string,
  inbox: Inbox,
  renewed = false,
) {
  const config = inbox.provider_config;
  // A number connected with the client's own keys uses the client's own app, so Meta never tells us about it.
  const account =
    config?.source === 'embedded_signup' ? config.business_account_id : (inbox.page_id ?? inbox.instagram_id);
  if (typeof account !== 'string' || !/^\d{5,30}$/.test(account)) return;
  await tx.query(
    `insert into meta_grants as g (workspace_id,channel_id,account,opened_at)
     select workspace_id,id,$3,case when $4 then now() else connected_at end from channels
     where integration_id=$1 and external_id=$2 and archived_at is null
     on conflict (workspace_id,channel_id) do update set account=excluded.account,opened_at=now()
       where g.ended_at is null and ($4 or g.account<>excluded.account)`,
    [integration, String(inbox.id), account, renewed],
  );
  if (!allowsMeta(workspace) || !metaSignIn()) return;
  const { rows } = await tx.query<{ channel_id: string }>(
    `update meta_grants g set checked_at=now(),person=case when not $3 then g.person end from channels c
     where (c.workspace_id,c.id)=(g.workspace_id,g.channel_id) and c.integration_id=$1 and c.external_id=$2
       and g.ended_at is null and ($3 or g.checked_at is null or g.checked_at<now()-interval '1 day')
     returning g.channel_id`,
    [integration, String(inbox.id), renewed],
  );
  if (rows[0]) await enqueue(tx, workspace, 'meta.check', rows[0].channel_id);
}

const verdict = z.object({
  data: z.looseObject({
    app_id: z.coerce.string().optional(),
    is_valid: z.boolean(),
    user_id: z.coerce
      .string()
      .regex(/^\d{3,40}$/)
      .optional(),
    error: z.looseObject({ subcode: z.number().optional() }).optional(),
  }),
});

/** Asks Meta whose key a channel uses. A key of an app that was removed ends the connection here as well. */
export async function checkGrant({ workspace_id: workspace, subject: channel }: Job) {
  const app = metaSignIn();
  if (!app || !allowsMeta(workspace)) return;
  const found = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ external_id: string; opened: string }>(
      `select c.external_id,g.opened_at::text opened from meta_grants g join channels c on (c.workspace_id,c.id)=(g.workspace_id,g.channel_id)
       where g.channel_id=$1 and g.ended_at is null and c.archived_at is null`,
      [channel],
    );
    return rows[0] && { ...rows[0], api: await credentialsFor(tx, workspace, 'chatwoot', 'api') };
  });
  if (!found?.api?.secrets[0]) return;
  const inboxes = await new Chatwoot(chatwootServer()).inboxes(
    Number(found.api.external_id),
    found.api.secrets[0],
  );
  const key = inboxes.find(({ id }) => String(id) === found.external_id)?.provider_config?.api_key;
  if (typeof key !== 'string') return;
  const answer = await fetch(`${metaGraph()}/debug_token?${new URLSearchParams({ input_token: key })}`, {
    headers: { authorization: `Bearer ${app.app}|${metaSecret()}` },
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (answer.status >= 500 || answer.status === 429) throw new Error(`Meta answered ${answer.status}`);
  const said = verdict.safeParse(await answer.json().catch(() => null));
  // Anything unclear changes nothing. The message server marks a channel whose key stopped working.
  if (!said.success) return;
  const { app_id, is_valid, user_id, error } = said.data.data;
  if (app_id && app_id !== app.app) return;
  await scoped('', workspace, async (tx) => {
    // The owner may have signed in again while Meta was asked, and the answer is about the key from before.
    const { rows } = await tx.query(
      'select 1 from meta_grants where channel_id=$1 and opened_at=$2::timestamptz for update',
      [channel, found.opened],
    );
    if (!rows.length) return;
    if (!is_valid) {
      if (error?.subcode === notInstalled) await endGrant(tx, workspace, channel, 'permission');
    } else if (user_id)
      await tx.query('update meta_grants set person=$2 where channel_id=$1 and ended_at is null', [
        channel,
        user_id,
      ]);
  });
}

/** Stops the channel at once and keeps what was said in it. A repeat finds nothing left to stop. */
async function endGrant(
  tx: Transaction,
  workspace: string,
  channel: string,
  how: Ending,
  request: string | null = null,
) {
  const held = await tx.query(
    'update meta_grants set request=coalesce($2,request) where channel_id=$1 and cleared_at is null returning 1',
    [channel, request],
  );
  if (!held.rows.length) return;
  const live = await tx.query(
    'update channels set archived_at=now(),asset=null where id=$1 and archived_at is null returning 1',
    [channel],
  );
  await enqueue(tx, workspace, 'channel.remove', channel);
  // Someone here removed it first, so there is no news for the owner.
  if (!live.rows.length) return;
  await tx.query('update meta_grants set ended_at=now(),ended_how=$2 where channel_id=$1', [channel, how]);
  await enqueue(tx, workspace, 'channel.tell', channel);
  await audit(tx, workspace, 'system', 'channel.access-removed', channel);
}

/** The message server has let go of the account and its key, so who gave them is forgotten here too. */
export const clearGrants = (tx: Transaction, channel: string | null) =>
  tx.query(
    `update meta_grants set cleared_at=now(),person=null,ended_at=coalesce(ended_at,now()),
       ended_how=coalesce(ended_how,'owner') where cleared_at is null and ($1::uuid is null or channel_id=$1)`,
    [channel],
  );

type Grant = { workspace_id: string; channel_id: string };

/** Ends what this person or account had opened by then, in whichever business it is. */
export async function endGrants(
  by: { person: string } | { account: string },
  how: Ending,
  madeBefore: Date,
  request: string | null = null,
) {
  const { rows } = await scoped('', '', (tx) =>
    tx.query<Grant>('select workspace_id,channel_id from meta_grants_of($1,$2,$3)', [
      'person' in by ? by.person : null,
      'account' in by ? by.account : null,
      madeBefore.toISOString(),
    ]),
  );
  const affected = rows.filter((row) => allowsMeta(row.workspace_id));
  for (const { workspace_id, channel_id } of affected)
    await scoped('', workspace_id, (tx) => endGrant(tx, workspace_id, channel_id, how, request));
  return affected.length;
}

/** A number whose app is set up again on a phone gets no messages here until Meta joins it again, or the owner does. */
export async function notePhone(account: string, off: boolean, at: Date) {
  const { rows } = await scoped('', '', (tx) =>
    tx.query<Grant>('select workspace_id,channel_id from meta_grants_of(null,$1,$2)', [
      account,
      at.toISOString(),
    ]),
  );
  for (const { workspace_id, channel_id } of rows.filter((row) => allowsMeta(row.workspace_id)))
    await scoped('', workspace_id, (tx) =>
      tx.query(
        `update channels set phone_off=$2,phone_news_at=$3,
           state=case when $2 then 'attention' when phone_off then 'connected' else state end
         where id=$1 and kind='whatsapp' and archived_at is null and coalesce(phone_news_at<=$3,true)`,
        [channel_id, off, at.toISOString()],
      ),
    );
}

const payload = z.looseObject({
  algorithm: z.string().regex(/^hmac-sha256$/i),
  user_id: z.string().regex(/^\d{3,40}$/),
  issued_at: z.number().int().positive().optional(),
});

function readSigned(signed: string) {
  const [seal, words, ...rest] = signed.split('.');
  const expected = createHmac('sha256', metaSecret())
    .update(words ?? '')
    .digest('base64url');
  if (!words || rest.length || !sameText(seal.replace(/=+$/, ''), expected))
    throw new ClientError(401, 'unverified');
  try {
    const text = Buffer.from(words, 'base64url').toString('utf8');
    // Meta's numbers can be longer than JavaScript keeps exactly.
    const { user_id, issued_at } = payload.parse(
      JSON.parse(text.replace(/("user_id"\s*:\s*)(\d+)/, '$1"$2"')),
    );
    return { person: user_id, issued: issued_at, words };
  } catch {
    throw new ClientError(401, 'unverified');
  }
}

/** Meta says that someone removed the app, or wants their data deleted. Its own signature is the only proof it gives. */
export async function takeMetaRequest(kind: 'permission' | 'deletion', request: Request) {
  const { person, issued, words } = readSigned(
    new URLSearchParams(await rawBody(request)).get('signed_request') ?? '',
  );
  const digest = digestOf(`${kind}:${words}`);
  const { code, received_at } = await scoped('', '', async (tx) => {
    await tx.query(
      'insert into meta_requests (code,kind,digest) values ($1,$2,$3) on conflict (digest) do nothing',
      [randomBytes(10).toString('hex'), kind, digest],
    );
    const { rows } = await tx.query<{ code: string; received_at: Date }>(
      'select code,received_at from meta_requests where digest=$1',
      [digest],
    );
    return rows[0];
  });
  const received = new Date(received_at).getTime();
  const madeBefore = new Date(Math.min(received, issued ? issued * 1000 + skew : received));
  if (!(await endGrants({ person }, kind, madeBefore, code))) await checkAll();
  return kind === 'deletion'
    ? { url: `${origin}/data-deletion/${code}`, confirmation_code: code }
    : { status: 'received' };
}

/**
 * Meta names the person who removed the app. A WhatsApp key can carry the name of the business's own system user
 * instead, so when nobody matches, each key says for itself whether it was meant.
 */
async function checkAll() {
  const { rows } = await scoped('', '', (tx) =>
    tx.query<Grant>('select workspace_id,channel_id from meta_grants_open()'),
  );
  for (const { workspace_id, channel_id } of rows.filter((row) => allowsMeta(row.workspace_id)))
    await scoped('', workspace_id, (tx) => enqueue(tx, workspace_id, 'meta.check', channel_id));
}

export type RequestStatus = {
  kind: 'permission' | 'deletion';
  received_at: Date;
  /** Connections that this request ended, and how many of them the message server still has to let go of. */
  held: number;
  waiting: number;
  done_at: Date | null;
};

export async function requestStatus(code: string): Promise<RequestStatus | null> {
  if (!/^[a-f0-9]{20}$/.test(code)) return null;
  const { rows } = await scoped('', '', (tx) =>
    tx.query<RequestStatus>('select * from meta_request_state($1)', [code]),
  );
  return rows[0] ?? null;
}

const told = "g.ended_how in ('permission','deletion','account')";

export async function tellRemoved({ workspace_id: workspace, subject: channel }: Job) {
  const found = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ business: string; owners: string[] }>(
      `select w.name business,array(select user_id from memberships where workspace_id=w.id and role='owner'
         and revoked_at is null) owners
       from meta_grants g join workspaces w on w.id=g.workspace_id where g.channel_id=$1 and ${told}`,
      [channel],
    );
    return rows[0] && { ...rows[0], url: `${await homeOf(tx)}/settings/channels` };
  });
  if (!found) return;
  for (const email of await addressesOf(found.owners))
    await sendMail('channel-removed', email, found.url, found.business, '');
}

export type Removal = {
  id: string;
  kind: ChannelKind;
  name: string | null;
  address: string | null;
  how: Ending;
  at: string;
};

/** Channels that ended at Meta, until this owner says they have read about them. */
export const removalNotices = async (tx: Transaction, workspace: string, owner: string) =>
  (
    await tx.query<Removal>(
      `select g.channel_id id,c.kind,c.name,c.address,g.ended_how how,g.ended_at at from meta_grants g
         join channels c on (c.workspace_id,c.id)=(g.workspace_id,g.channel_id)
       where ${told} and g.ended_at>now()-interval '${noticeDays} days' and not exists (select 1 from tenant_audit r
         where r.workspace_id=$2 and r.action='channel.notice_read' and r.subject=g.channel_id::text and r.actor=$1)
       order by g.ended_at desc,g.channel_id limit 20`,
      [owner, workspace],
    )
  ).rows;

export async function readRemoval(tx: Transaction, workspace: string, owner: string, channel: string) {
  const waiting = await removalNotices(tx, workspace, owner);
  if (!waiting.some(({ id }) => id === channel)) throw new ClientError(404, 'missing');
  await audit(tx, workspace, owner, 'channel.notice_read', channel);
}
