import { z } from 'zod';
import type { Transaction } from './db.ts';

export type Touch = {
  source: string;
  medium?: string;
  campaign?: string;
  campaign_ref?: string;
  click_id?: string;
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
const referral = z.looseObject({
  source_url: z.string().nullish(),
  source_id: z.coerce.string().nullish(),
  source_type: z.string().nullish(),
  ctwa_clid: z.string().nullish(),
  ad_id: z.coerce.string().nullish(),
  ref: z.string().nullish(),
  source: z.string().nullish(),
});

const platformOf = (host: string) =>
  /(^|\.)(instagram\.com)$/.test(host)
    ? 'instagram'
    : /(^|\.)(facebook\.com|fb\.me|fb\.com)$/.test(host)
      ? 'facebook'
      : /(^|\.)tiktok\.com$/.test(host)
        ? 'tiktok'
        : undefined;
const clicks = {
  gclid: 'google',
  gbraid: 'google',
  wbraid: 'google',
  ttclid: 'tiktok',
  msclkid: 'bing',
} as const;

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
      evidence: 'platform',
    };
  if (!(data.source_url || data.source_id || data.ctwa_clid))
    return data.ref || data.source === 'SHORTLINK'
      ? { source: platform, medium: 'referral', campaign: part(data.ref, 200), evidence: 'platform' }
      : null;
  const url = data.source_url ? URL.parse(data.source_url) : null;
  return {
    source: (url && platformOf(url.hostname)) ?? 'meta',
    medium: data.source_type === 'post' ? 'post' : 'ad',
    campaign_ref: part(data.source_id, 200),
    click_id: part(data.ctwa_clid, 500),
    evidence: 'platform',
  };
}

/** What the page address says. Only campaign tags are kept, because the rest of a query can name a person. */
export function touchFromAddress(address: string | null | undefined): Touch | null {
  const url = address ? URL.parse(address) : null;
  if (!url || !['http:', 'https:'].includes(url.protocol)) return null;
  const tag = (name: string) => part(url.searchParams.get(name), name === 'utm_campaign' ? 200 : 60);
  const click = (Object.keys(clicks) as (keyof typeof clicks)[]).find((name) => url.searchParams.get(name));
  const source = tag('utm_source')?.toLowerCase() ?? (click && clicks[click]);
  const landing = part(url.origin + url.pathname, 500);
  // A page opened without any tag says that much: nobody sent this visitor.
  if (!source) return { source: 'direct', landing, evidence: 'link' };
  return {
    source,
    medium: tag('utm_medium')?.toLowerCase() ?? (click && 'ad'),
    campaign: tag('utm_campaign'),
    campaign_ref: part(url.searchParams.get('utm_id'), 200),
    click_id: click && part(url.searchParams.get(click), 500),
    landing,
    evidence: 'link',
  };
}

/** Notes a visit and answers with its id, or with that of the same visit when it was noted before. */
export async function recordTouch(
  tx: Transaction,
  workspace: string,
  conversation: string,
  touch: Touch,
  at: string,
  by: string | null = null,
) {
  // The same advert or link reported with every message is one visit, not many.
  const { rows } = await tx.query<{ id: string }>(
    `with same as (
       select id from touches where conversation_id=$2 and source=$3 and campaign is not distinct from $5
         and campaign_ref is not distinct from $6 and click_id is not distinct from $7 order by occurred_at desc,id limit 1
     ), noted as (
       insert into touches (workspace_id,conversation_id,source,medium,campaign,campaign_ref,click_id,landing,evidence,
         occurred_at,recorded_by)
       select $1,$2::uuid,$3::text,$4,$5::text,$6::text,$7::text,$8,$9,$10,$11 where not exists (select 1 from same)
       returning id
     ) select id from same union all select id from noted`,
    [
      workspace,
      conversation,
      touch.source,
      touch.medium ?? null,
      touch.campaign ?? null,
      touch.campaign_ref ?? null,
      touch.click_id ?? null,
      touch.landing ?? null,
      touch.evidence,
      at,
      by,
    ],
  );
  return rows[0].id;
}
