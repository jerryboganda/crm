import { z } from 'zod';
import type { Transaction } from './db.ts';

const clicks = {
  gclid: 'google',
  gbraid: 'google',
  wbraid: 'google',
  ttclid: 'tiktok',
  msclkid: 'bing',
  // Facebook puts this on every link that leaves it, so it proves the place and not that somebody paid.
  fbclid: 'meta',
} as const;
type LinkClick = keyof typeof clicks;
export type ClickKind = LinkClick | 'ctwa_clid';

export type Touch = {
  source: string;
  medium?: string;
  campaign?: string;
  campaign_ref?: string;
  /** The advert, its set and its campaign, where whoever reported the visit says which id is which. */
  ad_id?: string;
  adset_id?: string;
  ad_campaign_id?: string;
  utm_term?: string;
  utm_content?: string;
  /** The words of the advert or post, and where it stands. */
  headline?: string;
  source_url?: string;
  click_id?: string;
  click_kind?: ClickKind;
  landing?: string;
  evidence: 'platform' | 'link' | 'told';
};

/** What a customer can say when asked how they found the business. */
export const toldSources = [
  'facebook',
  'instagram',
  'tiktok',
  'google',
  'friend',
  'website',
  'other',
] as const;

const part = (value: string | null | undefined, longest: number) =>
  value?.trim().slice(0, longest) || undefined;
/** An address without its query, which can name a person. Undefined when it is no web address. */
export const bare = (address: string | null | undefined) => {
  const url = address ? URL.parse(address) : null;
  return url && ['http:', 'https:'].includes(url.protocol) ? part(url.origin + url.pathname, 500) : undefined;
};
const referral = z.looseObject({
  source_url: z.string().nullish(),
  source_id: z.coerce.string().nullish(),
  source_type: z.string().nullish(),
  ctwa_clid: z.string().nullish(),
  ad_id: z.coerce.string().nullish(),
  ref: z.string().nullish(),
  source: z.string().nullish(),
  headline: z.string().nullish().catch(null),
  ads_context_data: z.looseObject({ ad_title: z.string().nullish() }).nullish().catch(null),
});

const platformOf = (host: string) =>
  /(^|\.)(instagram\.com)$/.test(host)
    ? 'instagram'
    : /(^|\.)(facebook\.com|fb\.me|fb\.com)$/.test(host)
      ? 'facebook'
      : /(^|\.)tiktok\.com$/.test(host)
        ? 'tiktok'
        : undefined;

/**
 * What a messaging platform says about the advert or link that started this chat. WhatsApp names the advert by
 * `source_id`, Messenger and Instagram by `ad_id`, and `ref` is the business's own word in the link.
 */
export function touchFromReferral(
  value: unknown,
  platform: 'facebook' | 'instagram' = 'facebook',
): Touch | null {
  const { data } = referral.safeParse(value);
  if (!data) return null;
  if (data.ad_id || data.source === 'ADS')
    return {
      // One advert can run on both apps, and Meta does not say which of them showed it.
      source: 'meta',
      medium: 'ad',
      campaign: part(data.ref, 200),
      campaign_ref: part(data.ad_id, 200),
      ad_id: part(data.ad_id, 200),
      headline: part(data.ads_context_data?.ad_title, 200),
      evidence: 'platform',
    };
  if (!(data.source_url || data.source_id || data.ctwa_clid))
    return data.ref || data.source === 'SHORTLINK'
      ? { source: platform, medium: 'referral', campaign: part(data.ref, 200), evidence: 'platform' }
      : null;
  const url = data.source_url ? URL.parse(data.source_url) : null;
  const post = data.source_type === 'post';
  const click = part(data.ctwa_clid, 500);
  return {
    source: (url && platformOf(url.hostname)) ?? 'meta',
    medium: post ? 'post' : 'ad',
    campaign_ref: part(data.source_id, 200),
    ad_id: post ? undefined : part(data.source_id, 200),
    headline: part(data.headline, 200),
    source_url: bare(data.source_url),
    click_id: click,
    click_kind: click ? 'ctwa_clid' : undefined,
    evidence: 'platform',
  };
}

/** The names a link may give its campaign, and how much of each is kept. The rest of a query can name a person. */
const tags = {
  utm_source: 60,
  utm_medium: 60,
  utm_campaign: 200,
  utm_id: 200,
  utm_term: 200,
  utm_content: 200,
  campaign_id: 200,
  gad_campaignid: 200,
  adset_id: 200,
  ad_id: 200,
} as const;
const longest: Record<string, number> = {
  ...tags,
  ...Object.fromEntries(Object.keys(clicks).map((name) => [name, 500])),
};

