import { renewCalls, switchCalls } from './calls.ts';
import { isIP } from 'node:net';
import { z } from 'zod';
import { audit, membership, teamOf } from './access.ts';
import {
  accountOf,
  channelIdOf,
  recordNew,
  recordPlan,
  requireOwner,
  settlePlan,
  updateLive,
  type NumberPlan,
} from './channel-account.ts';
import {
  checklistsFor,
  checkSteps,
  recordCheck,
  restartChecks,
  type Checked,
  type Checklist,
} from './channel-checks.ts';
import type { ChannelKind } from './channels.ts';
import { Chatwoot, ChatwootError } from './chatwoot.ts';
import {
  allowsMeta,
  chatwootPublic,
  chatwootServer,
  metaSignIn,
  pagesSignIn,
  telegramApi,
} from './config.ts';
import { origin, scoped, type Transaction } from './db.ts';
import { senderIdentity } from './email.ts';
import { historyFor, requestHistory, type HistoryImport } from './history.ts';
import { ClientError, uuid } from './http.ts';
import { credentialsFor } from './integrations.ts';
import { enqueue, type Job } from './jobs.ts';
import { forgetMailbox, mailConnect, redirectPath, startMicrosoft } from './microsoft.ts';
import { call } from './outbound.ts';
import { clearGrants, recordGrant } from './meta-access.ts';
import { connectPage, offerPages, renewPage, type OfferedPages } from './meta-pages.ts';
import { assertRoom } from './platform/usage.ts';
import { noteErasure } from './recover.ts';

export const managedKinds = [
  'whatsapp',
  'instagram',
  'messenger',
  'web',
  'email',
  'telegram',
  'tiktok',
] as const;
export type ManagedKind = (typeof managedKinds)[number];
/** The day somebody last read what TikTok and the message server ask for. The screen says what they found. */
const tiktokChecked = '2026-12-25';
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
const code = z.string().min(1).max(4000);
const numberPlan: z.ZodType<NumberPlan> = z.discriminatedUnion('use', [
  z.object({ use: z.literal('stays') }),
  z.object({ use: z.literal('unused') }),
  z.object({
    use: z.literal('moves'),
    approvedBy: z.string().trim().min(1).max(100),
    agreed: z.literal(true),
  }),
]);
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
    /** Renews the key of a bot that is already here. */
    channel: uuid.optional(),
    /** The owner agreed that whatever receives this bot's messages now stops receiving them. */
    takeOver: z.literal(true).optional(),
  }),
  mailConnect,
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
    number: numberPlan,
  }),
  z.object({
    action: z.literal('sign-in-whatsapp'),
    code,
    businessAccountId: digits,
    phoneNumberId: digits.nullable(),
    phoneApp: z.boolean(),
    channel: uuid.nullable(),
    /** Asked for every number whose use on a phone nobody has told yet. */
    number: numberPlan.optional(),
  }),
  z.object({ action: z.literal('list-pages'), code }),
  z.object({ action: z.literal('sign-in-page'), ticket: z.string().min(1).max(8000), page: digits }),
  z.object({ action: z.literal('renew-page'), code, channel: uuid }),
  z.object({ action: z.literal('channel-greeting'), id: uuid, greeting: z.string().trim().max(200) }),
  z.object({ action: z.literal('channel-number'), id: uuid, number: numberPlan }),
  z.object({
    action: z.literal('check-channel'),
    id: uuid,
    step: z.enum(checkSteps),
    surface: z.literal('instagram').nullable(),
    worked: z.boolean(),
    note: z.string().trim().max(500),
  }),
  z.object({
    action: z.literal('restart-checks'),
    id: uuid,
    surface: z.literal('instagram').nullable().default(null),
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
  z.object({ action: z.literal('channel-calls'), id: uuid, on: z.boolean() }),
  z.object({
    action: z.literal('channel-access'),
    kind: z.enum(managedKinds),
    owner: z.string().min(1).max(100).nullable(),
    approval: z.enum(approvals),
    testAccount: z.string().trim().max(200),
    /** Why the provider has not agreed. It is dated the day it is written. */
    reason: z.string().trim().max(500).optional(),
  }),
  z.object({ action: z.literal('import-history'), id: uuid, agreed: z.literal(true) }),
]);
type ChannelAction = z.infer<typeof channelAction>;
type Connect = Exclude<
  Extract<ChannelAction, { action: `connect-${string}` }>,
  { action: 'connect-microsoft' }
