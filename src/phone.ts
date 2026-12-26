import { generateRequestDetails } from 'web-push';
import { pushKeys } from './config.ts';
import { local } from './connector.ts';
import type { Address } from './devices.ts';
import { call } from './outbound.ts';
import { digestOf } from './tokens.ts';

/** How long a phone that is switched off may still get it. */
const keepFor = 4 * 3600;

/** What a phone is told. `public/sw.js` reads it. */
export type Shown = { title: string; body: string; url: string; tag: string };

/** Hands one notice to the push service of the browser's maker. The keeper uses this too, which has no screens. */
export async function sendToPhone(
  { address, locale }: { address: Address; locale: 'en' | 'ar' },
  shown: Shown,
  origin: string,
): Promise<{ answer: 'sent' | 'gone' | 'busy' | 'refused'; status: number }> {
  let request;
  try {
    request = generateRequestDetails(
      address,
      JSON.stringify({ ...shown, lang: locale, dir: locale === 'ar' ? 'rtl' : 'ltr' }),
      {
        vapidDetails: {
          // The sender is named by its own address, so a push service knows whom to ask.
          subject: origin.startsWith('https:') ? origin : 'mailto:nobody@example.test',
          ...pushKeys()!,
        },
        TTL: keepFor,
        urgency: 'high',
        topic: digestOf(shown.tag).slice(0, 32),
      },
    );
  } catch {
    // Its key is not a key, so nothing can ever be written for it.
    return { answer: 'gone', status: 0 };
  }
  const { endpoint, method, headers, body } = request;
  const status = await call(
    endpoint,
    { method, body, headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, String(v)])) },
    { trusted: local(endpoint), maximum: 10_000, timeout: 5000 },
  ).then(
    (answer) => answer.status,
    () => 0,
  );
  if (status >= 200 && status < 300) return { answer: 'sent', status };
  // The browser's own service says that this device is gone.
  if (status === 404 || status === 410) return { answer: 'gone', status };
  return { answer: !status || status === 429 || status >= 500 ? 'busy' : 'refused', status };
}
