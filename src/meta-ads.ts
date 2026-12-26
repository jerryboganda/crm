import { z } from 'zod';
import { ask, MetaCommentError } from './meta-comments.ts';
import { currencyDigits } from './money.ts';
import { isZone } from './zones.ts';

/**
 * What Meta's Insights API says about the adverts of one account, following its documentation as read on 2026-12-26.
 * Only reading: nothing here can change an advert or what it may cost.
 */
export type AdAccountLook = { name: string; currency: string; zone: string };
export type AdDay = {
  campaign: { id: string; name: string };
  set: { id: string; name: string };
  ad: { id: string; name: string };
  day: string;
  currency: string;
  amount: number;
  conversations: number;
  purchases: number;
  purchase_value: number;
};

const clip = (value: string) => value.trim().slice(0, 200).trim();
const look = z.looseObject({
  name: z.string().nullish(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  timezone_name: z.string(),
});

export async function lookAtAccount(account: string, key: string): Promise<AdAccountLook> {
  const { name, currency, timezone_name } = await ask(look, 'GET', `act_${account}`, key, {
    query: { fields: 'name,currency,timezone_name' },
  });
  // Without the zone or the currency nobody could say what a day or an amount means.
  if (!isZone(timezone_name) || !Intl.supportedValuesOf('currency').includes(currency))
    throw new MetaCommentError('refused', 0);
  return { name: clip(name ?? '') || account, currency, zone: timezone_name };
}

const id = z.coerce.string().regex(/^\d{1,40}$/);
const amount = z.coerce.number().min(0).max(1e10);
const counted = z.array(z.looseObject({ action_type: z.string(), value: amount.catch(0) })).optional();
const line = z.looseObject({
  ...{ campaign_id: id, adset_id: id, ad_id: id, date_start: z.iso.date() },
  ...{ campaign_name: z.string().nullish(), adset_name: z.string().nullish(), ad_name: z.string().nullish() },
  account_currency: z.string().regex(/^[A-Z]{3}$/),
  spend: amount.optional(),
  actions: counted,
  action_values: counted,
  hourly_stats_aggregated_by_advertiser_time_zone: z
    .string()
    .regex(/^\d{2}:/)
    .optional(),
});
type Line = z.infer<typeof line>;
const page = z.object({
  data: z.array(line),
  paging: z
    .looseObject({ next: z.string().optional(), cursors: z.looseObject({ after: z.string() }).optional() })
    .optional(),
});

/** Meta says this when an answer would be too long. A shorter span helps. */
export const tooMuch = (error: unknown) =>
  error instanceof MetaCommentError && error.code === 100 && error.detail === 1487534;

/** Without this list Meta leaves out what deleted and archived adverts cost. */
const everyAd = JSON.stringify([
  {
    field: 'ad.effective_status',
    operator: 'IN',
    value:
      `ACTIVE PAUSED DELETED PENDING_REVIEW DISAPPROVED PREAPPROVED PENDING_BILLING_INFO CAMPAIGN_PAUSED ARCHIVED
      ADSET_PAUSED IN_PROCESS WITH_ISSUES`.split(/\s+/),
  },
]);
const names = 'campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,account_currency';
const most = 400;
async function insights(
  account: string,
  key: string,
  { since, until, hourly = false }: { since: string; until: string; hourly?: boolean },
) {
  const lines: Line[] = [];
  let after = '';
  for (let round = 0; ; round++) {
    // Part of a day would look like a cheap day, so nothing is kept of an answer without an end.
    if (round === most) throw new MetaCommentError('refused', 0);
    const { data, paging } = await ask(page, 'GET', `act_${account}/insights`, key, {
      query: {
        ...{ level: 'ad', time_increment: '1', limit: '500' },
        time_range: JSON.stringify({ since, until }),
        filtering: everyAd,
        // Results by the hour leave out what happened outside Meta.
        fields: hourly ? `${names},spend` : `${names},spend,actions,action_values`,
        ...(hourly && { breakdowns: 'hourly_stats_aggregated_by_advertiser_time_zone' }),
        ...(after && { after }),
      },
    });
    lines.push(...data);
    if (!paging?.next) return lines;
    if (!paging.cursors) throw new MetaCommentError('unknown', 0);
    after = paging.cursors.after;
  }
}

const startsAt = (day: string, zone: string) => Temporal.PlainDate.from(day).toZonedDateTime(zone);
const next = (day: string, count = 1) => Temporal.PlainDate.from(day).add({ days: count }).toString();
/** Whether these days begin and end at the same moments in both zones. */
export function sameDays(since: string, until: string, one: string, other: string) {
  for (let day = since; day <= next(until); day = next(day))
    if (startsAt(day, one).epochMilliseconds !== startsAt(day, other).epochMilliseconds) return false;
  return true;
}
/** The day of the business on which an hour of the account begins. */
export const dayOfHour = (day: string, hour: string, from: string, to: string) =>
  startsAt(day, from)
    .withPlainTime(`${hour.slice(0, 2)}:00`)
    .withTimeZone(to)
    .toPlainDate()
    .toString();

const conversation = 'onsite_conversion.messaging_conversation_started_7d';
/** Meta lists one purchase under several names. The first of these that is there holds all of them. */
const purchase = [
  'omni_purchase',
  'purchase',
  'onsite_conversion.purchase',
  'offsite_conversion.fb_pixel_purchase',
];
const of = (list: Line['actions'], wanted: string[]) =>
  wanted
    .map((name) => list?.find(({ action_type }) => action_type === name)?.value)
    .find((value) => value !== undefined) ?? 0;

/**
 * What every advert cost on each of these days of the business. When the account lives by another clock, its hours are
 * put on the business's own days. What Meta claims to have achieved exists by the account's day only and stays there.
 */
export async function adDays(
  { account, key, zone }: { account: string; key: string; zone: string },
  { since, until, home }: { since: string; until: string; home: string },
  now = Temporal.Now.instant(),
): Promise<AdDay[]> {
  // Meta refuses days that have not begun where the account is.
  const today = now.toZonedDateTimeISO(zone).toPlainDate().toString();
  const till = (day: string) => (day < today ? day : today);
  const days = new Map<string, AdDay>();
  const rowOf = (row: Line, day: string) => {
    const place = `${row.ad_id} ${day} ${row.account_currency}`;
    const known = days.get(place);
    if (known) return known;
    const fresh: AdDay = {
      campaign: { id: row.campaign_id, name: clip(row.campaign_name ?? '') || row.campaign_id },
      set: { id: row.adset_id, name: clip(row.adset_name ?? '') || row.adset_id },
      ad: { id: row.ad_id, name: clip(row.ad_name ?? '') || row.ad_id },
      ...{
        day,
        currency: row.account_currency,
        amount: 0,
        conversations: 0,
        purchases: 0,
        purchase_value: 0,
      },
    };
    days.set(place, fresh);
    return fresh;
  };
  const minor = (value: number, currency: string) => value * 10 ** currencyDigits(currency);
  const same = sameDays(since, until, zone, home);
  if (since <= today)
    for (const row of await insights(account, key, { since, until: till(until) })) {
      const at = rowOf(row, row.date_start);
      if (same) at.amount += minor(row.spend ?? 0, row.account_currency);
      at.conversations += Math.round(of(row.actions, [conversation]));
      at.purchases += of(row.actions, purchase);
      at.purchase_value += minor(of(row.action_values, purchase), row.account_currency);
    }
  if (!same) {
    const first = startsAt(since, home).withTimeZone(zone).toPlainDate().toString();
    const last = till(
      startsAt(next(until), home).subtract({ milliseconds: 1 }).withTimeZone(zone).toPlainDate().toString(),
    );
    if (first <= today)
      for (const row of await insights(account, key, { since: first, until: last, hourly: true })) {
        const hour = row.hourly_stats_aggregated_by_advertiser_time_zone;
        // A whole day in place of its hours would land on one side of midnight.
        if (!hour) throw new MetaCommentError('refused', 0);
        const day = dayOfHour(row.date_start, hour, zone, home);
        if (day >= since && day <= until)
          rowOf(row, day).amount += minor(row.spend ?? 0, row.account_currency);
      }
  }
  return [...days.values()].map((row) => ({
    ...row,
    amount: Math.round(row.amount),
    purchases: Math.round(row.purchases * 100) / 100,
    purchase_value: Math.round(row.purchase_value),
  }));
}
