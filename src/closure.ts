import { z } from 'zod';
import { audit, membership } from './access.ts';
import { gone } from './care.ts';
import { Chatwoot } from './chatwoot.ts';
import { chatwootPlatform, chatwootServer, stripeSettings } from './config.ts';
import { closeLinked } from './ai/linked/accounts.ts';
import { scoped } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { credentialsFor, disconnect } from './integrations.ts';
import { enqueue, type Job } from './jobs.ts';
import { clearGrants } from './meta-access.ts';
import { objectStore } from './object-store.ts';
import { noteErasure } from './recover.ts';
import { asking, stripeClient } from './platform/stripe.ts';

/** How long an owner can change their mind, and take a copy, before everything is erased. */
export const closingDays = 30;
const months = (least: number) => z.number().int().min(least).max(120).nullable();

export const dataAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('keep'), files: months(1), people: months(6) }).strict(),
  z.object({ action: z.literal('forget'), contact: uuid }).strict(),
  /** The name is typed again, so closing never happens by a slip. */
  z.object({ action: z.literal('close'), name: z.string().max(200) }).strict(),
  z.object({ action: z.literal('reopen') }).strict(),
]);

export type DataView = {
  keep: { files: number | null; people: number | null };
  closing: { requested_at: string; erase_at: string; by: string } | null;
  closingDays: number;
  holds: { people: number; messages: number; files: number; channels: number; staff: number };
  subscribed: boolean;
};

const live = "status in ('trialing','active','past_due','unpaid','paused')";

export async function businessData(actor: string, workspace: string, action?: z.infer<typeof dataAction>) {
  uuid.parse(workspace);
  let afterwards: (() => Promise<void>) | undefined;
  const data = await scoped(
    actor,
    workspace,
    async (tx): Promise<DataView> => {
      const { role, deputy, name } = await membership(tx, workspace, actor);
      if (role !== 'owner') throw new ClientError(403, 'denied');
      const log = (subject: string, detail?: Parameters<typeof audit>[5]) =>
        audit(tx, workspace, actor, `data.${action!.action}`, subject, detail);
      switch (action?.action) {
        case 'keep':
          await tx.query(
            `insert into retention_rules (workspace_id,files_months,people_months,updated_by) values ($1,$2,$3,$4)
             on conflict (workspace_id) do update set files_months=excluded.files_months,
               people_months=excluded.people_months,updated_by=excluded.updated_by,updated_at=now()`,
            [workspace, action.files, action.people, actor],
          );
          await enqueue(tx, workspace, 'retention.run', workspace);
          await log(workspace, { after: { files: action.files, people: action.people } });
          break;
        case 'forget': {
          const { rows } = await tx.query('select 1 from contacts where id=$1 and erased_at is null', [
            action.contact,
          ]);
          if (!rows.length) throw new ClientError(404, 'missing', { subject: action.contact });
          await enqueue(tx, workspace, 'customer.forget', action.contact);
          await log(action.contact);
          break;
        }
        case 'close': {
          // An admin may do everything else here, and may undo a closing. Ending the business is the owner's word.
          if (deputy) throw new ClientError(403, 'ownerOnly');
          if (action.name.trim() !== name.trim()) throw new ClientError(422, 'nameDiffers');
          const { rows } = await tx.query(
            `insert into workspace_closures (workspace_id,requested_by,erase_at) values ($1,$2,now()+interval '${closingDays} days')
             on conflict do nothing returning 1`,
            [workspace, actor],
          );
          if (!rows.length) throw new ClientError(409, 'alreadyClosing');
          await tx.query('update api_keys set revoked_at=now() where revoked_at is null');
          await tx.query('update webhook_endpoints set removed_at=now() where removed_at is null');
          await tx.query(
            'update invitations set revoked_at=now() where revoked_at is null and used_at is null',
          );
          await tx.query('update ai_services set removed_at=now(),secret=null where removed_at is null');
          afterwards = await closeLinked(tx, workspace);
          await tx.query('update outreach_workflows set enabled_at=null');
          await tx.query('update reminder_rules set enabled_at=null');
          await tx.query(
            'update broadcasts set stopped_at=now() where stopped_at is null and approved_at is not null',
          );
          await tx.query(
            "update outreach set state='stopped',reason='closing',settled_at=now() where state='scheduled'",
          );
          await tx.query('update channels set archived_at=now(),asset=null where archived_at is null');
          const { rows: shops } = await tx.query<{ id: string }>(
            "select id from integrations where kind='commerce' and status='active'",
          );
          for (const { id } of shops) await disconnect(tx, id);
          await tx.query(
            "delete from jobs where kind not in ('export.build','export.expire','customer.forget')",
          );
          await enqueue(tx, workspace, 'workspace.close', workspace);
          await enqueue(tx, workspace, 'workspace.erase', workspace, closingDays * 86_400);
          await log(workspace, { after: { days: closingDays } });
          break;
        }
        case 'reopen': {
          const { rows } = await tx.query('delete from workspace_closures returning 1');
          if (!rows.length) throw new ClientError(409, 'notClosing');
          await tx.query("delete from jobs where kind in ('workspace.close','workspace.erase')");
          await log(workspace);
        }
      }
      return read(tx, workspace);
    },
    action ? `data.${action.action}` : 'data.view',
  );
  await afterwards?.();
  return data;
}

