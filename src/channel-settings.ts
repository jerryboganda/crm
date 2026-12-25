import { isIP } from 'node:net';
import { z } from 'zod';
import { audit, membership, teamOf } from './access.ts';
import { recordChannel, type ChannelKind } from './channels.ts';
import { Chatwoot, ChatwootError, type Inbox } from './chatwoot.ts';
import { chatwootPlatform, chatwootServer, metaSignIn } from './config.ts';
import { origin, scoped, type Transaction } from './db.ts';
import { senderIdentity } from './email.ts';
import { historyFor, requestHistory, type HistoryImport } from './history.ts';
import { ClientError, uuid } from './http.ts';
import { credentialsFor } from './integrations.ts';
import { enqueue, type Job } from './jobs.ts';
import { clearGrants, recordGrant } from './meta-access.ts';
import { lockCapacity } from './billing.ts';
import { assertRoom, overRoom } from './platform/usage.ts';
import { noteErasure } from './recover.ts';

export const managedKinds = ['whatsapp', 'instagram', 'messenger', 'web', 'email', 'telegram'] as const;
export type ManagedKind = (typeof managedKinds)[number];
const approvals = ['none', 'submitted', 'approved', 'refused'] as const;

const name = z.string().trim().min(1).max(100);
const secret = z.string().trim().min(8).max(4000);
const digits = z
  .string()
  .trim()
  .regex(/^\d{5,30}$/);
const host = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/)
  .refine((value) => !isIP(value) && !/\.(local|internal|localhost|lan|home|arpa)$/.test(value));
const port = z.number().int().min(1).max(65535);
const mailServer = z.object({ host, port, user: z.string().trim().min(1).max(320), password: secret });

export const channelAction = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('connect-web'),
    name,
    site: z.httpUrl().max(300),
    greeting: z.string().trim().max(200),
  }),
  z.object({
    action: z.literal('connect-telegram'),
    name,
    token: z
      .string()
      .trim()
      .regex(/^\d{5,20}:[A-Za-z0-9_-]{30,60}$/),
  }),
  z.object({
    action: z.literal('connect-email'),
    name,
    address: z.string().trim().toLowerCase().pipe(z.email().max(254)),
    incoming: mailServer,
    outgoing: mailServer,
  }),
  z.object({
    action: z.literal('connect-whatsapp'),
    name,
    phone: z
      .string()
      .transform((value) => `+${value.replace(/\D/g, '')}`)
      .refine((value) => /^\+\d{7,15}$/.test(value)),
    phoneNumberId: digits,
    businessAccountId: digits,
    token: secret,
    appSecret: z
      .string()
      .trim()
      .regex(/^[a-f0-9]{32}$/),
  }),
  z.object({
    action: z.literal('sign-in-whatsapp'),
    code: z.string().min(1).max(4000),
    businessAccountId: digits,
    phoneNumberId: digits.nullable(),
    phoneApp: z.boolean(),
    channel: uuid.nullable(),
  }),
  z.object({
    action: z.literal('channel'),
    id: uuid,
    name,
    team: uuid.nullable(),
    /** What stands under every email. Empty puts the name of the business there. */
    signature: z.string().trim().max(1000).optional(),
  }),
  z.object({ action: z.literal('remove-channel'), id: uuid }),
  z.object({
    action: z.literal('channel-access'),
    kind: z.enum(managedKinds),
    owner: z.string().min(1).max(100).nullable(),
    approval: z.enum(approvals),
    testAccount: z.string().trim().max(200),
  }),
  z.object({ action: z.literal('import-history'), id: uuid, agreed: z.literal(true) }),
]);
type ChannelAction = z.infer<typeof channelAction>;
type Connect = Extract<ChannelAction, { action: `connect-${string}` }>;
type SignIn = Extract<ChannelAction, { action: 'sign-in-whatsapp' }>;
type Change = Exclude<ChannelAction, Connect | SignIn>;

export type ConnectedChannel = {
  id: string;
  kind: ChannelKind;
  name: string | null;
  address: string | null;
  state: 'connected' | 'attention';
  team_id: string | null;
  connected_at: string;
  snippet: string | null;
  signature: string | null;
  history: HistoryImport | null;
};
export type ChannelAccess = {
  kind: ManagedKind;
  owner: string | null;
  approval: (typeof approvals)[number];
  testAccount: string | null;
};

