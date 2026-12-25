import { createHash, createHmac } from 'node:crypto';
import { z } from 'zod';
import { channelAtMeta } from './channels.ts';
import type { WireMessage } from './chatwoot.ts';
import { chatwootPlatform } from './config.ts';
import { scoped, type Transaction } from './db.ts';
import { ClientError } from './http.ts';
import { metaSecret } from './meta-access.ts';
import { touchFromReferral } from './touches.ts';

/** Which story, advert or link a customer's message is about. */
export type MessageContext = {
  kind: 'story_reply' | 'story_mention' | 'ad' | 'post' | 'link';
  title?: string;
  url?: string;
};
/** An advert that nobody wrote about by then has brought no customer, and Meta stops repeating itself much sooner. */
export const heldDays = 7;
/** Meta gives up on an answer after a few seconds and sends the delivery again later. */
const patience = 6_000;

const id = z.coerce.string();
const someone = z.looseObject({ id }).optional();
const said = z.looseObject({
  mid: z.string().min(1).max(500).optional(),
  is_echo: z.boolean().optional(),
  referral: z.looseObject({}).optional().catch(undefined),
  reply_to: z
    .looseObject({ story: z.looseObject({ id: id.optional(), url: z.string().optional() }).optional() })
    .optional()
    .catch(undefined),
  attachments: z
    .array(
      z.looseObject({
        type: z.string().optional(),
        payload: z.looseObject({ url: z.string().optional() }).nullish(),
      }),
    )
    .optional()
    .catch(undefined),
});
const inMessenger = z.looseObject({
  sender: someone,
  recipient: someone,
  timestamp: z.number().positive().optional(),
  message: said.optional(),
  referral: z.looseObject({}).optional(),
  postback: z
    .looseObject({ mid: z.string().max(500).optional(), referral: z.looseObject({}).optional() })
    .optional(),
});
const inWhatsapp = z.looseObject({
  metadata: z.looseObject({ display_phone_number: z.string() }),
  messages: z
    .array(
      z.looseObject({
        id: z.string().min(1).max(500),
        from: z.string().optional(),
        timestamp: z.coerce.number().positive().optional(),
        referral: z.looseObject({}).optional().catch(undefined),
      }),
    )
    .optional(),
});
export type MetaEntry = {
  id: string;
  messaging?: unknown[];
  standby?: unknown[];
  changes?: { field: string; value?: unknown }[];
};

const https = (value: unknown) => {
  const url = typeof value === 'string' && value.length <= 2000 ? URL.parse(value) : null;
  return url?.protocol === 'https:' ? url.href : undefined;
};
const words = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, 200) : undefined;
const compact = (context: MessageContext): MessageContext =>
  Object.fromEntries(Object.entries(context).filter(([, value]) => value !== undefined)) as MessageContext;

/** The same words for both shapes Meta uses: one on WhatsApp, the other on Messenger and Instagram. */
export function contextFromReferral(value: unknown): MessageContext | null {
  const touch = touchFromReferral(value);
  if (!touch) return null;
  const told = value as Record<string, unknown>;
  const ad = (told.ads_context_data ?? {}) as Record<string, unknown>;
  return compact({
    kind: touch.medium === 'ad' ? 'ad' : touch.medium === 'post' ? 'post' : 'link',
    title: words(told.headline) ?? words(ad.ad_title) ?? words(told.ref),
    url: https(told.source_url),
  });
}

/** What the message server itself says about the story or advert behind a message. */
export function contextOf(message: WireMessage): MessageContext | null {
  const { referral, image_type: about } = message.content_attributes ?? {};
  const story = (type: string) => message.attachments?.find(({ file_type }) => file_type === type);
  if (about === 'ig_story_reply')
    return compact({ kind: 'story_reply', url: https(story('ig_story')?.external_url) });
  if (about === 'story_mention' || story('story_mention'))
    return compact({ kind: 'story_mention', url: https(story('story_mention')?.external_url) });
  return contextFromReferral(referral);
}

