import { audit, can, inMoneyScope, membership } from './access.ts';
import { releaseOrder } from './claims.ts';
import type { Transaction } from './db.ts';
import { ClientError } from './http.ts';

export type IssueKind = 'payment' | 'refund' | 'duplicate' | 'stock' | 'account' | 'missing' | 'connection';
export type Issue = {
  id: string;
  kind: IssueKind;
  subject: string;
  code: string;
  ref: string | null;
  event_id: string | null;
  owner_id: string | null;
  opened_at: string;
};

/** Something a person has to settle. The same problem reported twice stays one entry. */
export async function openIssue(
  tx: Transaction,
  workspace: string,
  issue: {
    kind: IssueKind;
    subject: string;
    code: string;
    ref?: string | null;
    event?: string | null;
    owner?: string | null;
  },
) {
  const { rows } = await tx.query<{ id: string }>(
    `insert into sales_issues (workspace_id,kind,subject,code,ref,event_id,owner_id)
     values ($1,$2,$3,$4,$5,$6,$7) on conflict do nothing returning id`,
    [
      workspace,
      issue.kind,
      issue.subject.slice(0, 200),
      issue.code,
      issue.ref ?? null,
      issue.event ?? null,
      issue.owner ?? null,
    ],
  );
  return rows[0]?.id ?? null;
}

/** Closes what has since put itself right, so nobody works on a problem that is over. */
export const settleIssues = (tx: Transaction, kind: IssueKind, subject: string, resolution: string) =>
  tx.query(
    `update sales_issues set resolved_at=now(),resolution=$3 where kind=$1 and subject=$2 and resolved_at is null`,
    [kind, subject.slice(0, 200), resolution],
  );

/** Closes the reports about details of items from the website, except the ones that still hold. */
export const settleDetails = (tx: Transaction, still: string[], resolution: string) =>
  tx.query(
    `update sales_issues set resolved_at=now(),resolution=$2 where kind='connection' and code='offerDetails'
       and resolved_at is null and subject<>all($1::text[])`,
    [still, resolution],
  );

export async function closeIssue(
  tx: Transaction,
  workspace: string,
  actor: string,
  issue: Issue,
  resolution: string,
) {
  await tx.query('update sales_issues set resolved_at=now(),resolved_by=$2,resolution=$3 where id=$1', [
    issue.id,
    actor,
    resolution,
  ]);
  if (issue.ref) await releaseOrder(tx, workspace, issue.ref);
  await audit(tx, workspace, actor, 'sales.issue_closed', issue.id, { reason: resolution });
}

/** Which problems someone who may verify payments can reach. One without an order concerns the whole business. */
export const issueInScope = `case when i.ref is null then current_setting('crm.scope',true)<>'teams' else exists (
    select 1 from orders o join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
      join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
      join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
    where o.ref=i.ref and ${inMoneyScope('c')}) end`;

export async function requireIssue(tx: Transaction, id: string) {
  const { rows } = await tx.query<Issue>(
    `select id,kind,subject,code,ref,event_id,owner_id,opened_at from sales_issues i
     where id=$1 and resolved_at is null and ${issueInScope} for update of i`,
    [id],
  );
  if (!rows[0]) throw new ClientError(409, 'closed');
  return rows[0];
}

/** Money is confirmed and corrected by people who were given that right, whatever else they do here. */
export async function requireReviewer(tx: Transaction, workspace: string, actor: string) {
  const member = await membership(tx, workspace, actor);
  if (!can(member, 'verify_payments')) throw new ClientError(403, 'denied');
  return member;
}