async function read(tx: Parameters<typeof membership>[0], workspace: string): Promise<DataView> {
  const { rows } = await tx.query<DataView>(
    `select json_build_object('files',r.files_months,'people',r.people_months) keep,
       (select json_build_object('requested_at',c.requested_at,'erase_at',c.erase_at,'by',m.name) from workspace_closures c
         join memberships m on m.user_id=c.requested_by) closing,${closingDays} "closingDays",
       json_build_object('people',(select count(*) from contacts where erased_at is null and merged_into is null),'messages',(select count(*) from messages),
         'files',(select count(*) from attachments where ready_at is not null),
         'channels',(select count(*) from channels where archived_at is null and kind<>'test'),
         'staff',(select count(*) from memberships where revoked_at is null)) holds,
       exists (select 1 from subscriptions where ${live} and source='stripe' and cancel_at is null) subscribed
     from workspaces w left join retention_rules r on r.workspace_id=w.id where w.id=$1`,
    [workspace],
  );
  return rows[0];
}

/** The parts of closing that other services have to do. Reopening before this runs leaves nothing for it to do. */
export async function finishClosing({ workspace_id: workspace }: Job) {
  const found = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query('select 1 from workspace_closures');
    if (!rows.length) return;
    const { rows: paid } = await tx.query<{ subscription_id: string }>(
      `select subscription_id from subscriptions where ${live} and cancel_at is null and subscription_id is not null`,
    );
    const { rows: inboxes } = await tx.query<{ external_id: string }>(
      `select c.external_id from channels c join integrations i on i.id=c.integration_id
       where i.kind='chatwoot' and i.status='active'`,
    );
    return { paid: paid[0], inboxes, api: await credentialsFor(tx, workspace, 'chatwoot', 'api') };
  });
  if (!found) return;
  if (found.paid && stripeSettings())
    await asking(() =>
      stripeClient().subscriptions.update(found.paid.subscription_id, { cancel_at: 'min_period_end' }),
    );
  const [token] = found.api?.secrets ?? [];
  if (token)
    for (const { external_id } of found.inboxes)
      await gone(() =>
        new Chatwoot(chatwootServer()).deleteInbox(
          Number(found.api!.external_id),
          token,
          Number(external_id),
        ),
      );
  await scoped('', workspace, async (tx) => {
    if (token) await clearGrants(tx, null);
    if (found.api) await disconnect(tx, found.api.id);
    if (found.paid) await enqueue(tx, workspace, 'billing.sync', workspace);
    await audit(tx, workspace, 'system', 'data.closed', workspace);
  });
}

/** The last step. Files and outside accounts go first, because afterwards nothing remembers where they were. */
export async function eraseWorkspace({ workspace_id: workspace }: Job) {
  const found = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ left: number }>(
      'select ceil(extract(epoch from erase_at-now()))::int left from workspace_closures',
    );
    if (!rows.length) return;
    // Asked too early, by a clock that moved or by hand, it waits instead of being forgotten.
    if (rows[0].left > 0)
      return void (await enqueue(tx, workspace, 'workspace.erase', workspace, rows[0].left));
    const list = async <T>(sql: string) => (await tx.query<T>(sql)).rows;
    return {
      files: await list<{ key: string }>(
        `select workspace_id||'/'||id key from attachments union all select 'exports/'||workspace_id||'/'||id from exports
         union all select id||'/logo-'||logo_id from workspaces where logo_id is not null
         union all select distinct workspace_id||'/library-'||file_id from media_assets`,
      ),
      accounts: await list<{ id: string }>(
        `select distinct account_id::text id from chatwoot_provisioning where account_id is not null`,
      ),
      paid: await list<{ id: string }>(
        `select subscription_id id from subscriptions where ${live} and subscription_id is not null`,
      ),
    };
  });
  if (!found) return;
  await noteErasure(workspace, workspace);
  if (stripeSettings())
    for (const { id } of found.paid) await asking(() => stripeClient().subscriptions.cancel(id));
  const platform = chatwootPlatform();
  if (platform)
    for (const { id } of found.accounts)
      await gone(() => new Chatwoot(platform.url).deleteAccount(platform.token, Number(id)));
  for (const { key } of found.files) await objectStore().remove(key);
  await scoped('', workspace, (tx) => tx.query('select erase_workspace($1)', [workspace]));
}
