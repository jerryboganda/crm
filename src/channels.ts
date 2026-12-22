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
};

/** What a customer writes to, and the exact outside account that only one business may hold at a time. */
export function describeInbox(inbox: Inbox) {
  const kind = inbox.medium === 'whatsapp' ? 'whatsapp' : (kinds[inbox.channel_type] ?? 'test');
  const owned = {
    whatsapp: inbox.phone_number,
    sms: inbox.phone_number,
    instagram: inbox.instagram_id,
    messenger: inbox.page_id,
    email: inbox.email?.toLowerCase(),
    telegram: inbox.bot_name?.toLowerCase(),
    web: null,
    test: null,
  }[kind];
  return {
    kind,
    name: inbox.name === testInbox ? null : inbox.name.slice(0, 200),
    address:
      (kind === 'web'
        ? inbox.website_url
        : kind === 'instagram' || kind === 'messenger'
          ? inbox.name
          : owned
      )?.slice(0, 300) || null,
    asset: owned ? `${kind}:${owned}`.slice(0, 320) : null,
    state: inbox.reauthorization_required ? 'attention' : 'connected',
  };
}

const isTaken = (error: unknown) =>
  (error as { code?: string; constraint?: string }).code === '23505' &&
  (error as { constraint?: string }).constraint === 'channels_asset';

/** Two businesses can never hold the same number, bot, page or mailbox. The database decides, as no query sees both. */
export async function recordChannel(tx: Transaction, workspace: string, integration: string, inbox: Inbox) {
  const { kind, name, address, asset, state } = describeInbox(inbox);
  try {
    const { rows } = await tx.query<{ id: string }>(
      `insert into channels (workspace_id,id,integration_id,external_id,kind,name,address,asset,state,snippet)
       values ($1,gen_random_uuid(),$2,$3,$4,$5,$6,$7,$8,$9)
       on conflict (workspace_id,integration_id,external_id) do update
         set address=excluded.address,asset=excluded.asset,state=excluded.state,snippet=excluded.snippet
         where (channels.address,channels.asset,channels.state,channels.snippet)
           is distinct from (excluded.address,excluded.asset,excluded.state,excluded.snippet)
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
      ],
    );
    return rows[0]?.id;
  } catch (error) {
    if (isTaken(error)) throw new ClientError(409, 'channelOwned');
    throw error;
  }
}