/** What the message server needs to open each kind of channel. Client secrets go there and are not kept here. */
function provider(action: Connect): { type: string } & Record<string, unknown> {
  switch (action.action) {
    case 'connect-web':
      return {
        type: 'web_widget',
        website_url: action.site,
        welcome_title: action.name,
        welcome_tagline: action.greeting,
      };
    case 'connect-telegram':
      return { type: 'telegram', bot_token: action.token };
    case 'connect-email': {
      const { incoming, outgoing } = action;
      return {
        type: 'email',
        email: action.address,
        imap_enabled: true,
        imap_address: incoming.host,
        imap_port: incoming.port,
        imap_login: incoming.user,
        imap_password: incoming.password,
        imap_enable_ssl: true,
        smtp_enabled: true,
        smtp_address: outgoing.host,
        smtp_port: outgoing.port,
        smtp_login: outgoing.user,
        smtp_password: outgoing.password,
        smtp_domain: action.address.split('@')[1],
        smtp_enable_starttls_auto: outgoing.port !== 465,
        smtp_enable_ssl_tls: outgoing.port === 465,
      };
    }
    case 'connect-whatsapp':
      return {
        type: 'whatsapp',
        phone_number: action.phone,
        provider: 'whatsapp_cloud',
        provider_config: {
          api_key: action.token,
          phone_number_id: action.phoneNumberId,
          business_account_id: action.businessAccountId,
          app_secret: action.appSecret,
        },
      };
  }
}

const requireOwner = async (tx: Transaction, workspace: string, actor: string) => {
  if ((await membership(tx, workspace, actor)).role !== 'owner') throw new ClientError(403, 'denied');
};

async function accountOf(tx: Transaction, workspace: string) {
  const api = await credentialsFor(tx, workspace, 'chatwoot', 'api');
  if (!api?.secrets[0] || !chatwootPlatform()) throw new ClientError(409, 'messagingUnavailable');
  return { integration: api.id, account: Number(api.external_id), token: api.secrets[0] };
}

/**
 * Two connections at once both find the last place free, because the message server is asked in between. The one that
 * is recorded second is let go again, and this says which limit it met.
 */
async function record(
  tx: Transaction,
  workspace: string,
  integration: string,
  inbox: Inbox,
  added: 'channel' | 'number' | false,
) {
  if (added) await lockCapacity(tx, workspace);
  await recordChannel(tx, workspace, integration, inbox);
  const over = added && (await overRoom(tx, workspace, added));
  if (!over) return null;
  const { rows } = await tx.query<{ id: string }>(
    'update channels set archived_at=now(),asset=null where integration_id=$1 and external_id=$2 returning id',
    [integration, String(inbox.id)],
  );
  await enqueue(tx, workspace, 'channel.remove', rows[0].id);
  return over;
}

async function connect(actor: string, workspace: string, action: Connect) {
  const target = await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      // Connecting a mailbox again changes its password and keeps its chats.
      const { rows } = await tx.query<{ external_id: string }>(
        "select external_id from channels where kind='email' and address=$1 and archived_at is null",
        [action.action === 'connect-email' ? action.address : null],
      );
      if (!rows[0])
        await assertRoom(tx, workspace, action.action === 'connect-whatsapp' ? 'number' : 'channel');
      const { sender_name, name } = await membership(tx, workspace, actor);
      return {
        ...(await accountOf(tx, workspace)),
        business: sender_name ?? name,
        mailbox: rows[0] && Number(rows[0].external_id),
      };
    },
    `channel.${action.action}`,
  );
  const { account, token, integration, business, mailbox } = target;
  const server = new Chatwoot(chatwootServer());
  try {
    if (mailbox) {
      const { type: _, ...settings } = provider(action);
      await server.updateInbox(account, token, mailbox, { channel: settings });
    }
    // A second click after a lost answer finds the website that the first one added.
    const earlier =
      mailbox || action.action === 'connect-web'
        ? (await server.inboxes(account, token)).find(({ id, website_url }) =>
            action.action === 'connect-web' ? website_url === action.site : id === mailbox,
          )
        : undefined;
    const inbox =
      earlier ??
      (await server.createInbox(
        account,
        token,
        action.name,
        provider(action),
        action.action === 'connect-email' ? senderIdentity(business) : {},
      ));
    const refused = await scoped(actor, workspace, async (tx) => {
      const over = await record(
        tx,
        workspace,
        integration,
        inbox,
        !earlier && (action.action === 'connect-whatsapp' ? 'number' : 'channel'),
      );
      if (!over) await audit(tx, workspace, actor, 'channel.connected', String(inbox.id));
      return over;
    });
    if (refused) throw new ClientError(409, refused);
  } catch (error) {
    if (error instanceof ChatwootError)
      throw new ClientError(error.refused ? 409 : 503, error.refused ? 'channelRefused' : 'channelUnknown');
    throw error;
  }
}

