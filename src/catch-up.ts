import { createHash } from 'node:crypto';
import { Chatwoot, ChatwootError, forwardPage, type WireContact } from './chatwoot.ts';
import { recordChannel } from './channels.ts';
import { chatwootPlatform, chatwootServer } from './config.ts';
import { scoped, type Transaction } from './db.ts';
import { senderIdentity } from './email.ts';
import { ClientError } from './http.ts';
import { applyMessage, channelFields, type Channel } from './inbound.ts';
import { credentialsFor } from './integrations.ts';
import type { Job } from './jobs.ts';
import { recordGrant } from './meta-access.ts';
import { forgetHeld } from './meta-messages.ts';
import { recordTemplates } from './templates.ts';

const everySeconds = 60;
/** Covers clock differences and work that was in progress when the last read began. */
const overlapSeconds = 120;
/** Two messages written in the same instant can be numbered the other way round, so pages share this many. */
const sharedMessages = 5;
/** Chats read side by side for one business. */
const together = 4;
/** A job is given to another worker after five minutes. Longer reading goes on from the marks in the next round. */
const patience = 4 * 60_000;
let nextRound = 0;

/** Asks each connected business to be read again. A business whose reads keep failing gets another try later. */
export async function scheduleCatchUp(clock = Date.now()) {
  if (clock < nextRound || !chatwootPlatform()) return;
  nextRound = clock + everySeconds * 1000;
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ workspace_id: string }>('select workspace_id from connected_inboxes()'),
  );
  for (const { workspace_id } of rows)
    await scoped('', workspace_id, (tx) =>
      tx.query(
        `insert into jobs (workspace_id,kind,subject) values ($1::uuid,'inbox.catch-up',$1::uuid::text)
         on conflict (workspace_id,kind,subject) do update
           set run_at=now(),attempts=0,failed_at=null,last_error=null,id=gen_random_uuid()
           where jobs.failed_at<now()-interval '5 minutes'`,
        [workspace_id],
      ),
    );
}

type Reader = {
  workspace: string;
  server: Chatwoot;
  account: number;
  token: string;
  /** Messages written after this may still be followed by one with a lower number, so no mark goes past it. */
  settled: Date;
  /** When this round has to stop. */
  until: number;
};
type Chat = {
  id: number;
  contact: WireContact | null;
  type?: unknown;
  /** The page a website chat was opened on. */
  opened?: unknown;
  channel: Channel;
  from: number;
};

/** Leaves the same trace as a webhook, so the service can count what only this read brought. */
const recordRecovery = (
  tx: Transaction,
  { workspace, account }: Reader,
  { id: chat, channel }: Chat,
  { id, created_at }: { id: number; created_at: string },
) =>
  tx.query(
    `insert into chatwoot_events (workspace_id,body_sha256,account_id,inbox_id,conversation_id,message_id,
       event_name,message_type,private_note,source_created_at)
     values ($1,$2,$3,$4,$5,$6,'message_recovered','incoming',false,$7) on conflict do nothing`,
    [
      workspace,
      createHash('sha256').update(`recovered:${account}:${id}`).digest('hex'),
      account,
      channel.external_id,
      chat,
      id,
      created_at,
    ],
  );

/** Reads one chat forwards from its mark until nothing is left. False when time ran out first. */
async function readChat(reader: Reader, chat: Chat) {
  const { workspace, server, account, token, settled, until } = reader;
  const { id, contact, channel, type, opened } = chat;
  for (let after = chat.from; ;) {
    if (Date.now() > until) return false;
    let page;
    try {
      page = await server.messagesAfter(account, token, id, after);
    } catch (error) {
      // The chat was erased at the message server, so nothing in it is waiting.
      if (error instanceof ChatwootError && error.status === 404) return true;
      throw error;
    }
    for (const message of page)
      await scoped('', workspace, async (tx) => {
        // A delivery found here happened earlier, maybe in another month.
        await tx.query("select set_config('crm.found_late','1',true)");
        if (await applyMessage(tx, workspace, channel, { id, contact, type, page: opened }, message))
          await recordRecovery(tx, reader, chat, message);
      });
    const whole = page.length < forwardPage;
    const read = whole ? page : page.slice(0, -sharedMessages);
    const young = read.findIndex(({ created_at }) => Date.parse(created_at) >= settled.getTime());
    const mark = (young < 0 ? read : read.slice(0, young)).at(-1)?.id;
    if (mark)
      await scoped('', workspace, (tx) =>
        tx.query(
          `update conversations set read_to=$3 where channel_id=$1 and external_id=$2
             and (read_to is null or read_to<$3)`,
          [channel.id, id, mark],
        ),
      );
    if (whole) return true;
    after = read.at(-1)!.id;
  }
}

/**
 * The message server sends each webhook once and forgets it, so anything missed while this app was unreachable
 * is found by reading the conversations that changed since the last complete read.
 */
