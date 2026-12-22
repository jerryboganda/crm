import type { Transaction } from './db.ts';
import { ClientError } from './http.ts';

export const memberFields =
  'w.id,w.name,w.locale,w.currency,w.time_zone,w.completion_stage,w.sender_name,w.accent,w.logo_id,m.role';
export type Membership = {
  role: 'owner' | 'manager' | 'agent' | 'finance';
  completion_stage: 'Active' | 'Fulfilled';
  name: string;
  id: string;
  locale: 'en' | 'ar';
  currency: string;
  time_zone: string;
  sender_name: string | null;
  accent: string | null;
  logo_id: string | null;
};

/** Conversations the current member may read. `membership()` sets the scope, and without it only own work matches. */
export const inScope = (conversation: string) => `(current_setting('crm.scope',true)='all'
  or ${conversation}.assignee=current_setting('crm.actor',true)
  or (current_setting('crm.scope',true)='teams' and ${conversation}.team_id in (
    select team_id from team_members where user_id=current_setting('crm.actor',true))))`;

export async function membership(tx: Transaction, workspace: string, actor: string) {
  const row = (
    await tx.query<Membership>(
      `select ${memberFields},
      set_config('crm.scope',case when m.role='agent' then 'own' when m.role='manager' and m.scope='teams' then 'teams' else 'all' end,true)
      from memberships m join workspaces w on w.id=m.workspace_id
    where m.workspace_id=$1 and m.user_id=$2 and m.revoked_at is null for share of m`,
      [workspace, actor],
    )
  ).rows[0];
  if (!row) throw new ClientError(403, 'denied');
  return row;
}

/** Requires `membership()` earlier in the same transaction, which sets the readable scope. */
export async function requireConversation(tx: Transaction, id: string) {
  const query = await tx.query(`select id from conversations c where id=$1 and ${inScope('c')} for update`, [
    id,
  ]);
  if (!query.rows.length) throw new ClientError(404, 'missing', { subject: id });
}

export async function audit(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: string,
  subject: string,
) {
  await tx.query('insert into tenant_audit (workspace_id,id,actor,action,subject) values ($1,$2,$3,$4,$5)', [
    workspace,
    crypto.randomUUID(),
    actor,
    action,
    subject,
  ]);
}
