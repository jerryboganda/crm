import { z } from 'zod';
import { audit, membership } from './access.ts';
import { makeKey, scopes, type Scope } from './client-api.ts';
import { siteAddress } from './connector.ts';
import { origin, scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { enqueue } from './jobs.ts';
import { limit } from './limits.ts';
import { makeSecret, webhookEvents, type WebhookEvent } from './webhooks.ts';

const most = 20;
export const developerAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('new-key'),
      name: z.string().trim().min(1).max(80),
      scopes: z.enum(scopes).array().min(1).max(scopes.length),
      days: z.union([z.literal(30), z.literal(90), z.literal(365)]).nullable(),
    })
    .strict(),
  z.object({ action: z.literal('revoke-key'), key: uuid }).strict(),
  z
    .object({
      action: z.literal('new-webhook'),
      url: siteAddress,
      events: z.enum(webhookEvents).array().min(1).max(webhookEvents.length),
    })
    .strict(),
  z.object({ action: z.literal('test-webhook'), webhook: uuid }).strict(),
  z.object({ action: z.literal('new-secret'), webhook: uuid }).strict(),
  z.object({ action: z.literal('start-webhook'), webhook: uuid }).strict(),
  z.object({ action: z.literal('remove-webhook'), webhook: uuid }).strict(),
  z.object({ action: z.literal('resend'), delivery: uuid }).strict(),
]);
type Action = z.infer<typeof developerAction>;

export type ApiKey = {
  id: string;
  name: string;
  hint: string;
  scopes: Scope[];
  by: string;
  /** The person who made it no longer works here. */
  left: boolean;
  created_at: string;
  expires_at: string | null;
  used_at: string | null;
};
export type Webhook = {
  id: string;
  url: string;
  events: WebhookEvent[];
  created_at: string;
  stopped_at: string | null;
  old_until: string | null;
  recent: {
    id: string;
    event: WebhookEvent | 'test';
    state: 'waiting' | 'trying' | 'delivered' | 'failed';
    attempts: number;
    status: number | null;
    failure: string | null;
    created_at: string;
  }[];
};

const webhook = async (tx: Transaction, id: string) => {
  const { rows } = await tx.query<{ url: string; sealed: string }>(
    'select url,sealed from webhook_endpoints where id=$1 and removed_at is null for update',
    [id],
  );
  if (!rows[0]) throw new ClientError(404, 'missing', { subject: id });
  return rows[0];
};
async function deliver(tx: Transaction, workspace: string, endpoint: string, event: string, from?: string) {
  const { rows } = await tx.query<{ id: string }>(
    `insert into webhook_deliveries (workspace_id,endpoint_id,event,subject,ref)
     select $1,$2,$3,d.subject,d.ref from (select 1) one left join webhook_deliveries d on d.id=$4::uuid
     on conflict do nothing returning id`,
    [workspace, endpoint, event, from ?? null],
  );
  if (rows[0]) await enqueue(tx, workspace, 'webhook.send', rows[0].id);
}