>;
type SignIn = Extract<ChannelAction, { action: 'sign-in-whatsapp' }>;
type Greeting = Extract<ChannelAction, { action: 'channel-greeting' }>;
type PageAction = Extract<ChannelAction, { action: 'list-pages' | 'sign-in-page' | 'renew-page' }>;
type Microsoft = Extract<ChannelAction, { action: 'connect-microsoft' }>;
type Change = Exclude<ChannelAction, Connect | Microsoft | SignIn | Greeting | PageAction>;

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
  greeting: string | null;
  phone_use: NumberPlan['use'] | null;
  /** Who agreed that the number leaves its phone, while it counts as moved. */
  move: { approver: string; at: string } | null;
  /** The app is being set up again on a phone, and Meta sends nothing here meanwhile. */
  phone_off: boolean;
  /** Staff answer this number's WhatsApp calls here. */
  calls: boolean;
  /** Set for a mailbox at Microsoft 365, which a sign-in there connects. */
  microsoft: { tenant: string; client_id: string; problem: string | null } | null;
  /** The Instagram account that writes through this Page. */
  linked_name: string | null;
  linked: boolean;
  /** Only a Page: whether Meta reports the advert or link that a customer came from. */
  referrals: boolean;
  checks: Checklist[];
};
export type ChannelAccess = {
  kind: ManagedKind;
  owner: string | null;
  approval: (typeof approvals)[number];
  testAccount: string | null;
  reason?: string;
  checkedOn?: string;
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

/** The channel that these details already belong to. Connecting it again changes its key and keeps its chats. */
async function liveInbox(tx: Transaction, action: Connect) {
  const [kind, address, id] =
    action.action === 'connect-email'
      ? ['email', action.address, null]
      : action.action === 'connect-whatsapp'
        ? ['whatsapp', action.phone, null]
        : ['telegram', null, action.action === 'connect-telegram' ? (action.channel ?? null) : null];
  const { rows } = await tx.query<{ external_id: string }>(
    'select external_id from channels where kind=$1 and (address=$2 or id=$3) and archived_at is null',
    [kind, address, id],
  );
  if (id && !rows[0]) throw new ClientError(404, 'missing');
  return rows[0] && Number(rows[0].external_id);
}

/**
 * A bot sends its messages to one address only, so adding it here silently takes it from whatever uses it now. A bot that
 * asks Telegram for its messages instead shows no address, which is why the form warns as well.
 */
async function assertBotFree(token: string) {
  const base = telegramApi();
  let webhook: string;
  try {
    const address = `${base}/bot${token}/getWebhookInfo`;
    const { status, body } = await call(address, {}, { trusted: new URL(base).origin, maximum: 64_000 });
    if (status === 401 || status === 404) throw new ClientError(409, 'channelRefused');
    if (status !== 200) throw new Error('Telegram did not answer');
    webhook = z.object({ result: z.object({ url: z.string() }) }).parse(JSON.parse(body.toString()))
      .result.url;
  } catch (error) {
    // Nothing else is passed on, because the address holds the bot's token.
    throw error instanceof ClientError ? error : new ClientError(503, 'channelUnknown');
  }
  const ours = chatwootPublic();
  if (webhook && (!ours || new URL(webhook).origin !== new URL(ours).origin))
    throw new ClientError(409, 'botInUse');
}

async function connect(actor: string, workspace: string, action: Connect) {
  const number = action.action === 'connect-whatsapp' ? action : null;
  const target = await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      const live = await liveInbox(tx, action);
      if (!live) await assertRoom(tx, workspace, number ? 'number' : 'channel');
      const { sender_name, name } = await membership(tx, workspace, actor);
      return {
        ...(await accountOf(tx, workspace)),
        business: sender_name ?? name,
        live,
        move: number && (await recordPlan(tx, workspace, actor, number.number, number.phone, null)),
      };
    },
    `channel.${action.action}`,
  );
  const { account, token, integration, business, live } = target;
  if (action.action === 'connect-telegram' && !action.takeOver) await assertBotFree(action.token);
  const server = new Chatwoot(chatwootServer());
  try {
    // A second click after a lost answer finds the website that the first one added.
    let earlier =
      live || action.action === 'connect-web'
        ? (await server.inboxes(account, token)).find(({ id, website_url }) =>
            action.action === 'connect-web' ? website_url === action.site : id === live,
          )
        : undefined;
    if (live) {
      const { type: _, phone_number: __, provider: ___, ...settings } = provider(action);
      const verify = earlier?.provider_config?.webhook_verify_token;
      // Meta knows the number by this word, and new keys must not make the message server forget it.
      if (settings.provider_config && verify)
        settings.provider_config = { ...settings.provider_config, webhook_verify_token: verify };
      await updateLive(target, live, { channel: settings });
      earlier = (await server.inboxes(account, token)).find(({ id }) => id === live);
    }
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
      const over = await recordNew(
        tx,
        workspace,
        integration,
        inbox,
        !live && (number ? 'number' : 'channel'),
      );
      if (over) return over;
      const channel = await channelIdOf(tx, integration, inbox.id);
      if (number && channel) await settlePlan(tx, channel, number.number.use, target.move);
      await audit(tx, workspace, actor, live ? 'channel.renewed' : 'channel.connected', String(inbox.id));
      return null;
    });
    if (refused) throw new ClientError(409, refused);
  } catch (error) {
    if (error instanceof ChatwootError)
      throw new ClientError(error.refused ? 409 : 503, error.refused ? 'channelRefused' : 'channelUnknown');
    throw error;
  }
}

