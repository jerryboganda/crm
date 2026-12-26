import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { audit, membership } from './access.ts';
import { origin, scoped, type Transaction } from './db.ts';
import { recordChannel } from './channels.ts';
import type { Inbox } from './chatwoot.ts';
import { chatwootPlatform } from './config.ts';
import { paymentLink, siteAddress } from './connector.ts';
import { ClientError, uuid } from './http.ts';
import { settleDetails, settleIssues } from './issues.ts';
import { enqueue, PermanentFailure } from './jobs.ts';
import { open, seal } from './vault.ts';

type Kind = 'chatwoot' | 'commerce';
type Purpose = 'signing' | 'api';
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
  z.object({ action: z.literal('provision-chatwoot') }).strict(),
  z.object({ action: z.literal('new-commerce-key'), stopOldKey: z.boolean() }).strict(),
  z
    .object({
      action: z.literal('commerce-site'),
      /** The website this app may ask for prices and orders. */
      endpoint: siteAddress.nullable(),
      /** For a business with a payment page but no such website. */
      paymentLink: paymentLink.nullable(),
    })
    .strict(),
  z.object({ action: z.literal('disconnect'), id: uuid }).strict(),
]);

const context = (workspace: string, integration: string, credential: string) =>
  `integration:${workspace}:${integration}:${credential}`;

async function activeIntegration(tx: Transaction, kind: Kind) {
  return (
    await tx.query<{
      id: string;
      external_id: string | null;
      endpoint: string | null;
      payment_link: string | null;
    }>("select id,external_id,endpoint,payment_link from integrations where kind=$1 and status='active'", [
      kind,
    ])
  ).rows[0];
}

export async function credentialsFor(
  tx: Transaction,
  workspace: string,
  kind: Kind,
  purpose: Purpose = 'signing',
) {
  const integration = await activeIntegration(tx, kind);
  if (!integration) return null;
  const { rows } = await tx.query<{ id: string; sealed: string }>(
    `select id,sealed from integration_credentials
     where integration_id=$1 and purpose=$2 and (expires_at is null or expires_at>now()) order by created_at desc,id`,
    [integration.id, purpose],
  );
  return {
    ...integration,
    secrets: await Promise.all(
      rows.map((row) => open(context(workspace, integration.id, row.id), row.sealed)),
    ),
  };
}

async function addCredential(
  tx: Transaction,
  workspace: string,
  integration: string,
  secret: string,
  purpose: Purpose = 'signing',
) {
  const id = crypto.randomUUID();
  await tx.query(
    'insert into integration_credentials (workspace_id,id,integration_id,sealed,purpose) values ($1,$2,$3,$4,$5)',
    [workspace, id, integration, await seal(context(workspace, integration, id), secret), purpose],
  );
}

async function createIntegration(tx: Transaction, workspace: string, kind: Kind, external: string | null) {
  // The same account keeps its record, so its chats go on in the same threads after a break.
  try {
    const { rows } = await tx.query<{ id: string }>(
      "update integrations set status='active' where kind=$1 and external_id=$2 and status='disconnected' returning id",
      [kind, external],
    );
    if (rows[0]) return { id: rows[0].id, external_id: external };
    return await insertIntegration(tx, workspace, kind, external);
  } catch (error) {
    // One message account belongs to one business. Only the database can see that another one holds it.
    if ((error as { constraint?: string }).constraint === 'integrations_account')
      throw new ClientError(409, 'accountOwned');
    throw error;
  }
}