/** The campaign tags of a query, so they can travel on without anything else that stood there. */
export function campaignTags(query: string) {
  const given = new URLSearchParams(query);
  return new URLSearchParams(
    Object.entries(longest).flatMap(([name, length]) => {
      const value = part(given.get(name), length);
      return value ? [[name, value]] : [];
    }),
  );
}

/** An address with nothing in its query but campaign tags, or undefined when it is no web address. */
export function taggedAddress(address: string) {
  const page = bare(address);
  if (!page) return undefined;
  const given = campaignTags(new URL(address).search);
  return given.size ? `${page}?${given}` : page;
}

/** What the page address says about how somebody came to it. */
export function touchFromAddress(address: string | null | undefined): Touch | null {
  const landing = bare(address);
  if (!address || !landing) return null;
  const given = campaignTags(new URL(address).search);
  const tag = (name: string) => given.get(name) ?? undefined;
  const click = (Object.keys(clicks) as LinkClick[]).find((name) => given.has(name));
  const source = tag('utm_source')?.toLowerCase() ?? (click && clicks[click]);
  // A page opened without any tag says that much: nobody sent this visitor.
  if (!source) return { source: 'direct', landing, evidence: 'link' };
  return {
    source,
    medium: tag('utm_medium')?.toLowerCase() ?? (click && click !== 'fbclid' ? 'ad' : undefined),
    campaign: tag('utm_campaign'),
    campaign_ref: tag('utm_id'),
    ad_id: tag('ad_id'),
    adset_id: tag('adset_id'),
    ad_campaign_id: tag('campaign_id') ?? tag('gad_campaignid'),
    utm_term: tag('utm_term'),
    utm_content: tag('utm_content'),
    click_id: click && tag(click),
    click_kind: click,
    landing,
    evidence: 'link',
  };
}

/** What makes two reports the same advert or link. */
const identity = [
  'source',
  'medium',
  'campaign',
  'campaign_ref',
  'ad_id',
  'adset_id',
  'ad_campaign_id',
  'utm_term',
  'utm_content',
  'click_id',
  'evidence',
] as const satisfies (keyof Touch)[];
/** The words and pages around it may differ. */
const columns = [...identity, 'click_kind', 'headline', 'source_url', 'landing'] as const;

/**
 * Notes a visit and answers with its id, or with that of the same visit when it was noted before. A page address stays
 * the same for a whole chat, so it counts once. A report that is `dated` tells of one click, so the same advert opened
 * again later is another visit, and only the same click id or a report within half an hour is a repeat.
 */
export async function recordTouch(
  tx: Transaction,
  workspace: string,
  conversation: string,
  touch: Touch,
  at: string,
  { by = null, dated = touch.evidence === 'platform' }: { by?: string | null; dated?: boolean } = {},
) {
  const place = (name: (typeof columns)[number]) => `$${columns.indexOf(name) + 6}::text`;
  const { rows } = await tx.query<{ id: string }>(
    `with same as (
       select id from touches where conversation_id=$2
         and ${identity.map((name) => `${name} is not distinct from ${place(name)}`).join(' and ')}
         and (not $5::boolean or ${place('click_id')} is not null
           or occurred_at between $3::timestamptz-interval '30 minutes' and $3::timestamptz+interval '30 minutes')
       order by occurred_at desc,id limit 1
     ), noted as (
       insert into touches (workspace_id,conversation_id,occurred_at,recorded_by,${columns.join(',')})
       select $1,$2::uuid,$3::timestamptz,$4,${columns.map(place).join(',')} where not exists (select 1 from same)
       returning id
     ) select id from same union all select id from noted`,
    [workspace, conversation, at, by, dated, ...columns.map((name) => touch[name] ?? null)],
  );
  return rows[0].id;
}

/** What the business's website says about how a customer came to it, noted in the chat of the sale it belongs to. */
export async function noteVisit(
  tx: Transaction,
  workspace: string,
  conversation: string,
  { visit, occurredAt }: { visit?: { address: string; occurredAt?: string }; occurredAt: string },
) {
  const touch = touchFromAddress(visit?.address);
  // Every customer opens the website from somewhere. A visit without a tag would only hide a better one.
  if (!touch || touch.source === 'direct') return;
  const at = Math.min(Date.parse(visit?.occurredAt ?? occurredAt), Date.parse(occurredAt), Date.now());
  await recordTouch(tx, workspace, conversation, touch, new Date(at).toISOString(), {
    dated: !!visit?.occurredAt,
  });
}