/** Changes the words above the website chat, there first, so this app never shows words that visitors do not see. */
async function greet(actor: string, workspace: string, { id, greeting }: Greeting) {
  const target = await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      const { rows } = await tx.query<{ external_id: string }>(
        "select external_id from channels where id=$1 and kind='web' and archived_at is null",
        [id],
      );
      if (!rows[0]) throw new ClientError(404, 'missing');
      return { ...(await accountOf(tx, workspace)), inbox: Number(rows[0].external_id) };
    },
    'channel.greeting',
  );
  try {
    await updateLive(target, target.inbox, { channel: { welcome_tagline: greeting } });
  } catch (error) {
    if (error instanceof ClientError) throw error;
    const refused = error instanceof ChatwootError && error.refused;
    throw new ClientError(refused ? 409 : 503, refused ? 'channelRefused' : 'channelUnknown');
  }
  await scoped(actor, workspace, async (tx) => {
    await tx.query("update channels set greeting=nullif($2,'') where id=$1", [id, greeting]);
    await audit(tx, workspace, actor, 'channel.greeting', id);
  });
}

/** Connects a number, or renews the key of one already here. Meta's code works once and only for some minutes. */
async function signIn(actor: string, workspace: string, action: SignIn) {
  const target = await scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      if (!allowsMeta(workspace) || !metaSignIn()) throw new ClientError(409, 'signInOff');
      if (!action.channel) await assertRoom(tx, workspace, 'number');
      const { rows } = await tx.query<{ external_id: string; phone_use: NumberPlan['use'] | null }>(
        "select external_id,phone_use from channels where id=$1 and kind='whatsapp' and archived_at is null",
        [action.channel],
      );
      if (action.channel && !rows[0]) throw new ClientError(404, 'missing');
      const use = action.number?.use ?? rows[0]?.phone_use;
      if (!use) throw new ClientError(409, 'numberAsk');
      return { ...(await accountOf(tx, workspace)), use, inbox: rows[0] && Number(rows[0].external_id) };
    },
    'channel.sign-in-whatsapp',
  );
  // In Meta's window the number was taken off its phone, although the owner said that it stays there. Nothing is
  // registered before this app passes the code on, so the phone goes on working.
  if (target.use === 'stays' && !action.phoneApp) throw new ClientError(409, 'numberWouldMove');
  const move =
    action.number &&
    !action.phoneApp &&
    (await scoped(actor, workspace, (tx) =>
      recordPlan(tx, workspace, actor, action.number!, null, action.channel),
    ));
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
      await tx.query('update channels set phone_off=false where integration_id=$1 and external_id=$2', [
        integration,
        String(inbox.id),
      ]);
      const over = await recordNew(tx, workspace, integration, inbox, !target.inbox && 'number');
      if (over) return over;
      await recordGrant(tx, workspace, integration, inbox, true);
      const channel = await channelIdOf(tx, integration, id);
      const use = action.phoneApp ? 'stays' : action.number?.use;
      if (channel && use) await settlePlan(tx, channel, use, move || null);
      await audit(tx, workspace, actor, target.inbox ? 'channel.renewed' : 'channel.connected', String(id));
    });
    if (refused) throw new ClientError(409, refused);
  } catch (error) {
    if (error instanceof ClientError) throw error;
    // A lost answer may hide a number that joined. The next catch-up adds it.
    if (error instanceof ChatwootError && error.refused) throw new ClientError(409, 'signInRefused');
    throw new ClientError(503, 'signInUnknown');
  }
}

