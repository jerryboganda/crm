import type { Inbox } from './chatwoot.ts';
import type { Transaction } from './db.ts';
import { ClientError } from './http.ts';

export const channelKinds = [
  'whatsapp',
  'instagram',
  'messenger',
  'web',
  'email',
  'telegram',
  'sms',
  'tiktok',
  'test',
] as const;
export type ChannelKind = (typeof channelKinds)[number];

export const testInbox = 'crm-test-inbox';

const kinds: Record<string, ChannelKind> = {
  'Channel::Whatsapp': 'whatsapp',
  'Channel::Instagram': 'instagram',
  'Channel::FacebookPage': 'messenger',
  'Channel::WebWidget': 'web',
  'Channel::Email': 'email',
  'Channel::Telegram': 'telegram',
  'Channel::Sms': 'sms',
  'Channel::TwilioSms': 'sms',
  'Channel::Tiktok': 'tiktok',
};

/** What a customer writes to, and the exact outside account that only one business may hold at a time. */
export function describeInbox(inbox: Inbox) {
  // A Microsoft 365 mailbox is an inbox that the app fills and sends for. To everyone else it is email.
  const mailbox = inbox.additional_attributes?.crm_mailbox?.toLowerCase();
  const kind = mailbox
    ? 'email'
    : inbox.medium === 'whatsapp'
      ? 'whatsapp'
      : (kinds[inbox.channel_type] ?? 'test');
  const owned = {
    whatsapp: inbox.phone_number,
    sms: inbox.phone_number,
    instagram: inbox.instagram_id,
    messenger: inbox.page_id,
    email: mailbox ?? inbox.email?.toLowerCase(),
    telegram: inbox.bot_name?.toLowerCase(),
    tiktok: inbox.business_id,
    web: null,
    test: null,
  }[kind];
  return {
    kind,
    name: inbox.name === testInbox ? null : inbox.name.slice(0, 200),
    address:
      (kind === 'web'
        ? inbox.website_url
        : ['instagram', 'messenger', 'tiktok'].includes(kind)
          ? inbox.name
          : owned
      )?.slice(0, 300) || null,
    asset: owned ? `${kind}:${owned}`.slice(0, 320) : null,
    state: inbox.reauthorization_required ? 'attention' : 'connected',
    greeting: (kind === 'web' && inbox.welcome_tagline?.trim().slice(0, 500)) || null,
  };
}

const isTaken = (error: unknown) =>
  (error as { code?: string; constraint?: string }).code === '23505' &&
  (error as { constraint?: string }).constraint === 'channels_asset';

/** The channel that holds this account at Meta, in whichever business. Ids only, because no query sees them all. */
export const channelAtMeta = async (
  tx: Transaction,
  platform: 'messenger' | 'instagram' | 'whatsapp',
  account: string,
) =>
  (
    await tx.query<{ workspace_id: string; channel_id: string }>(
      'select workspace_id,channel_id from meta_channel($1,$2)',
      [platform, account],
    )
  ).rows[0];

/** The message server does not know that a number is away while its app is set up again on a phone. */
const stateNow = `case when channels.phone_off or exists (select 1 from mail_accounts a
  where (a.workspace_id,a.channel_id)=(channels.workspace_id,channels.id) and a.problem is not null)
  then 'attention' else excluded.state end`;

/** Two businesses can never hold the same number, bot, page or mailbox. The database decides, as no query sees both. */
export async function recordChannel(tx: Transaction, workspace: string, integration: string, inbox: Inbox) {
  const { kind, name, address, asset, state, greeting } = describeInbox(inbox);
  try {
    const { rows } = await tx.query<{ id: string }>(
      `insert into channels (workspace_id,id,integration_id,external_id,kind,name,address,asset,state,snippet,greeting)
       values ($1,gen_random_uuid(),$2,$3,$4,$5,$6,$7,$8,$9,$10)
       on conflict (workspace_id,integration_id,external_id) do update
         set address=excluded.address,asset=excluded.asset,state=${stateNow},snippet=excluded.snippet,greeting=excluded.greeting,
           checks_from=case when channels.asset is distinct from excluded.asset then now() else channels.checks_from end
         where (channels.address,channels.asset,channels.state,channels.snippet,channels.greeting)
           is distinct from (excluded.address,excluded.asset,${stateNow},excluded.snippet,excluded.greeting)
           and channels.archived_at is null
       returning id`,
      [
        workspace,
        integration,
        String(inbox.id),
        kind,
        name,
        address,
        asset,
        state,
        inbox.web_widget_script?.trim() || null,
        greeting,
      ],
    );
    return rows[0]?.id;
  } catch (error) {
    if (isTaken(error)) throw new ClientError(409, 'channelOwned');
    throw error;
  }
}