export async function catchUp({ workspace_id: workspace }: Job) {
  const started = new Date();
  const known = await scoped('', workspace, async (tx) => {
    const api = await credentialsFor(tx, workspace, 'chatwoot', 'api');
    if (!api?.secrets[0] || !api.external_id) return null;
    const { rows } = await tx.query<{ since: Date }>(
      'select coalesce(caught_up_at,created_at) since from integrations where id=$1',
      [api.id],
    );
    return { ...api, account: Number(api.external_id), token: api.secrets[0], since: rows[0].since };
  });
  if (!known) return;
  const { account, token, id: integration, since } = known;
  const server = new Chatwoot(chatwootServer());

  const inboxes = await server.inboxes(account, token);
  for (const inbox of inboxes) {
    try {
      await scoped('', workspace, async (tx) => {
        await recordChannel(tx, workspace, integration, inbox);
        await recordGrant(tx, workspace, integration, inbox);
      });
    } catch (error) {
      if (!(error instanceof ClientError)) throw error;
      console.error('A message inbox was not adopted', error.code);
    }
  }
  const { channels, watched, business } = await scoped('', workspace, async (tx) => {
    await forgetHeld(tx);
    await tx.query(
      `update channels set state='attention' where integration_id=$1 and archived_at is null
         and state<>'attention' and external_id<>all($2::text[])`,
      [integration, inboxes.map(({ id }) => String(id))],
    );
    const channels = await tx.query<Channel>(
      `select ${channelFields} from channels where integration_id=$1 and archived_at is null`,
      [integration],
    );
    const business = await tx.query<{ name: string }>(
      'select coalesce(sender_name,name) name from workspaces where id=$1',
      [workspace],
    );
    for (const { id, external_id } of channels.rows) {
      const inbox = inboxes.find((one) => String(one.id) === external_id);
      if (inbox) await recordTemplates(tx, workspace, id, inbox);
    }
    // A delivery report does not touch the conversation, so sent messages are looked at again as they age.
    const watched = await tx.query<{ chat: string; channel_id: string; oldest: string }>(
      `select c.external_id::text chat,c.channel_id,min(m.external_id)::text oldest from messages m
         join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
         join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
       where m.state='sent' and m.external_id is not null and h.archived_at is null
         and h.kind in ('whatsapp','instagram','messenger','tiktok','email') and c.external_id is not null
         and floor(extract(epoch from now()-m.attempted_at)/60) in (2,5,15,60,240)
       group by c.external_id,c.channel_id limit 50`,
    );
    return { channels: channels.rows, watched: watched.rows, business: business.rows[0].name };
  });

  // The business may have been renamed since, or the address was connected before emails carried its name.
  const identity = senderIdentity(business);
  for (const { id, sender_name_type, business_name } of inboxes)
    if (
      (sender_name_type !== identity.sender_name_type || business_name !== identity.business_name) &&
      channels.some(({ kind, external_id }) => kind === 'email' && external_id === String(id))
    )
      await server
        .updateInbox(account, token, id, identity)
        .catch((error) => console.error('An email address kept its old sender name', String(error)));

  const seconds = (started.getTime() - since.getTime()) / 1000 + overlapSeconds;
  const changed = await server.conversationsSince(account, token, seconds);
  const held = await scoped('', workspace, (tx) =>
    tx.query<{ chat: string; channel_id: string; read_to: string }>(
      `select c.external_id::text chat,c.channel_id,c.read_to::text from conversations c
         join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
       where h.integration_id=$1 and c.read_to is not null and c.external_id=any($2::bigint[])`,
      [integration, [...changed.map(({ id }) => id), ...watched.map(({ chat }) => chat)]],
    ),
  );
  const marks = new Map(held.rows.map((one) => [`${one.channel_id}:${one.chat}`, Number(one.read_to)]));
  const markOf = (chat: number, channel: string) => marks.get(`${channel}:${chat}`) ?? 0;
  const chats: Chat[] = [];
  for (const { id, inbox_id, meta, additional_attributes: more } of changed) {
    const channel = channels.find(({ external_id }) => external_id === String(inbox_id));
    if (channel)
      chats.push({
        id,
        contact: meta.sender,
        type: more?.type,
        opened: more?.referer,
        channel,
        from: markOf(id, channel.id),
      });
  }
  for (const { chat, channel_id, oldest } of watched) {
    const id = Number(chat);
    const from = Math.min(markOf(id, channel_id), Number(oldest) - 1);
    const listed = chats.find((one) => one.id === id && one.channel.id === channel_id);
    const channel = channels.find((one) => one.id === channel_id);
    if (listed) listed.from = Math.min(listed.from, from);
    else if (channel) chats.push({ id, contact: null, channel, from });
  }
  // A chat never read before can be long, so the ones that only need a look come first.
  chats.sort((one, other) => Number(!one.from) - Number(!other.from));

  const reader: Reader = {
    workspace,
    server,
    account,
    token,
    settled: new Date(started.getTime() - overlapSeconds * 1000),
    until: started.getTime() + patience,
  };
  const waiting = [...chats];
  const problems: unknown[] = [];
  let complete = true;
  await Promise.all(
    Array.from({ length: together }, async () => {
      // So many failures mean the server itself is in trouble, and asking on would only add to it.
      for (let chat; problems.length < 10 && (chat = waiting.shift());)
        try {
          if (!(await readChat(reader, chat))) complete = false;
        } catch (error) {
          // One chat that cannot be read holds back the mark, not the messages of the others.
          problems.push(error);
        }
    }),
  );
  if (problems.length) throw problems[0];
  if (!complete) return;
  await scoped('', workspace, (tx) =>
    tx.query('update integrations set caught_up_at=$2 where id=$1', [integration, started.toISOString()]),
  );
}
