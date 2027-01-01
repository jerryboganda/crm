import { z } from 'zod';
import { Chatwoot } from './chatwoot.ts';
import { allowsMeta, chatwootServer } from './config.ts';
import { scoped } from './db.ts';
import { credentialsFor } from './integrations.ts';

const providerConfig = z.object({
  api_key: z.string().min(1),
  phone_number_id: z.string().regex(/^\d+$/),
  business_account_id: z.string().regex(/^\d+$/),
  webhook_verify_token: z.string().min(1),
  app_secret: z.string().min(1).nullish(),
});

/** The number behind a WhatsApp line, with its keys, as the message server holds them. */
export async function numberOf(workspace: string, channel: string, removed = false) {
  const found = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ external_id: string }>(
      "select external_id from channels where id=$1 and kind='whatsapp' and (archived_at is null or $2)",
      [channel, removed],
    );
    return rows[0] && { ...rows[0], api: await credentialsFor(tx, workspace, 'chatwoot', 'api') };
  });
  const token = found?.api?.secrets[0];
  if (!found?.api || !token) return null;
  const account = Number(found.api.external_id);
  const inboxes = await new Chatwoot(chatwootServer()).inboxes(account, token);
  const inbox = inboxes.find((entry) => String(entry.id) === found.external_id);
  const config = providerConfig.safeParse(inbox?.provider_config);
  const secret =
    config.data?.app_secret ?? (allowsMeta(workspace) ? process.env.CRM_META_APP_SECRET : undefined);
  return config.success && secret && inbox?.phone_number
    ? {
        config: config.data,
        secret,
        phone: inbox.phone_number,
        account,
        token,
        inbox: Number(found.external_id),
      }
    : null;
}

/** Where the message server takes this number's deliveries. */
export const hookOn = (server: string | undefined, phone: string) =>
  `${server}/webhooks/whatsapp/${encodeURIComponent(phone)}`;
