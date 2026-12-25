import type { Transaction } from './db.ts';
import { ClientError } from './http.ts';

const workspaceFields =
  'w.id,w.name,w.locale,w.currency,w.time_zone,w.completion_stage,w.sender_name,w.accent,w.logo_id,w.fulfil_minutes';
export const memberFields = `${workspaceFields},m.role`;
/** Businesses that let this operator in for a limited time. A person who also works there keeps their own role. */
export const supportedWorkspaces = `select ${workspaceFields},'support' role from support_grants g join workspaces w on w.id=g.workspace_id
  where g.operator_id=$1 and g.approved_at is not null and g.ended_at is null and g.expires_at>now() and is_operator($1)
    and not exists (select 1 from memberships m where m.workspace_id=g.workspace_id and m.user_id=$1 and m.revoked_at is null)`;
/** Support looks at the inbox and changes nothing. Finance sees sales figures only. */
export const readsInbox = (role: Membership['role']) => role !== 'finance';
export const worksInbox = (role: Membership['role']) => role !== 'finance' && role !== 'support';

export type Membership = {
  role: 'owner' | 'manager' | 'agent' | 'finance' | 'support';
  completion_stage: 'Active' | 'Fulfilled';
  name: string;
  id: string;
  locale: 'en' | 'ar';
  currency: string;
  time_zone: string;
  sender_name: string | null;
  accent: string | null;
  logo_id: string | null;
  /** How long after a payment someone is told that nothing has been given yet. */
  fulfil_minutes: number;
};

const ownTeam = (conversation: string) => `${conversation}.team_id in (
    select team_id from team_members where user_id=current_setting('crm.actor',true))`;
/**
 * Conversations the current member may read. `membership()` sets the scope, and without it only own work matches.
 * A chat nobody owns is open to everyone who could take it.
 */
export const inScope = (conversation: string) => `(current_setting('crm.scope',true)='all'
  or ${conversation}.assignee=current_setting('crm.actor',true)
  or (current_setting('crm.scope',true)='teams' and ${ownTeam(conversation)})
  or (${conversation}.assignee is null and current_setting('crm.scope',true) in ('own','teams')
    and (${conversation}.team_id is null or ${ownTeam(conversation)})))`;

/** `hold` keeps the membership as it is until the transaction ends, which anything that writes needs. */
export async function membership(tx: Transaction, workspace: string, actor: string, hold = true) {
  const kept = (table: string) => (hold ? `for share of ${table}` : '');
  const row = (
    await tx.query<Membership>(
      `select ${memberFields},
      set_config('crm.scope',case when m.role='agent' then 'own' when m.role='manager' and m.scope='teams' then 'teams' else 'all' end,true)
      from memberships m join workspaces w on w.id=m.workspace_id
    where m.workspace_id=$1 and m.user_id=$2 and m.revoked_at is null ${kept('m')}`,
      [workspace, actor],
    )
  ).rows[0];
  if (row) return row;
  const visit = (
    await tx.query<Membership>(`${supportedWorkspaces} and g.workspace_id=$2 ${kept('g')}`, [
      actor,
      workspace,
    ])
  ).rows[0];
  if (!visit) throw new ClientError(403, 'denied');
  await tx.query("select set_config('crm.scope','all',true)");
  return visit;
}

/** Requires `membership()` earlier in the same transaction, which sets the readable scope. */
export async function requireConversation(tx: Transaction, id: string) {
  const query = await tx.query(`select id from conversations c where id=$1 and ${inScope('c')} for update`, [
    id,
  ]);
  if (!query.rows.length) throw new ClientError(404, 'missing', { subject: id });
}

/** Writes at most one row an hour for the same person and subject, so a page that refreshes does not bury the log. */
export async function auditOnce(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: string,
  subject: string,
) {
  const fresh = async () =>
    !(
      await tx.query(
        `select 1 from tenant_audit where workspace_id=$1 and actor=$2 and action=$3 and subject=$4
          and occurred_at>now()-interval '1 hour' limit 1`,
        [workspace, actor, action, subject],
      )
    ).rows.length;
  if (!(await fresh())) return;
  // A screen asks for several things at once, so the first request writes and the others find its row.
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [
    [workspace, actor, action, subject].join(' '),
  ]);
  if (await fresh()) await audit(tx, workspace, actor, action, subject);
}

/** What changed and why. Figures and states only: customer details and secrets never go in the log. */
export type AuditDetail = {
  before?: Record<string, string | number | boolean | null>;
  after?: Record<string, string | number | boolean | null>;
  reason?: string;
};

export async function audit(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: string,
  subject: string,
  detail: AuditDetail | null = null,
) {
  await tx.query(
    'insert into tenant_audit (workspace_id,id,actor,action,subject,detail) values ($1,$2,$3,$4,$5,$6)',
    [workspace, crypto.randomUUID(), actor, action, subject, detail],
  );
}
