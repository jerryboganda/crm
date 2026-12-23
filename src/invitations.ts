import { createHmac } from 'node:crypto';
import { audit, type Membership } from './access.ts';
import { linksOnly } from './config.ts';
import { database, scoped, type Transaction } from './db.ts';
import { ClientError } from './http.ts';
import { enqueue, type Job } from './jobs.ts';
import { sendMail } from './mail.ts';
import { homeOf } from './places.ts';
import { digestOf } from './tokens.ts';

type Role = Exclude<Membership['role'], 'owner' | 'support'>;
export type OpenInvitation = {
  id: string;
  email: string;
  role: Role;
  expires_at: string;
  sent_at: string | null;
  failed: boolean;
};

/** Derived, so the link can be sent again without ever storing it. */
async function tokenFor(workspace: string, id: string) {
  const { secret } = await database();
  return createHmac('sha256', secret)
    .update(JSON.stringify(['invitation-v1', workspace, id]))
    .digest('hex');
}
const linkFor = async (tx: Transaction, workspace: string, id: string) =>
  `${await homeOf(tx)}/today#invite=${workspace}.${await tokenFor(workspace, id)}`;

export async function invite(tx: Transaction, workspace: string, actor: string, email: string, role: Role) {
  const id = crypto.randomUUID();
  const { rows } = await tx.query<{ id: string }>(
    `insert into invitations (workspace_id,id,digest,email,role,issuer) values ($1,$2,$3,$4,$5,$6)
     on conflict (workspace_id,lower(email)) where used_at is null and revoked_at is null
     do update set role=excluded.role,issuer=excluded.issuer,expires_at=now()+interval '48 hours',sent_at=null
     returning id`,
    [workspace, id, digestOf(await tokenFor(workspace, id)), email, role, actor],
  );
  if (!linksOnly()) await enqueue(tx, workspace, 'invitation.send', rows[0].id);
  await audit(tx, workspace, actor, 'invitation.issued', role);
  return { id: rows[0].id, url: await linkFor(tx, workspace, rows[0].id) };
}

export async function cancelInvitation(tx: Transaction, workspace: string, actor: string, id: string) {
  const { rows } = await tx.query(
    `update invitations set revoked_at=now() where id=$1 and used_at is null and revoked_at is null returning id`,
    [id],
  );
  if (!rows.length) throw new ClientError(404, 'missing');
  await tx.query("delete from jobs where kind='invitation.send' and subject=$1", [id]);
  await audit(tx, workspace, actor, 'invitation.cancelled', id);
  return { id };
}

export async function listInvitations(tx: Transaction) {
  return (
    await tx.query<OpenInvitation>(
      `select i.id,i.email,i.role,i.expires_at,i.sent_at,coalesce(j.failed_at is not null,false) failed
       from invitations i left join jobs j on j.workspace_id=i.workspace_id and j.kind='invitation.send' and j.subject=i.id::text
       where i.used_at is null and i.revoked_at is null order by i.expires_at desc,i.id limit 100`,
    )
  ).rows;
}

/** Marks an invitation used and returns its role. An id is accepted only from a person who has proved the address. */
export async function useInvitation(
  tx: Transaction,
  person: { email: string; emailVerified?: boolean },
  proof: { token?: string; invitation?: string },
) {
  if (!proof.token && !person.emailVerified) throw new ClientError(403, 'denied');
  const { rows } = await tx.query<{ role: Role }>(
    `update invitations set used_at=now()
     where (digest=$1 or id=$2) and lower(email)=lower($3) and used_at is null and revoked_at is null and expires_at>now()
       and exists (select 1 from memberships where user_id=invitations.issuer
         and workspace_id=invitations.workspace_id and role='owner' and revoked_at is null) returning role`,
    [proof.token ? digestOf(proof.token) : null, proof.token ? null : proof.invitation, person.email],
  );
  if (!rows.length) throw new ClientError(403, 'invitationClosed');
  return rows[0].role;
}

export const invitationsFor = async (tx: Transaction, email: string) =>
  (
    await tx.query<{
      workspace_id: string;
      id: string;
      business: string;
      role: Role;
    }>('select * from open_invitations($1)', [email])
  ).rows;

export async function sendInvitation({ workspace_id: workspace, subject: id }: Job) {
  const invitation = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{
      email: string;
      business: string;
      sender: string | null;
    }>(
      `select i.email,w.name business,w.sender_name sender from invitations i join workspaces w on w.id=i.workspace_id
           where i.id=$1 and i.used_at is null and i.revoked_at is null and i.expires_at>now()`,
      [id],
    );
    return rows[0] && { ...rows[0], url: await linkFor(tx, workspace, id) };
  });
  if (!invitation) return;
  const { email, url, business, sender } = invitation;
  if (await sendMail('invitation', email, url, business, sender ?? business))
    await scoped('', workspace, (tx) => tx.query('update invitations set sent_at=now() where id=$1', [id]));
}
