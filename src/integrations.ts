import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { audit, membership } from './access';
import { origin, scoped, type Transaction } from './db';
import { ClientError, uuid } from './http';
import { open, seal } from './vault';

type Kind = 'chatwoot' | 'commerce';
const providerId = z.number().int().positive();

export const integrationAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('connect-chatwoot'),
      account: providerId,
      inboxes: providerId.array().min(1).max(200),
      secret: z.string().regex(/^[a-zA-Z0-9_-]{24,256}$/),
    })
    .strict(),
  z.object({ action: z.literal('new-commerce-key'), stopOldKey: z.boolean() }).strict(),
  z.object({ action: z.literal('disconnect'), id: uuid }).strict(),
]);

const context = (workspace: string, integration: string, credential: string) =>
  `integration:${workspace}:${integration}:${credential}`;

async function activeIntegration(tx: Transaction, kind: Kind) {
  return (
    await tx.query<{ id: string; external_id: string | null }>(
      "select id,external_id from integrations where kind=$1 and status='active'",
      [kind],
    )
  ).rows[0];
}

export async function credentialsFor(tx: Transaction, workspace: string, kind: Kind) {
  const integration = await activeIntegration(tx, kind);
  if (!integration) return null;
  const { rows } = await tx.query<{ id: string; sealed: string }>(
    `select id,sealed from integration_credentials
     where integration_id=$1 and (expires_at is null or expires_at>now()) order by created_at desc,id`,
    [integration.id],
  );
  return {
    ...integration,
    secrets: await Promise.all(
      rows.map((row) => open(context(workspace, integration.id, row.id), row.sealed)),
    ),
  };
}

async function addCredential(tx: Transaction, workspace: string, integration: string, secret: string) {
  const id = crypto.randomUUID();
  await tx.query(
    'insert into integration_credentials (workspace_id,id,integration_id,sealed) values ($1,$2,$3,$4)',
    [workspace, id, integration, await seal(context(workspace, integration, id), secret)],
  );
}

async function createIntegration(tx: Transaction, workspace: string, kind: Kind, external: string | null) {
  const id = crypto.randomUUID();
  await tx.query('insert into integrations (workspace_id,id,kind,external_id) values ($1,$2,$3,$4)', [
    workspace,
    id,
    kind,
    external,
  ]);
  return { id, external_id: external };
}

const lockIntegrations = (tx: Transaction, workspace: string) =>
  tx.query('select pg_advisory_xact_lock(hashtextextended($1, 550417))', [workspace]);

/** The demo checkout signs its own events, so it creates the workspace key on first use. */
export async function commerceKey(tx: Transaction, workspace: string) {
  await lockIntegrations(tx, workspace);
  const current = await credentialsFor(tx, workspace, 'commerce');
  if (current?.secrets.length) return current.secrets[0];
  const integration = current ?? (await createIntegration(tx, workspace, 'commerce', null));
  const secret = randomBytes(32).toString('hex');
  await addCredential(tx, workspace, integration.id, secret);
  return secret;
}

export type Integration = {
  id: string;
  kind: Kind;
  external_id: string | null;
  created_at: string;
  key_created_at: string | null;
  old_key_until: string | null;
  channels: number;
  webhook: string;
};

export function integrations(actor: string, workspace: string, action?: z.infer<typeof integrationAction>) {
  uuid.parse(workspace);
  return scoped(
    actor,
    workspace,
    async (tx) => {
      const { role } = await membership(tx, workspace, actor);
      if (role !== 'owner') throw new ClientError(403, 'denied');
      let key: string | undefined;
      if (action) await lockIntegrations(tx, workspace);
      if (action?.action === 'connect-chatwoot') {
        const account = String(action.account);
        let current = await activeIntegration(tx, 'chatwoot');
        if (current && current.external_id !== account) throw new ClientError(409, 'alreadyConnected');
        current ??= await createIntegration(tx, workspace, 'chatwoot', account);
        await tx.query(
          "update integration_credentials set expires_at=now()+interval '1 day' where integration_id=$1 and expires_at is null",
          [current.id],
        );
        await addCredential(tx, workspace, current.id, action.secret);
        const inboxes = action.inboxes.map(String);
        await tx.query(
          'update channels set archived_at=now() where integration_id=$1 and archived_at is null and external_id<>all($2::text[])',
          [current.id, inboxes],
        );
        await tx.query(
          `insert into channels (workspace_id,id,integration_id,external_id)
         select $1,gen_random_uuid(),$2,unnest($3::text[])
         on conflict (workspace_id,integration_id,external_id) do update set archived_at=null`,
          [workspace, current.id, [...new Set(inboxes)]],
        );
        await audit(tx, workspace, actor, 'integration.connected', current.id);
      } else if (action?.action === 'new-commerce-key') {
        const current =
          (await activeIntegration(tx, 'commerce')) ??
          (await createIntegration(tx, workspace, 'commerce', null));
        await tx.query(
          `update integration_credentials set expires_at=now()+case when $2::boolean then interval '0' else interval '1 day' end
         where integration_id=$1 and (expires_at is null or ($2::boolean and expires_at>now()))`,
          [current.id, action.stopOldKey],
        );
        key = randomBytes(32).toString('hex');
        await addCredential(tx, workspace, current.id, key);
        await audit(tx, workspace, actor, 'integration.key_created', current.id);
      } else if (action) {
        const { rows } = await tx.query(
          "update integrations set status='disconnected' where id=$1 and status='active' returning id",
          [action.id],
        );
        if (!rows.length) throw new ClientError(404, 'missing');
        await tx.query(
          'update integration_credentials set expires_at=now() where integration_id=$1 and (expires_at is null or expires_at>now())',
          [action.id],
        );
        await audit(tx, workspace, actor, 'integration.disconnected', action.id);
      }
      const { rows } = await tx.query<Omit<Integration, 'webhook'>>(
        `select i.id,i.kind,i.external_id,i.created_at,
        (select max(created_at) from integration_credentials c where c.integration_id=i.id and c.expires_at is null) key_created_at,
        (select max(expires_at) from integration_credentials c where c.integration_id=i.id and c.expires_at>now()) old_key_until,
        (select count(*)::int from channels c where c.integration_id=i.id and c.archived_at is null) channels
       from integrations i where status='active' order by kind`,
      );
      const path = { chatwoot: 'chatwoot', commerce: 'merchant' };
      return {
        key,
        connected: rows.map((row): Integration => ({
          ...row,
          webhook: `${origin}/api/webhooks/${path[row.kind]}/${workspace}`,
        })),
      };
    },
    action ? `integration.${action.action}` : 'integration.view',
  );
}