async function insertIntegration(tx: Transaction, workspace: string, kind: Kind, external: string | null) {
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

/** Connects the account that provisioning made. Running it again changes nothing unless a secret changed. */
export async function bindChatwoot(
  tx: Transaction,
  workspace: string,
  account: number,
  inbox: Inbox,
  token: string,
  secret: string,
) {
  await lockIntegrations(tx, workspace);
  const current = await activeIntegration(tx, 'chatwoot');
  if (current && current.external_id !== String(account))
    throw new PermanentFailure('Another message account is connected');
  const { id } = current ?? (await createIntegration(tx, workspace, 'chatwoot', String(account)));
  for (const [purpose, value] of [
    ['signing', secret],
    ['api', token],
  ] as const)
    if ((await credentialsFor(tx, workspace, 'chatwoot', purpose))?.secrets[0] !== value)
      await addCredential(tx, workspace, id, value, purpose);
  await recordChannel(tx, workspace, id, inbox);
  if (!current) await audit(tx, workspace, 'system', 'integration.connected', id);
}

/** A business that disconnected its messages stays disconnected until its owner asks again. */
export async function syncChatwootTeams(tx: Transaction, workspace: string) {
  if (chatwootPlatform() && (await activeIntegration(tx, 'chatwoot')))
    await enqueue(tx, workspace, 'chatwoot.provision', workspace);
}

export async function disconnect(tx: Transaction, id: string) {
  const { rows } = await tx.query<{ kind: Kind }>(
    "update integrations set status='disconnected' where id=$1 and status='active' returning kind",
    [id],
  );
  if (!rows.length) throw new ClientError(404, 'missing');
  await tx.query(
    'update integration_credentials set expires_at=now() where integration_id=$1 and (expires_at is null or expires_at>now())',
    [id],
  );
  if (rows[0].kind === 'commerce') {
    await tx.query('update products set active=false,updated_at=now() where source_id=$1', [id]);
    await tx.query("delete from jobs where kind='sales.reconcile'");
    await settleIssues(tx, 'connection', id, 'Disconnected');
    await settleDetails(tx, [], 'Disconnected');
  } else {
    await tx.query("delete from jobs where kind in ('chatwoot.provision','inbox.catch-up')");
    // Letting go of the numbers and pages lets their rightful owner connect them elsewhere.
    await tx.query("update channels set asset=null,state='attention' where integration_id=$1", [id]);
  }
}

export type Messaging = 'unavailable' | 'absent' | 'waiting' | 'failed' | 'connected';
async function messaging(tx: Transaction): Promise<Messaging> {
  if (await activeIntegration(tx, 'chatwoot')) return 'connected';
  if (!chatwootPlatform()) return 'unavailable';
  const { rows } = await tx.query<{ failed: boolean }>(
    "select failed_at is not null failed from jobs where kind='chatwoot.provision'",
  );
  return !rows.length ? 'absent' : rows[0].failed ? 'failed' : 'waiting';
}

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
  endpoint: string | null;
  payment_link: string | null;
  /** Whoever chose this website or saved it last, and so stands behind the items that come from it. */
  confirmed_by: string | null;
  confirmed_at: string | null;
  synced_at: string | null;
  sync_failure: string | null;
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
        if (chatwootPlatform()) throw new ClientError(409, 'alreadyConnected');
        const account = String(action.account);
        let current: { id: string; external_id: string | null } | undefined = await activeIntegration(
          tx,
          'chatwoot',
        );
        if (current && current.external_id !== account) throw new ClientError(409, 'alreadyConnected');
        current ??= await createIntegration(tx, workspace, 'chatwoot', account);
        await tx.query(
          "update integration_credentials set expires_at=now()+interval '1 day' where integration_id=$1 and purpose='signing' and expires_at is null",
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
      } else if (action?.action === 'provision-chatwoot') {
        if (!chatwootPlatform()) throw new ClientError(409, 'messagingUnavailable');
        if (await activeIntegration(tx, 'chatwoot')) throw new ClientError(409, 'alreadyConnected');
        await enqueue(tx, workspace, 'chatwoot.provision', workspace);
        await audit(tx, workspace, actor, 'integration.requested', workspace);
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
      } else if (action?.action === 'commerce-site') {
        const { endpoint, paymentLink: link } = action;
        const current =
          (await activeIntegration(tx, 'commerce')) ??
          (await createIntegration(tx, workspace, 'commerce', null));
        if (!(await credentialsFor(tx, workspace, 'commerce'))?.secrets.length) {
          key = randomBytes(32).toString('hex');
          await addCredential(tx, workspace, current.id, key);
        }
        // Another website has its own history, so reading starts from its beginning. Whoever saves it stands behind it.
        await tx.query(
          `update integrations set endpoint=$2,payment_link=$3,
             confirmed_by=case when $2::text is not null then $4 end,confirmed_at=case when $2::text is not null then now() end,
             sync_cursor=case when endpoint is not distinct from $2 then sync_cursor end,
             synced_at=case when endpoint is not distinct from $2 then synced_at end,sync_failure=null where id=$1`,
          [current.id, endpoint, link, actor],
        );
        if (endpoint) await enqueue(tx, workspace, 'sales.reconcile', workspace);
        else
          await tx.query('update products set active=false,updated_at=now() where source_id=$1', [
            current.id,
          ]);
        await settleIssues(tx, 'connection', current.id, 'Address changed');
        await settleDetails(tx, [], 'Address changed');
        await audit(tx, workspace, actor, 'integration.site_saved', current.id, {
          after: { website: endpoint, paymentPage: link !== null },
        });
      } else if (action) {
        await disconnect(tx, action.id);
        await audit(tx, workspace, actor, 'integration.disconnected', action.id);
      }
      const { rows } = await tx.query<Omit<Integration, 'webhook'>>(
        `select i.id,i.kind,i.external_id,i.created_at,i.endpoint,i.payment_link,i.synced_at,i.sync_failure,
        (select m.name from memberships m where (m.workspace_id,m.user_id)=(i.workspace_id,i.confirmed_by)) confirmed_by,i.confirmed_at,
        (select max(created_at) from integration_credentials c where c.integration_id=i.id and c.purpose='signing' and c.expires_at is null) key_created_at,
        (select max(expires_at) from integration_credentials c where c.integration_id=i.id and c.purpose='signing' and c.expires_at>now()) old_key_until,
        (select count(*)::int from channels c where c.integration_id=i.id and c.archived_at is null) channels
       from integrations i where status='active' order by kind`,
      );
      const path = { chatwoot: 'chatwoot', commerce: 'merchant' };
      return {
        key,
        messaging: await messaging(tx),
        connected: rows.map((row): Integration => ({
          ...row,
          webhook: `${origin}/api/webhooks/${path[row.kind]}/${workspace}`,
        })),
      };
    },
    action ? `integration.${action.action}` : 'integration.view',
  );
}
