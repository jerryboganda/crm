import { z } from 'zod';
import { audit, membership } from './access.ts';
import { auth } from './auth.ts';
import { linksOnly, verifiesAccounts } from './config.ts';
import { origin, scoped, type Transaction } from './db.ts';
import { forgetOthers } from './devices.ts';
import { ClientError } from './http.ts';
import { identity } from './identity.ts';
import { limit } from './limits.ts';
import { sendMail } from './mail.ts';
import { accountOf, makePasswordLink, mayHandOver, type Opens, tellBusinesses } from './password-link.ts';
import { homeOf } from './places.ts';
import { digestOf, newToken } from './tokens.ts';

const delay = '24 hours';

/** Ends every session, except the one named, which has to enrol again before it opens anything protected. */
async function forgetAuthenticator(tx: Transaction, person: string, keep: string | null = null) {
  const removed = await tx.query('delete from "twoFactor" where "userId"=$1 returning 1', [person]);
  await tx.query('update "user" set "twoFactorEnabled"=false,"updatedAt"=now() where id=$1', [person]);
  await tx.query('delete from session where "userId"=$1 and id is distinct from $2', [person, keep]);
  await forgetOthers(tx, person, keep);
  await tx.query('update session set "mfaVerified"=false where "userId"=$1', [person]);
  await tx.query(
    'update authenticator_resets set cancelled_at=now() where user_id=$1 and cancelled_at is null and done_at is null',
    [person],
  );
  return removed.rows.length > 0;
}

/** The change already stands, so a mail failure is logged and not reported as a failed change. */
async function tellThem(email: string) {
  await sendMail('authenticator-removed', email, origin).catch(() =>
    console.error('An authenticator notice was not sent'),
  );
}

export const replacement = z.object({
  password: z.string().min(1).max(128),
  code: z.string().trim().min(6).max(40),
});

export async function replaceAuthenticator(request: Request, input: z.infer<typeof replacement>) {
  if (!verifiesAccounts()) throw new ClientError(404, 'missing');
  const { api } = await auth();
  const { headers } = request;
  const current = await api.getSession({ headers });
  if (!current) throw new ClientError(401, 'signIn');
  await limit('authenticator', current.user.id);
  const { password, code } = input;
  try {
    await api.verifyPassword({ headers, body: { password } });
    if (/^\d{6}$/.test(code)) await api.verifyTOTP({ headers, body: { code } });
    else await api.verifyBackupCode({ headers, body: { code, disableSession: true } });
  } catch {
    throw new ClientError(403, 'authenticatorRefused');
  }
  await identity((tx) => forgetAuthenticator(tx, current.user.id, current.session.id));
  await tellThem(current.user.email);
  return { id: current.user.id };
}

/** An owner helps their own staff. Anyone with privileges outside this business has to ask the operator. */
export async function resetMember(actor: string, workspace: string, member: string) {
  if (!verifiesAccounts()) throw new ClientError(404, 'missing');
  const enrolled = await identity(async (tx) => {
    const { rows } = await tx.query<{ email: string }>(
      'select email from "user" where id=$1 and "twoFactorEnabled"',
      [member],
    );
    return rows[0];
  });
  await scoped(
    actor,
    workspace,
    async (tx) => {
      if ((await membership(tx, workspace, actor)).role !== 'owner') throw new ClientError(403, 'denied');
      const { rows } = await tx.query<{ elsewhere: boolean }>(
        `select privileged_elsewhere(user_id,workspace_id) elsewhere from memberships
         where workspace_id=$1 and user_id=$2 and (role<>'owner' or deputy) and revoked_at is null`,
        [workspace, member],
      );
      if (!rows[0]) throw new ClientError(404, 'missing');
      if (rows[0].elsewhere) throw new ClientError(409, 'resetNeedsSupport');
      if (!enrolled) throw new ClientError(409, 'noAuthenticator');
      await audit(tx, workspace, actor, 'staff.authenticator_reset', member);
    },
    'reset-authenticator',
  );
  await identity((tx) => forgetAuthenticator(tx, member));
  if (enrolled) await tellThem(enrolled.email);
  return { id: member };
}

