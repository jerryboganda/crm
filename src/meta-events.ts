import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { channelAtMeta } from './channels.ts';
import { scoped } from './db.ts';
import { takeLeads } from './meta-leads.ts';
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
async function scopedEntries({ object, entry }: z.infer<typeof delivery>, workspace: string) {
  const accepted: typeof entry = [];
  await scoped('', workspace, async (tx) => {
    for (const item of entry) {
      if (object === 'page' || object === 'instagram') {
        const home = await channelAtMeta(tx, object === 'page' ? 'messenger' : 'instagram', item.id);
        if (home?.workspace_id !== workspace) continue;
        const grant = await tx.query('select 1 from meta_grants where channel_id=$1 and ended_at is null', [
          home.channel_id,
        ]);
        if (grant.rows.length) accepted.push(item);
      } else if (object === 'whatsapp_business_account') {
        for (const change of item.changes ?? []) {
          if (change.field === 'account_update') continue;
          const phone = z
            .object({ metadata: z.object({ display_phone_number: z.string() }) })
            .safeParse(change.value);
          if (!phone.success) continue;
          const number = '+' + phone.data.metadata.display_phone_number.replace(/\D/g, '');
          const home = await channelAtMeta(tx, 'whatsapp', number);
          if (home?.workspace_id !== workspace) continue;
          const grant = await tx.query(
            'select 1 from meta_grants where channel_id=$1 and account=$2 and ended_at is null',
            [home.channel_id, item.id],
          );
          if (grant.rows.length) accepted.push({ ...item, changes: [change] });
        }
      }
    }
  });
  return accepted;
}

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
  const target = process.env.CRM_META_WORKSPACE_ID;
  const entries = target ? await scopedEntries({ object, entry }, target) : entry;
  if (object === 'page') await takeLeads(entries);
  await takeComments(object, entries);
  if (target && object === 'whatsapp_business_account') {
    for (const item of entries) await takeMessages(object, [item], JSON.stringify({ object, entry: [item] }));
    return { status: 'received' };
  }
  const body = target ? JSON.stringify({ object, entry: entries }) : raw;
  return { status: (await takeMessages(object, entries, body)) ? 'received' : 'duplicate' };
}
