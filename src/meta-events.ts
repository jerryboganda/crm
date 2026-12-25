import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { takeComments } from './comment-events.ts';
import { ClientError, rawBody } from './http.ts';
import { endGrants, metaSecret, notePhone } from './meta-access.ts';
import { takeMessages } from './meta-messages.ts';
import { sameText } from './tokens.ts';

/** Meta can put a thousand changes in one delivery. */
const most = 3 * 1024 * 1024;

/** Made from the app's secret, so there is no second secret to keep and the console can show it again. */
export function webhookToken() {
  const secret = process.env.CRM_META_APP_SECRET;
  return secret ? createHmac('sha256', secret).update('webhook-address-v1').digest('hex').slice(0, 40) : null;
}

/** Meta asks for this once, to see that the address belongs to the app's owner. */
export function confirmMeta(search: URLSearchParams) {
  const token = webhookToken();
  if (!token) throw new ClientError(503, 'unavailable');
  const challenge = search.get('hub.challenge') ?? '';
  if (
    search.get('hub.mode') !== 'subscribe' ||
    !sameText(search.get('hub.verify_token') ?? '', token) ||
    !/^[\w-]{1,200}$/.test(challenge)
  )
    throw new ClientError(403, 'denied');
  return new Response(challenge, { headers: { 'content-type': 'text/plain' } });
}

const id = z.coerce.string();
const delivery = z.looseObject({
  object: z.string(),
  entry: z.array(
    z.looseObject({
      id,
      time: z.number().positive().optional(),
      changes: z.array(z.looseObject({ field: z.string(), value: z.unknown() })).optional(),
      messaging: z.array(z.unknown()).optional(),
      standby: z.array(z.unknown()).optional(),
    }),
  ),
});
const accountUpdate = z.looseObject({
  event: z.string(),
  waba_info: z.looseObject({ waba_id: id.optional(), partner_app_id: id.optional() }).optional(),
});

/**
 * Everything Meta sends to the app: messages of Pages and Instagram accounts, and news about WhatsApp accounts. Numbers
 * usually have an address of their own at the message server, and one without it is served here as well.
 */
export async function receiveMeta(request: Request) {
  const raw = await rawBody(request, most);
  const expected = `sha256=${createHmac('sha256', metaSecret()).update(raw).digest('hex')}`;
  if (!sameText(request.headers.get('x-hub-signature-256') ?? '', expected))
    throw new ClientError(401, 'unverified');
  const { object, entry } = delivery.parse(JSON.parse(raw));
  if (object === 'whatsapp_business_account')
    for (const { id: named, time, changes = [] } of entry)
      for (const { field, value } of changes) {
        const news = field === 'account_update' && accountUpdate.safeParse(value);
        if (!news || !news.success) continue;
        const { event, waba_info: about } = news.data;
        if (about?.partner_app_id && about.partner_app_id !== process.env.CRM_META_APP_ID) continue;
        // Meta tries for a day and a half, so an old delivery must not end what was connected since.
        const madeBefore = time ? new Date(Math.min(Date.now(), time * 1000 + 5 * 60_000)) : new Date();
        const account = about?.waba_id ?? named;
        if (event === 'PARTNER_REMOVED' || event === 'PARTNER_APP_UNINSTALLED')
          await endGrants({ account }, 'permission', madeBefore);
        else if (event === 'ACCOUNT_DELETED') await endGrants({ account }, 'account', madeBefore);
        else if (event === 'ACCOUNT_OFFBOARDED' || event === 'ACCOUNT_RECONNECTED')
          await notePhone(account, event === 'ACCOUNT_OFFBOARDED', time ? new Date(time * 1000) : new Date());
      }
  await takeComments(object, entry);
  return { status: (await takeMessages(object, entry, raw)) ? 'received' : 'duplicate' };
}
