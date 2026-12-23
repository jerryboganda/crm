import { randomBytes } from 'node:crypto';
import { local } from './connector.ts';
import { scoped, type Transaction } from './db.ts';
import { addressesOf } from './identity.ts';
import { attemptsAllowed, enqueue, type Job } from './jobs.ts';
import { sendMail } from './mail.ts';
import { signMerchant } from './merchant.ts';
import { call } from './outbound.ts';
import { homeOf } from './places.ts';
import { readOne, type Resource } from './resources.ts';
import { open, seal } from './vault.ts';

export const webhookEvents = [
  'contact.changed',
  'conversation.changed',
  'opportunity.changed',
  'order.changed',
] as const;
export type WebhookEvent = (typeof webhookEvents)[number];
/** Changes given up on in a row before the address is stopped. */
const patience = 10;

const context = (workspace: string, endpoint: string) => `webhook:${workspace}:${endpoint}`;
export async function makeSecret(workspace: string, endpoint: string) {
  const secret = randomBytes(32).toString('hex');
  return { secret, sealed: await seal(context(workspace, endpoint), secret) };
}

type Delivery = {
  endpoint_id: string;
  event: string;
  record: string | null;
  created_at: Date;
  url: string;
  sealed: string;
  old_sealed: string | null;
};

/** The record is read at each try, so a late message carries what is true now. */
export async function deliverWebhook({ workspace_id: workspace, subject: id, attempts }: Job) {
  const found = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<Delivery>(
      `update webhook_deliveries d set state='trying',attempts=attempts+1,tried_at=now() from webhook_endpoints e
       where d.id=$1 and d.state in ('waiting','trying') and e.id=d.endpoint_id and e.removed_at is null
         and (e.stopped_at is null or d.event='test')
       returning d.endpoint_id,d.event,coalesce(d.ref,d.subject::text) record,d.created_at,e.url,e.sealed,
         case when e.old_until>now() then e.old_sealed end old_sealed`,
      [id],
    );
    const delivery = rows[0];
    if (!delivery) {
      // Removed or stopped while this waited. The list must not show it as still on its way.
      await tx.query(
        "update webhook_deliveries set state='failed',failure='stopped' where id=$1 and state in ('waiting','trying')",
        [id],
      );
      return;
    }
    const data =
      delivery.record &&
      ((await readOne(tx, delivery.event.split('.')[0] as Resource, delivery.record)) ?? {
        id: delivery.record,
        deleted: true,
      });
    return { ...delivery, data };
  });
  if (!found) return;
  const raw = JSON.stringify({
    id,
    event: found.event,
    changedAt: found.created_at,
    ...(found.data && { data: found.data }),
  });
  const time = String(Math.floor(Date.now() / 1000));
  const secrets = await Promise.all(
    [found.sealed, found.old_sealed]
      .filter((sealed) => sealed !== null)
      .map((sealed) => open(context(workspace, found.endpoint_id), sealed)),
  );
  let status: number | null = null;
  let failure = 'unreachable';
  try {
    const answer = await call(
      found.url,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'Conversation-Sales-Webhook',
          'x-event-id': id,
          'x-event-time': time,
          'x-event-signature': secrets.map((secret) => signMerchant(secret, time, raw)).join(','),
        },
        body: raw,
      },
      { trusted: local(found.url), maximum: 65_536 },
    );
    status = answer.status;
    failure = 'refused';
  } catch {
    // The address did not answer, which `status` staying empty says.
  }
  const accepted = status !== null && status >= 200 && status < 300;
  const last = accepted || status === 410 || found.event === 'test' || attempts >= attemptsAllowed;
  await scoped('', workspace, async (tx) => {
    await tx.query('update webhook_deliveries set state=$2,status=$3,failure=$4 where id=$1', [
      id,
      accepted ? 'delivered' : last ? 'failed' : 'trying',
      status,
      accepted ? null : failure,
    ]);
    if (accepted) await tx.query('update webhook_endpoints set failures=0 where id=$1', [found.endpoint_id]);
    else if (last && found.event !== 'test')
      await countFailure(tx, workspace, found.endpoint_id, status === 410 ? patience : 1);
  });
  if (!last) throw new Error('The address did not accept the update');
}

async function countFailure(tx: Transaction, workspace: string, endpoint: string, by: number) {
  const { rows } = await tx.query<{ stopped: boolean }>(
    `update webhook_endpoints set failures=failures+$2,stopped_at=case when failures+$2>=$3 then now() end
     where id=$1 and stopped_at is null returning stopped_at is not null stopped`,
    [endpoint, by, patience],
  );
  if (rows[0]?.stopped) await enqueue(tx, workspace, 'webhook.stopped', endpoint);
}

export async function tellStopped({ workspace_id: workspace, subject }: Job) {
  const found = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ name: string; owners: string[] }>(
      `select w.name,array(select user_id from memberships where role='owner' and revoked_at is null) owners
       from workspaces w,webhook_endpoints e where e.id=$1 and e.stopped_at is not null and e.removed_at is null`,
      [subject],
    );
    return rows[0] && { ...rows[0], url: `${await homeOf(tx)}/settings/developers` };
  });
  if (!found) return;
  for (const email of await addressesOf(found.owners))
    await sendMail('webhook-stopped', email, found.url, found.name, '');
}