/** For a service without mail, where nobody can ask for a new password alone. */
export async function memberPasswordLink(actor: string, workspace: string, member: string) {
  const home = await scoped(
    actor,
    workspace,
    async (tx) => {
      if ((await membership(tx, workspace, actor)).role !== 'owner') throw new ClientError(403, 'denied');
      if (!linksOnly()) throw new ClientError(404, 'missing');
      const { rows } = await tx.query<{ elsewhere: boolean }>(
        `select works_elsewhere(user_id,workspace_id) elsewhere from memberships
         where workspace_id=$1 and user_id=$2 and (role<>'owner' or deputy) and revoked_at is null`,
        [workspace, member],
      );
      if (!rows[0]) throw new ClientError(404, 'missing');
      if (rows[0].elsewhere) throw new ClientError(409, 'passwordElsewhere');
      await audit(tx, workspace, actor, 'staff.password_link', member);
      return homeOf(tx);
    },
    'password-link',
  );
  const url = await identity((tx) => makePasswordLink(tx, actor, `Owner of ${workspace}`, member, home));
  return { id: member, url };
}

/** The way back in for an owner. Every business the account opens has it in its log, and its owners get a notice. */
export async function passwordLink(operator: string, email: string, reason: string) {
  if (!linksOnly()) throw new ClientError(404, 'missing');
  const person = await identity((tx) => accountOf(tx, email));
  if (!person) throw new ClientError(404, 'noAccount');
  await scoped(operator, '', async (tx) => {
    const { rows: opens } = await tx.query<Opens>('select * from businesses_of($1)', [person]);
    const { rows } = await tx.query<{ operator: boolean }>('select is_operator($1) operator', [person]);
    if (!mayHandOver(opens, rows[0].operator))
      throw new ClientError(409, opens.length ? 'passwordNotOwner' : 'passwordNowhere');
    await tellBusinesses(tx, operator, person, opens, reason);
  });
  return { url: await identity((tx) => makePasswordLink(tx, operator, reason, person, origin)) };
}

/** The person is told first and has a day to stop it, because an operator cannot see who is really asking. */
export async function requestReset(operator: string, email: string, reason: string) {
  const token = newToken();
  return identity(async (tx) => {
    const { rows } = await tx.query<{ id: string; email: string }>(
      'select id,email from "user" where lower(email)=lower($1) and "twoFactorEnabled"',
      [email],
    );
    if (!rows[0]) throw new ClientError(404, 'noAuthenticator');
    const made = await tx.query<{ id: string }>(
      `insert into authenticator_resets (user_id,requested_by,reason,cancel_digest,run_at)
       values ($1,$2,$3,$4,now()+$5::interval) on conflict (user_id) where cancelled_at is null and done_at is null
       do nothing returning id`,
      [rows[0].id, operator, reason, digestOf(token), delay],
    );
    if (!made.rows[0]) throw new ClientError(409, 'resetWaiting');
    const url = `${origin}/keep-authenticator#${token}`;
    // Without mail the operator passes the warning on, so the person can still stop it.
    if (linksOnly()) return { id: made.rows[0].id, url };
    // Inside the transaction, so a warning that cannot be sent leaves no reset behind.
    try {
      await sendMail('authenticator-reset', rows[0].email, url);
    } catch {
      throw new ClientError(502, 'mailFailed');
    }
    return { id: made.rows[0].id };
  });
}

export type WaitingReset = { id: string; email: string; reason: string; run_at: string };
export const waitingResets = () =>
  identity(
    async (tx) =>
      (
        await tx.query<WaitingReset>(
          `select r.id,u.email,r.reason,r.run_at from authenticator_resets r join "user" u on u.id=r.user_id
           where r.cancelled_at is null and r.done_at is null order by r.run_at,r.id limit 100`,
        )
      ).rows,
  );

export async function cancelReset(by: { id: string } | { token: string }) {
  const [column, value] = 'id' in by ? ['id::text', by.id] : ['cancel_digest', digestOf(by.token)];
  const { rows } = await identity((tx) =>
    tx.query<{ id: string }>(
      `update authenticator_resets set cancelled_at=now()
       where ${column}=$1 and cancelled_at is null and done_at is null returning id`,
      [value],
    ),
  );
  if (!rows[0]) throw new ClientError(404, 'resetClosed');
  return { id: rows[0].id };
}

export async function finishResets() {
  const people = await identity(async (tx) => {
    // Signing in with the authenticator shows that it is not lost.
    await tx.query(
      `update authenticator_resets r set cancelled_at=now() where cancelled_at is null and done_at is null
       and exists (select 1 from session s where s."userId"=r.user_id and s."mfaVerified" and s."createdAt">r.created_at)`,
    );
    const { rows } = await tx.query<{ user_id: string; email: string }>(
      `update authenticator_resets r set done_at=now() from "user" u where u.id=r.user_id
         and r.run_at<=now() and r.cancelled_at is null and r.done_at is null returning r.user_id,u.email`,
    );
    for (const { user_id } of rows) await forgetAuthenticator(tx, user_id);
    return rows;
  });
  for (const { email } of people) await tellThem(email);
}
