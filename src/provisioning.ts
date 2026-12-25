import { randomBytes } from 'node:crypto';
import { testInbox } from './channels.ts';
import { Chatwoot, type Inbox } from './chatwoot.ts';
import { chatwootPlatform } from './config.ts';
import { origin, scoped } from './db.ts';
import { bindChatwoot, credentialsFor } from './integrations.ts';
import { PermanentFailure, type Job } from './jobs.ts';

/**
 * Chatwoot has no request keys, so a step whose answer was lost may still have happened.
 * Every step looks for its own earlier result before it creates anything.
 */
export async function provisionChatwoot({ workspace_id: workspace, id: job }: Job) {
  const platform = chatwootPlatform();
  if (!platform) throw new PermanentFailure('The message service is not configured');
  const chatwoot = new Chatwoot(platform.url);
  const state = await scoped('', workspace, async (tx) => {
    await tx.query('insert into chatwoot_provisioning (workspace_id) values ($1) on conflict do nothing', [
      workspace,
    ]);
    const { rows } = await tx.query<{ name: string; locale: string; account: string | null }>(
      `select w.name,w.locale,p.account_id::text account from workspaces w
         join chatwoot_provisioning p on p.workspace_id=w.id where w.id=$1`,
      [workspace],
    );
    const teams = await tx.query<{ id: string; name: string }>(
      'select id,name from teams where chatwoot_id is null and archived_at is null order by id',
    );
    const connected = await credentialsFor(tx, workspace, 'chatwoot', 'api');
    return { ...rows[0], teams: teams.rows, connected };
  });
  if (state.connected && state.connected.external_id !== state.account)
    throw new PermanentFailure('Another message account is connected');

  let account = Number(state.account);
  if (!account) {
    const earlier = (await chatwoot.accounts(platform.token)).find(
      ({ custom_attributes }) => custom_attributes?.crm_workspace === workspace,
    );
    ({ id: account } =
      earlier ??
      (await chatwoot.createAccount(platform.token, state.name, {
        locale: state.locale,
        custom_attributes: { crm_workspace: workspace },
      })));
    await scoped('', workspace, (tx) =>
      tx.query('update chatwoot_provisioning set account_id=$2 where workspace_id=$1', [workspace, account]),
    );
  }

  let token = state.connected?.secrets[0];
  if (!token) {
    // Chatwoot answers a repeated address with the existing person. Nobody signs in with this one.
    const user = await chatwoot.createUser(
      platform.token,
      'CRM service',
      `workspace-${workspace}@crm.invalid`,
      `Aa1!${randomBytes(24).toString('hex')}`,
    );
    await chatwoot.addAccountAdmin(platform.token, account, user.id);
    token = user.access_token;
  }

  if (state.teams.length) {
    const existing = await chatwoot.teams(account, token);
    for (const team of state.teams) {
      const name = `crm-${team.id}`;
      const { id } =
        existing.find((other) => other.name === name) ??
        (await chatwoot.createTeam(account, token, name, team.name));
      await scoped('', workspace, (tx) =>
        tx.query('update teams set chatwoot_id=$2 where id=$1', [team.id, id]),
      );
    }
  }

  const inbox: Inbox =
    (await chatwoot.inboxes(account, token)).find(({ name }) => name === testInbox) ??
    (await chatwoot.createTestInbox(account, token, testInbox));
  const callback = `${origin}/api/webhooks/chatwoot/${workspace}`;
  const earlier = (await chatwoot.webhooks(account, token)).find(({ url }) => url === callback);
  if (earlier) await chatwoot.completeSubscription(account, token, earlier);
  const webhook = earlier ?? (await chatwoot.subscribeEvents(account, token, callback));

  await scoped('', workspace, async (tx) => {
    // Disconnecting removes the job, so work already under way must not connect the business again.
    const { rows } = await tx.query('select id from jobs where id=$1 for update', [job]);
    if (rows.length) await bindChatwoot(tx, workspace, account, inbox, token, webhook.secret);
  });
}