async function apply(tx: Transaction, workspace: string, actor: string, action: Change) {
  if (action.action === 'channel-access') {
    if (action.owner) {
      const { rows } = await tx.query(
        'select 1 from memberships where workspace_id=$1 and user_id=$2 and revoked_at is null for share',
        [workspace, action.owner],
      );
      if (!rows.length) throw new ClientError(404, 'missing');
    }
    await tx.query(
      `insert into channel_access as a (workspace_id,kind,owner_id,approval,test_account,reason,checked_on)
       select $1,$2,$3,$4,$5,nullif($6::text,''),case when $6::text<>'' then (now() at time zone time_zone)::date end
         from workspaces where id=$1
       on conflict (workspace_id,kind) do update set owner_id=excluded.owner_id,approval=excluded.approval,
         test_account=excluded.test_account,updated_at=now(),reason=case when $6::text is null then a.reason else excluded.reason end,
         checked_on=case when $6::text is null then a.checked_on else excluded.checked_on end`,
      [
        workspace,
        action.kind,
        action.owner,
        action.approval,
        action.testAccount || null,
        action.reason ?? null,
      ],
    );
    return audit(tx, workspace, actor, 'channel.access', action.kind);
  }
  const { rows } = await tx.query<Checked>(
    'select id,kind,address,linked_id,linked_name,checks_from,linked_checks_from from channels where id=$1 and archived_at is null for update',
    [action.id],
  );
  const channel = rows[0];
  if (!channel) throw new ClientError(404, 'missing', { subject: action.id });
  if (action.action === 'check-channel') return recordCheck(tx, workspace, actor, channel, action);
  if (action.action === 'restart-checks') await restartChecks(tx, channel.id, action.surface);
  else if (action.action === 'channel-number') {
    if (channel.kind !== 'whatsapp') throw new ClientError(409, 'closed');
    const move = await recordPlan(tx, workspace, actor, action.number, channel.address, channel.id);
    await settlePlan(tx, channel.id, action.number.use, move);
  } else if (action.action === 'import-history') {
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
  // Meta delivers straight to the message server again before that forgets the number. A refusal does not hold up
  // the removal, which takes the number away altogether.
  await switchCalls(null, workspace, id, false).catch((error) => console.error('Calls stayed on', error));
  // The person at Meta asked for this, so a server put back from a backup has to do it again.
  if (target.asked) await noteErasure(workspace, id);
  try {
    await new Chatwoot(chatwootServer()).deleteInbox(target.account, target.token, target.inbox);
  } catch (error) {
    if (!(error instanceof ChatwootError && error.status === 404)) throw error;
  }
  await scoped('', workspace, async (tx) => {
    await clearGrants(tx, id);
    await forgetMailbox(tx, id);
  });
}

export async function channelSettings(
  actor: string,
  workspace: string,
  action?: ChannelAction,
  /** The address the person is on, where Microsoft sends them back. */
  from = origin,
) {
  uuid.parse(workspace);
  let offered: OfferedPages | undefined;
  let signInAt: string | undefined;
  let change: Change | undefined;
  switch (action?.action) {
    case undefined:
      break;
    case 'connect-microsoft':
      signInAt = await startMicrosoft(actor, workspace, action, from);
      break;
    case 'sign-in-whatsapp':
      await signIn(actor, workspace, action);
      await renewCalls(actor, workspace);
      break;
    case 'channel-calls':
      await switchCalls(actor, workspace, action.id, action.on);
      break;
    case 'list-pages':
      offered = await offerPages(actor, workspace, action.code);
      break;
    case 'sign-in-page':
      await connectPage(actor, workspace, action.ticket, action.page);
      break;
    case 'renew-page':
      await renewPage(actor, workspace, action.code, action.channel);
      break;
    case 'channel-greeting':
      await greet(actor, workspace, action);
      break;
    case 'connect-web':
    case 'connect-telegram':
    case 'connect-email':
    case 'connect-whatsapp':
      await connect(actor, workspace, action);
      if (action.action === 'connect-whatsapp') await renewCalls(actor, workspace);
      break;
    default:
      change = action;
  }
  return scoped(
    actor,
    workspace,
    async (tx) => {
      await requireOwner(tx, workspace, actor);
      if (change) await apply(tx, workspace, actor, change);
      const channels = await tx.query<
        Omit<ConnectedChannel, 'history' | 'checks' | 'linked' | 'referrals'> &
          Checked & { referrals: boolean }
      >(
        `select h.id,h.kind,h.name,h.address,h.state,${teamOf('h')} team_id,h.connected_at,h.snippet,h.signature,
             h.greeting,h.phone_use,h.phone_off,
             (select json_build_object('tenant',a.tenant,'client_id',a.client_id,'problem',a.problem)
               from mail_accounts a where a.channel_id=h.id) microsoft,
             exists (select 1 from call_lines l where l.channel_id=h.id and l.state='on') calls,
             case when h.phone_use='moves' then (select json_build_object('approver',m.approver,'at',m.recorded_at) from number_moves m
               where m.channel_id=h.id order by m.recorded_at desc limit 1) end move,h.linked_id,h.linked_name,h.referrals_at is not null referrals,h.checks_from,h.linked_checks_from
           from channels h
           join integrations i on (i.workspace_id,i.id)=(h.workspace_id,h.integration_id)
         where h.archived_at is null and i.status='active' order by h.kind,h.connected_at,h.id`,
      );
      const access = await tx.query<ChannelAccess>(
        `select kind,owner_id "owner",approval,test_account "testAccount",reason,checked_on::text "checkedOn" from channel_access`,
      );
      const history = await historyFor(tx);
      const listed: ConnectedChannel[] = [];
      for (const { linked_id, checks_from, linked_checks_from, ...row } of channels.rows)
        listed.push({
          ...row,
          linked: !!linked_id,
          history: history.find(({ channel_id }) => channel_id === row.id) ?? null,
          checks: await checklistsFor(tx, { ...row, linked_id, checks_from, linked_checks_from }),
        });
      return {
        ready: !!(await credentialsFor(tx, workspace, 'chatwoot', 'api'))?.secrets[0],
        /** The one address where Meta lets people sign in. */
        signIn: allowsMeta(workspace) && metaSignIn() ? origin : null,
        pageSignIn: allowsMeta(workspace) && pagesSignIn() ? origin : null,
        channels: listed,
        access: managedKinds.map((kind): ChannelAccess => {
          const row = access.rows.find((one) => one.kind === kind);
          const checkedOn = row?.checkedOn ?? (kind === 'tiktok' ? tiktokChecked : undefined);
          return {
            kind,
            owner: row?.owner ?? null,
            approval: row?.approval ?? 'none',
            testAccount: row?.testAccount ?? null,
            ...(row?.reason && { reason: row.reason }),
            ...(checkedOn && { checkedOn }),
          };
        }),
        /** Only right after a sign-in with Meta: the Pages to choose from. */
        ...(offered && { offered }),
        /** Only right after asking for it: Microsoft's sign-in page. */
        ...(signInAt && { signInAt }),
        /** What the owner registers at Microsoft as the address to come back to. */
        microsoftReturn: `${from}${redirectPath}`,
      };
    },
    action ? `channel.${action.action}` : 'channel.view',
  );
}
export type ChannelSettings = Awaited<ReturnType<typeof channelSettings>>;
