import { Chatwoot, type WireMessage } from './chatwoot.ts';
import { recordChannel } from './channels.ts';
import { chatwootPlatform, chatwootServer } from './config.ts';
import { scoped } from './db.ts';
import { senderIdentity } from './email.ts';
import { ClientError } from './http.ts';
import { applyMessage, channelFields, type Channel } from './inbound.ts';
import { credentialsFor } from './integrations.ts';
import type { Job } from './jobs.ts';
import { recordTemplates } from './templates.ts';

const everySeconds = 60;
/** Covers clock differences and work that was in progress when the last read began. */
const overlapSeconds = 120;
const pagesEach = 10;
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
      await scoped('', workspace, (tx) => recordChannel(tx, workspace, integration, inbox));
    } catch (error) {
      if (!(error instanceof ClientError)) throw error;
      console.error('A message inbox was not adopted', error.code);
    }
  }
  const { channels, watched, business } = await scoped('', workspace, async (tx) => {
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
    const watched = await tx.query<{ chat: string; channel_id: string }>(
      `select distinct c.external_id::text chat,c.channel_id from messages m
         join conversations c on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
         join channels h on (h.workspace_id,h.id)=(c.workspace_id,c.channel_id)
       where m.state='sent' and m.external_id is not null and h.archived_at is null
         and h.kind in ('whatsapp','instagram','messenger','email') and c.external_id is not null
         and floor(extract(epoch from now()-m.attempted_at)/60) in (2,5,15,60,240) limit 50`,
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
  const chats = changed.map((chat) => ({
    id: chat.id,
    contact: chat.meta.sender,
    channel: channels.find(({ external_id }) => external_id === String(chat.inbox_id)),
  }));
  for (const { chat, channel_id } of watched)
    if (!chats.some(({ id }) => id === Number(chat)))
      chats.push({ id: Number(chat), contact: null, channel: channels.find(({ id }) => id === channel_id) });

  for (const { id, contact, channel } of chats) {
    if (!channel) continue;
    const settled = await scoped('', workspace, async (tx) => {
      const { rows } = await tx.query<{ last: string | null }>(
        `select max(m.external_id)::text last from messages m join conversations c
           on (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id)
         where c.channel_id=$1 and c.external_id=$2 and m.created_at<$3`,
        [channel.id, id, new Date(since.getTime() - overlapSeconds * 1000).toISOString()],
      );
      return Number(rows[0].last ?? 0);
    });
    const found: WireMessage[] = [];
    for (let page = 0; page < pagesEach; page++) {
      const older = await server.messagePage(account, token, id, found[0]?.id);
      found.unshift(...older);
      if (older.length < 20 || older[0].id <= settled) break;
    }
    for (const message of found)
      await scoped('', workspace, (tx) => applyMessage(tx, workspace, channel, { id, contact }, message));
  }
  await scoped('', workspace, (tx) =>
    tx.query('update integrations set caught_up_at=$2 where id=$1', [integration, started.toISOString()]),
  );
}