type Told = { referral?: object; story?: MessageContext };
type Notice = {
  platform: 'messenger' | 'instagram' | 'whatsapp';
  account: string;
  person: string | null;
  message: string | null;
  at: Date;
  told: Told | null;
};

function storyIn({ reply_to, attachments }: z.infer<typeof said>): MessageContext | undefined {
  const answered = reply_to?.story;
  if (answered) return compact({ kind: 'story_reply', url: https(answered.url) });
  const mention = attachments?.find(({ type }) => type === 'story_mention');
  return mention && compact({ kind: 'story_mention', url: https(mention.payload?.url) });
}

/** The customers' messages and referrals in one delivery. What the business itself sent is left out. */
function noticesIn(object: string, entries: MetaEntry[]): Notice[] {
  const now = Date.now();
  const at = (stamp: number | undefined, unit = 1) => new Date(Math.min(now, stamp ? stamp * unit : now));
  if (object === 'whatsapp_business_account')
    return entries.flatMap(({ changes = [] }) =>
      changes.flatMap(({ field, value }) => {
        const { data } = inWhatsapp.safeParse(field === 'messages' ? value : null);
        const account = `+${data?.metadata.display_phone_number.replace(/\D/g, '')}`;
        return (data?.messages ?? []).map((one): Notice => ({
          platform: 'whatsapp',
          account,
          person: one.from ?? null,
          message: one.id,
          at: at(one.timestamp, 1000),
          told: one.referral ? { referral: one.referral } : null,
        }));
      }),
    );
  return entries.flatMap(({ id: account, messaging = [], standby = [] }) =>
    [...messaging, ...standby].flatMap((one): Notice[] => {
      const { data } = inMessenger.safeParse(one);
      if (!data?.sender || data.message?.is_echo || data.sender.id === account) return [];
      const { message, postback } = data;
      const referral = message?.referral ?? postback?.referral ?? data.referral;
      const story = message && storyIn(message);
      if (!referral && !message?.mid) return [];
      return [
        {
          platform: object === 'instagram' ? 'instagram' : 'messenger',
          account,
          person: data.sender.id.slice(0, 100),
          message: message?.mid ?? null,
          at: at(data.timestamp),
          told: referral || story ? { ...(referral && { referral }), ...(story && { story }) } : null,
        },
      ];
    }),
  );
}

/**
 * Holds what each customer's message is about until the message itself comes back from the message server. A referral
 * without a message waits for the next one of the same person.
 */
async function hold({ platform, account, person, message, at, told }: Notice) {
  // On WhatsApp the referral travels with the message, and nothing ever waits for a person.
  if (!told && platform === 'whatsapp') return;
  const home = await scoped('', '', (tx) => channelAtMeta(tx, platform, account));
  if (!home) return;
  const { workspace_id: workspace, channel_id: channel } = home;
  await scoped('', workspace, async (tx) => {
    if (told)
      await tx.query(
        `insert into meta_events (workspace_id,channel_id,digest,person,message_ref,details,happened_at)
         values ($1,$2,$3,$4,$5,$6,$7) on conflict do nothing`,
        [
          workspace,
          channel,
          createHash('sha256')
            .update(JSON.stringify([platform, account, person, message, at.getTime(), told]))
            .digest('hex'),
          person,
          message,
          told,
          at.toISOString(),
        ],
      );
    if (message && person)
      await tx.query(
        `update meta_events set message_ref=$3 where channel_id=$1 and person=$2 and message_ref is null
           and used_at is null and happened_at<=$4 and received_at>now()-interval '${heldDays} days'`,
        [channel, person, message, at.toISOString()],
      );
  });
}

/** What Meta said about this message. Each note serves once, and then keeps neither the person nor the words. */
export async function takeNotes(tx: Transaction, channel: string, message: string) {
  const { rows } = await tx.query<{ details: Told }>(
    'select details from meta_events where channel_id=$1 and message_ref=$2 and used_at is null order by happened_at,id for update',
    [channel, message],
  );
  if (rows.length)
    await tx.query(
      `update meta_events set used_at=now(),details=null,person=null,message_ref=null
       where channel_id=$1 and message_ref=$2 and used_at is null`,
      [channel, message],
    );
  const referrals = rows.flatMap(({ details }) => details.referral ?? []);
  const story = rows.find(({ details }) => details.story)?.details.story ?? null;
  return { referrals, context: story ?? referrals.map(contextFromReferral).find(Boolean) ?? null };
}