/** Answers with a new key or secret once. Only a digest, or a sealed copy, stays behind. */
async function change(tx: Transaction, workspace: string, actor: string, action: Action) {
  const log = (subject: string, detail?: Parameters<typeof audit>[5]) =>
    audit(tx, workspace, actor, `developer.${action.action}`, subject, detail);
  switch (action.action) {
    case 'new-key': {
      const { rows: live } = await tx.query(
        'select 1 from api_keys where revoked_at is null and (expires_at is null or expires_at>now())',
      );
      if (live.length >= most) throw new ClientError(409, 'tooManyKeys');
      const { key, digest, hint } = makeKey(workspace);
      const { rows } = await tx.query<{ id: string }>(
        `insert into api_keys (workspace_id,name,digest,hint,scopes,created_by,expires_at)
         values ($1,$2,$3,$4,$5,$6,now()+make_interval(days=>$7)) returning id`,
        [workspace, action.name, digest, hint, [...new Set(action.scopes)], actor, action.days],
      );
      await log(rows[0].id, { after: { scopes: action.scopes.join(' '), days: action.days } });
      return key;
    }
    case 'revoke-key': {
      const { rows } = await tx.query(
        'update api_keys set revoked_at=now() where id=$1 and revoked_at is null returning id',
        [action.key],
      );
      if (!rows.length) throw new ClientError(404, 'missing', { subject: action.key });
      return void (await log(action.key));
    }
    case 'new-webhook': {
      const { rows: live } = await tx.query('select 1 from webhook_endpoints where removed_at is null');
      if (live.length >= most) throw new ClientError(409, 'tooManyWebhooks');
      const id = crypto.randomUUID();
      const { secret, sealed } = await makeSecret(workspace, id);
      await tx.query(
        'insert into webhook_endpoints (workspace_id,id,url,events,sealed,created_by) values ($1,$2,$3,$4,$5,$6)',
        [workspace, id, action.url, [...new Set(action.events)], sealed, actor],
      );
      await log(id, { after: { host: new URL(action.url).host, events: action.events.join(' ') } });
      return secret;
    }
    case 'new-secret': {
      const { sealed: old } = await webhook(tx, action.webhook);
      const { secret, sealed } = await makeSecret(workspace, action.webhook);
      await tx.query(
        "update webhook_endpoints set sealed=$2,old_sealed=$3,old_until=now()+interval '1 day' where id=$1",
        [action.webhook, sealed, old],
      );
      await log(action.webhook);
      return secret;
    }
    case 'test-webhook':
      await webhook(tx, action.webhook);
      return deliver(tx, workspace, action.webhook, 'test');
    case 'start-webhook':
      await webhook(tx, action.webhook);
      await tx.query('update webhook_endpoints set stopped_at=null,failures=0 where id=$1', [action.webhook]);
      return void (await log(action.webhook));
    case 'remove-webhook':
      await webhook(tx, action.webhook);
      await tx.query('update webhook_endpoints set removed_at=now() where id=$1', [action.webhook]);
      return void (await log(action.webhook));
    case 'resend': {
      const { rows } = await tx.query<{ endpoint_id: string; event: string; stopped: boolean }>(
        `select d.endpoint_id,d.event,e.stopped_at is not null stopped from webhook_deliveries d
         join webhook_endpoints e on e.id=d.endpoint_id
         where d.id=$1 and d.state in ('delivered','failed') and e.removed_at is null`,
        [action.delivery],
      );
      if (!rows[0]) throw new ClientError(404, 'missing', { subject: action.delivery });
      if (rows[0].stopped && rows[0].event !== 'test') throw new ClientError(409, 'webhookStopped');
      return deliver(tx, workspace, rows[0].endpoint_id, rows[0].event, action.delivery);
    }
  }
}

export async function developers(actor: string, workspace: string, action?: Action) {
  uuid.parse(workspace);
  if (action) await limit('connection', actor);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { role } = await membership(tx, workspace, actor);
      if (role !== 'owner') throw new ClientError(403, 'denied');
      const secret = action && (await change(tx, workspace, actor, action));
      const { rows: keys } = await tx.query<ApiKey>(
        `select k.id,k.name,k.hint,k.scopes,m.name "by",m.revoked_at is not null "left",k.created_at,k.expires_at,k.used_at
         from api_keys k join memberships m on m.user_id=k.created_by where k.revoked_at is null order by k.created_at desc,k.id`,
      );
      // Until its first try has failed, an update is on its way, not being repeated.
      const { rows: webhooks } = await tx.query<Webhook>(
        `select e.id,e.url,e.events,e.created_at,e.stopped_at,case when e.old_until>now() then e.old_until end old_until,
           (select coalesce(json_agg(d order by d.created_at desc),'[]') from (
             select id,event,case when state='trying' and failure is null then 'waiting' else state end state,
               attempts,status,failure,created_at from webhook_deliveries
             where endpoint_id=e.id order by created_at desc,id limit 10) d) recent
         from webhook_endpoints e where e.removed_at is null order by e.created_at desc,e.id`,
      );
      return {
        secret: typeof secret === 'string' ? secret : undefined,
        base: `${origin}/api/v1`,
        keys,
        webhooks,
      };
    },
    action ? `developer.${action.action}` : 'developer.view',
  );
}
export type Developers = Awaited<ReturnType<typeof developers>>;