/** Connects a number, or renews the key of one already here. Meta's code works once and only for some minutes. */
async function signIn(actor: string, workspace: string, action: SignIn) {
  const target = await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      if (!metaSignIn()) throw new ClientError(409, 'signInOff');
      if (!action.channel) await assertRoom(tx, workspace, 'number');
      const { rows } = await tx.query<{ external_id: string }>(
        "select external_id from channels where id=$1 and kind='whatsapp' and archived_at is null",
        [action.channel],
      );
      if (action.channel && !rows[0]) throw new ClientError(404, 'missing');
      return { ...(await accountOf(tx, workspace)), inbox: rows[0] && Number(rows[0].external_id) };
    },
    'channel.sign-in-whatsapp',
  );
  const { account, token, integration } = target;
  const server = new Chatwoot(chatwootServer());
  try {
    const { id } = await server.signInWhatsapp(
      account,
      token,
      {
        code: action.code,
        waba_id: action.businessAccountId,
        phone_number_id: action.phoneNumberId ?? undefined,
        is_coexistence: action.phoneApp,
      },
      target.inbox,
    );
    const inbox = (await server.inboxes(account, token)).find((one) => one.id === id);
    if (!inbox) throw new ClientError(503, 'signInUnknown');
    const refused = await scoped(actor, workspace, async (tx) => {
      const over = await record(tx, workspace, integration, inbox, !target.inbox && 'number');
      if (over) return over;
      await recordGrant(tx, workspace, integration, inbox, true);
      await audit(tx, workspace, actor, 'channel.connected', String(id));
    });
    if (refused) throw new ClientError(409, refused);
  } catch (error) {
    if (error instanceof ClientError) throw error;
    // A lost answer may hide a number that joined. The next catch-up adds it.
    if (error instanceof ChatwootError && error.refused) throw new ClientError(409, 'signInRefused');
    throw new ClientError(503, 'signInUnknown');
  }
}

async function change(tx: Transaction, workspace: string, actor: string, action: Change) {
  if (action.action === 'channel-access') {
    if (action.owner) {
      const { rows } = await tx.query(
        'select 1 from memberships where workspace_id=$1 and user_id=$2 and revoked_at is null for share',
        [workspace, action.owner],
      );
      if (!rows.length) throw new ClientError(404, 'missing');
    }
    await tx.query(
      `insert into channel_access (workspace_id,kind,owner_id,approval,test_account) values ($1,$2,$3,$4,$5)
       on conflict (workspace_id,kind) do update set owner_id=excluded.owner_id,approval=excluded.approval,
         test_account=excluded.test_account,updated_at=now()`,
      [workspace, action.kind, action.owner, action.approval, action.testAccount || null],
    );
    return audit(tx, workspace, actor, 'channel.access', action.kind);
  }
  const { rows } = await tx.query<{ id: string; kind: ChannelKind }>(
    'select id,kind from channels where id=$1 and archived_at is null for update',
    [action.id],
  );
  const channel = rows[0];
  if (!channel) throw new ClientError(404, 'missing', { subject: action.id });
  if (action.action === 'import-history') {
    if (channel.kind !== 'whatsapp') throw new ClientError(409, 'closed');
    await requestHistory(tx, workspace, actor, channel.id);
  } else if (action.action === 'channel') {
    if (action.team) {
      const team = await tx.query('select 1 from teams where id=$1 and archived_at is null for share', [
        action.team,
      ]);
      if (!team.rows.length) throw new ClientError(404, 'missing');
    }
    // While its team is archived a channel shows none, and saving that must not undo the team it comes back to.
    await tx.query(
      `update channels h set name=$2,team_id=case when $3::uuid is null and ${teamOf('h')} is null then team_id else $3 end
       where id=$1`,
      [channel.id, action.name, action.team],
    );
    if (action.signature !== undefined) {
      if (channel.kind !== 'email') throw new ClientError(409, 'closed');
      await tx.query("update channels set signature=nullif($2,'') where id=$1", [
        channel.id,
        action.signature,
      ]);
    }
    await tx.query('update conversations set channel=$2 where channel_id=$1', [channel.id, action.name]);
  } else {
    if (channel.kind === 'test') throw new ClientError(409, 'closed');
    await tx.query('update channels set archived_at=now(),asset=null where id=$1', [channel.id]);
    await enqueue(tx, workspace, 'channel.remove', channel.id);
  }
  await audit(tx, workspace, actor, `channel.${action.action}`, action.id);
}

