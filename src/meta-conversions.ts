import { createHash } from 'node:crypto';
import { z } from 'zod';
import { metaGraph } from './config.ts';
import { reasonOf, type CommentRefusal } from './meta-comments.ts';
import { currencyDigits } from './money.ts';

/**
 * Everything that Meta's Conversions API is ever told, following its documentation as read on 2026-12-26. Nothing
 * outside these types can leave: no words of a chat, no name of a file, no reference of a payment.
 */
export type Person = {
  // Meta asks for these two as SHA-256 of their plain form.
  em?: string[];
  ph?: string[];
  // Meta asks for these as they are.
  ctwa_clid?: string;
  whatsapp_business_account_id?: string;
  page_id?: string;
  page_scoped_user_id?: string;
  instagram_business_account_id?: string;
  ig_sid?: string;
  client_user_agent?: string;
  client_ip_address?: string;
  fbc?: string;
  fbp?: string;
};
export type ConversionEvent = {
  event_name: 'Purchase' | 'OrderReturned' | 'TestEvent';
  event_id: string;
  event_time: number;
  user_data: Person;
  custom_data?: { currency: string; value: number };
} & (
  | { action_source: 'business_messaging'; messaging_channel: 'whatsapp' | 'messenger' | 'instagram' }
  | { action_source: 'website'; event_source_url: string }
  | { action_source: 'other' }
);

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
export const hashedEmail = (address: string) => sha256(address.trim().toLowerCase());
/** Digits with the country code and nothing before it. */
export const hashedPhone = (number: string) => sha256(number.replace(/\D/g, '').replace(/^0+/, ''));

/** Meta counts in whole units, such as 12.5 pounds, and this app in the smallest one. */
export const valueOf = (amount: number, currency: string) => amount / 10 ** currencyDigits(currency);

const taken = z.looseObject({ events_received: z.number(), fbtrace_id: z.string().max(100).optional() });
const refused = z.looseObject({ error: z.looseObject({ fbtrace_id: z.string().max(100).optional() }) });
/** `unknown` may have arrived. Every other refusal surely did not count. */
export type Answer =
  | { took: true; trace: string | null }
  | {
      took: false;
      why: Exclude<CommentRefusal, 'gone' | 'repeated'>;
      code: number | null;
      trace: string | null;
    };

/** The line never opened, so nothing can have arrived. */
const neverReached = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH'];

export async function sendToMeta(
  { dataset, key, test }: { dataset: string; key: string; test: string | null },
  event: ConversionEvent,
): Promise<Answer> {
  let status: number;
  let said: unknown;
  try {
    const answer = await fetch(`${metaGraph()}/${encodeURIComponent(dataset)}/events`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ data: [event], ...(test && { test_event_code: test }) }),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    status = answer.status;
    said = await answer.json();
  } catch (error) {
    const code = ((error as Error).cause as { code?: string } | undefined)?.code;
    return {
      took: false,
      why: neverReached.includes(code ?? '') ? 'busy' : 'unknown',
      code: null,
      trace: null,
    };
  }
  if (status < 300) {
    const { data } = taken.safeParse(said);
    if (!data) return { took: false, why: 'unknown', code: status, trace: null };
    const trace = data.fbtrace_id ?? null;
    return data.events_received > 0
      ? { took: true, trace }
      : { took: false, why: 'refused', code: status, trace };
  }
  const { kind, code } = reasonOf(status, said);
  return {
    took: false,
    why: kind === 'gone' || kind === 'repeated' ? 'refused' : kind,
    code,
    trace: refused.safeParse(said).data?.error.fbtrace_id ?? null,
  };
}