export const forgetHeld = (tx: Transaction) =>
  tx.query(`delete from meta_events where received_at<now()-interval '${heldDays} days'`);

const busy = (entry: MetaEntry) => !!(entry.messaging?.length || entry.standby?.length);
/** Where the pinned message server listens for each kind of delivery. A WhatsApp number has an address of its own. */
function doorsFor(object: string, entries: MetaEntry[]) {
  if (object === 'page') return entries.some(busy) ? ['/bot'] : [];
  if (object === 'instagram') return entries.some(busy) ? ['/webhooks/instagram'] : [];
  if (object !== 'whatsapp_business_account') return [];
  const phones = entries.flatMap(({ changes = [] }) =>
    changes.flatMap(({ field, value }) => {
      if (field === 'account_update') return [];
      const { data } = inWhatsapp.safeParse(value);
      return data ? data.metadata.display_phone_number.replace(/\D/g, '') : [];
    }),
  );
  return [...new Set(phones)].map((phone) => `/webhooks/whatsapp/${encodeURIComponent(`+${phone}`)}`);
}

/**
 * Passes a checked delivery on as it came, signed again with the same secret because the message server's two
 * addresses each look for another signature.
 */
async function passOn(door: string, raw: string) {
  const sign = (hash: string) => `${hash}=${createHmac(hash, metaSecret()).update(raw).digest('hex')}`;
  const answer = await fetch(`${chatwootPlatform()!.url}${door}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-hub-signature': sign('sha1'),
      'x-hub-signature-256': sign('sha256'),
    },
    body: raw,
    redirect: 'error',
    signal: AbortSignal.timeout(patience),
  });
  if (!answer.ok) throw new Error(`The message server answered ${answer.status}`);
}

/**
 * Takes the messages in one delivery. The message server gets each delivery once. While it does not answer, Meta is
 * told so and sends the delivery again, for a day and a half, so no message is lost and none is kept here.
 */
export async function takeMessages(object: string, entries: MetaEntry[], raw: string) {
  const doors = chatwootPlatform() ? doorsFor(object, entries) : [];
  if (!doors.length) return true;
  const digest = createHash('sha256').update(raw).digest('hex');
  const before = await scoped('', '', async (tx) => {
    await tx.query(`delete from meta_deliveries where tried_at<now()-interval '${heldDays} days'`);
    const mine = await tx.query(
      `insert into meta_deliveries (digest) values ($1) on conflict (digest) do update set tried_at=now()
         where meta_deliveries.passed_at is null and meta_deliveries.tried_at<now()-interval '10 seconds' returning 1`,
      [digest],
    );
    if (mine.rows.length) return null;
    const { rows } = await tx.query<{ passed: boolean }>(
      'select passed_at is not null passed from meta_deliveries where digest=$1',
      [digest],
    );
    return rows[0] ?? { passed: false };
  });
  if (before?.passed) return false;
  // Another try has it, and nobody knows yet how that one ends. Meta asks again instead of believing it is done.
  if (before) throw new ClientError(503, 'unavailable');
  try {
    // First what belongs to the messages, so that it is here when the message server reports them.
    // An advert that cannot be kept is lost, but never the message it came with.
    for (const notice of noticesIn(object, entries))
      await hold(notice).catch(() => console.error('What a delivery from Meta was about could not be kept'));
    await Promise.all(doors.map((door) => passOn(door, raw)));
  } catch (error) {
    console.error('A delivery from Meta was not passed on', error instanceof Error ? error.message : '');
    await scoped('', '', (tx) =>
      tx.query('delete from meta_deliveries where digest=$1 and passed_at is null', [digest]),
    );
    throw new ClientError(503, 'unavailable');
  }
  await scoped('', '', (tx) =>
    tx.query('update meta_deliveries set passed_at=now() where digest=$1', [digest]),
  );
  return true;
}