/** Lets go of the number or bot on the message server too, or nobody could connect it again. */
export async function removeChannel({ workspace_id: workspace, subject: id }: Job) {
  const target = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ external_id: string; asked: boolean }>(
      `select external_id,exists (select 1 from meta_grants g where g.channel_id=channels.id
         and g.ended_how in ('permission','deletion')) asked from channels where id=$1 and archived_at is not null`,
      [id],
    );
    const api = await credentialsFor(tx, workspace, 'chatwoot', 'api');
    return rows[0] && api?.secrets[0]
      ? {
          ...rows[0],
          inbox: Number(rows[0].external_id),
          account: Number(api.external_id),
          token: api.secrets[0],
        }
      : null;
  });
  if (!target) return;
  // The person at Meta asked for this, so a server put back from a backup has to do it again.
  if (target.asked) await noteErasure(workspace, id);
  try {
    await new Chatwoot(chatwootServer()).deleteInbox(target.account, target.token, target.inbox);
  } catch (error) {
    if (!(error instanceof ChatwootError && error.status === 404)) throw error;
  }
  await scoped('', workspace, (tx) => clearGrants(tx, id));
}

export async function channelSettings(actor: string, workspace: string, action?: ChannelAction) {
  uuid.parse(workspace);
  if (action?.action === 'sign-in-whatsapp') await signIn(actor, workspace, action);
  else if (action?.action.startsWith('connect-')) await connect(actor, workspace, action as Connect);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      if (action && action.action !== 'sign-in-whatsapp' && !action.action.startsWith('connect-'))
        await change(tx, workspace, actor, action as Change);
      const channels = await tx.query<Omit<ConnectedChannel, 'history'>>(
        `select h.id,h.kind,h.name,h.address,h.state,${teamOf('h')} team_id,h.connected_at,h.snippet,h.signature
           from channels h
           join integrations i on (i.workspace_id,i.id)=(h.workspace_id,h.integration_id)
         where h.archived_at is null and i.status='active' order by h.kind,h.connected_at,h.id`,
      );
      const access = await tx.query<ChannelAccess>(
        'select kind,owner_id "owner",approval,test_account "testAccount" from channel_access',
      );
      const history = await historyFor(tx);
      return {
        ready: !!(await credentialsFor(tx, workspace, 'chatwoot', 'api'))?.secrets[0],
        /** The one address where Meta lets people sign in. */
        signIn: metaSignIn() ? origin : null,
        channels: channels.rows.map((row): ConnectedChannel => ({
          ...row,
          history: history.find(({ channel_id }) => channel_id === row.id) ?? null,
        })),
        access: managedKinds.map(
          (kind): ChannelAccess =>
            access.rows.find((row) => row.kind === kind) ?? {
              kind,
              owner: null,
              approval: 'none',
              testAccount: null,
            },
        ),
      };
    },
    action ? `channel.${action.action}` : 'channel.view',
  );
}
export type ChannelSettings = Awaited<ReturnType<typeof channelSettings>>;
