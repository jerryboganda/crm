import { z } from 'zod';
import { audit } from './access.ts';
import { requireUser } from './auth.ts';
import { backupsOn, linksOnly, sendsMail, signupOpen, verifiesAccounts } from './config.ts';
import { origin, scoped, type Transaction } from './db.ts';
import { ClientError, uuid } from './http.ts';
import { identity } from './identity.ts';
import { sendMail } from './mail.ts';
import { platformLook } from './platform-look.ts';
import { cancelReset, passwordLink, requestReset, waitingResets } from './recovery.ts';
import { operatorGrants, requestSupport, supportRequest } from './support.ts';
import { digestOf, newToken } from './tokens.ts';
import type { Trouble as ServiceTrouble } from './watch.ts';

export async function onlyOperators(tx: Transaction) {
  const { rows } = await tx.query<{ yes: boolean }>('select acting_operator() yes');
  if (!rows[0].yes) throw new ClientError(403, 'denied');
}

export async function requireOperator(request: Request) {
  const person = await requireUser(request);
  const { rows } = await scoped(person.id, '', (tx) =>
    tx.query<{ operator: boolean }>('select acting_operator() operator'),
  );
  if (!rows[0].operator) throw new ClientError(404, 'missing');
  // The console reaches every business, so its people carry an authenticator wherever accounts are real (DEC-016).
  if (verifiesAccounts() && !person.mfaEnrolled) throw new ClientError(403, 'authenticatorRequired');
  return person;
}

export const pauseTargets = ['followups', 'ai', 'updates'] as const;
export type PauseTarget = (typeof pauseTargets)[number];
export type Trouble = 'work' | 'channel' | 'website' | 'updates' | 'sending' | 'ai' | 'late' | 'notices';

type Client = {
  id: string;
  name: string;
  created_at: string;
  ready: boolean;
  staff: number;
  conversations: number;
  active_week: number;
  last_activity: string | null;
  waiting_jobs: number;
  failed_jobs: number;
  messaging: boolean;
  commerce: boolean;
  trial_ends_at: string | null;
};
type FailedJob = {
  workspace_id: string;
  id: string;
  business: string;
  kind: string;
  attempts: number;
  failed_at: string;
  last_error: string | null;
};
type Health = {
  checked_at: string;
  worker_at: string | null;
  overdue_jobs: number;
  oldest_overdue: string | null;
  backup_at: string | null;
};
type Copies = {
  /** Null while no copy ever left the server. */
  outside_at: string | null;
  here_at: string | null;
  seen_at: string | null;
  restored_at: string | null;
};
/** Seconds for half of the messages and for 95 in 100, over the last `hours`. Null while there is nothing to measure. */
export type Delays = {
  hours: number;
  /** Shown on a screen that was open and online, and how many of those within two seconds. */
  seen: number;
  quick: number;
  seen_half: number | null;
  seen_most: number | null;
  /** Everything a webhook brought, with the time each took to reach this server. */
  arrived: number;
  outside_half: number | null;
  outside_most: number | null;
  /** Found by reading the chats again, because no webhook brought them. */
  recovered: number;
};

/** Everyone who runs the service, and which of them takes the alerts. */
async function alertOperators(operator: string) {
  const { rows } = await scoped(operator, '', (tx) =>
    tx.query<{ user_id: string; takes_alerts: boolean }>('select * from operator_people()'),
  );
  const { rows: names } = await identity((tx) =>
    tx.query<{ id: string; name: string }>('select id,name from "user" where id=any($1::text[])', [
      rows.map(({ user_id }) => user_id),
    ]),
  );
  return rows.map(({ user_id: id, takes_alerts }) => ({
    id,
    name: names.find((one) => one.id === id)?.name ?? '',
    takes_alerts,
  }));
}

export async function readConsole(operator: string) {
  const [resets, people, totals] = await Promise.all([
    waitingResets(),
    alertOperators(operator),
    scoped(operator, '', async (tx) => ({
      health: (await tx.query<Health>('select * from operator_health()')).rows[0],
      delays: (await tx.query<Delays>('select * from operator_delays()')).rows,
      clients: (await tx.query<Client>('select * from operator_workspaces()')).rows,
      failed: (await tx.query<FailedJob>('select * from operator_failed_jobs()')).rows,
      owners: (
        await tx.query<{ id: string; email: string; expires_at: string }>('select * from approved_owners()')
      ).rows,
      alerts: (
        await tx.query<{ workspace_id: string; business: string; code: Trouble; opened_at: string }>(
          'select * from operator_alerts()',
        )
      ).rows,
      service: (
        await tx.query<{
          code: ServiceTrouble;
          opened_at: string;
          told_to: string | null;
          detail: string | null;
        }>('select * from operator_service_alerts()')
      ).rows,
      /** Null where this installation keeps no backups. */
      copies: backupsOn() ? (await tx.query<Copies>('select * from operator_copies()')).rows[0] : null,
      pauses: (
        await tx.query<{
          workspace_id: string;
          business: string;
          target: PauseTarget;
          reason: string;
          paused_at: string;
        }>('select * from operator_pauses()')
      ).rows,
      closures: (
        await tx.query<{ workspace_id: string; business: string; requested_at: string; erase_at: string }>(
          'select * from operator_closures()',
        )
      ).rows,
      grants: await operatorGrants(tx, operator),
    })),
  ]);
  return {
    ...totals,
    people,
    resets,
    /** Without it an alert reaches phones and this page only. */
    mail: sendsMail(),
    signupOpen: signupOpen(),
    recovery: verifiesAccounts(),
    links: linksOnly(),
  };
}
export type Console = Awaited<ReturnType<typeof readConsole>>;

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const consoleAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('retry-job'), workspace: uuid, job: uuid }),
  z.object({
    action: z.literal('pause-work'),
    workspace: uuid,
    target: z.enum(pauseTargets),
    /** The business reads this, so it has to say why. */
    reason: z.string().trim().min(3).max(300),
  }),
  z.object({ action: z.literal('resume-work'), workspace: uuid, target: z.enum(pauseTargets) }),
  supportRequest.extend({ action: z.literal('request-support') }),
  z.object({ action: z.literal('withdraw-support'), workspace: uuid, grant: uuid }),
  z.object({ action: z.literal('approve-owner'), email }),
  z.object({ action: z.literal('withdraw-owner'), approval: uuid }),
  z.object({ action: z.literal('reset-authenticator'), email, reason: z.string().trim().min(10).max(500) }),
  z.object({ action: z.literal('alert-operator'), person: z.string().min(1).max(100).nullable() }),
  z.object({ action: z.literal('cancel-reset'), reset: uuid }),
  z.object({ action: z.literal('password-link'), email, reason: z.string().trim().min(10).max(500) }),
]);

export async function actConsole(
  operator: { id: string; name: string },
  action: z.infer<typeof consoleAction>,
): Promise<unknown> {
  switch (action.action) {
    case 'request-support':
      return requestSupport(operator, action);
    case 'reset-authenticator':
      if (!verifiesAccounts()) throw new ClientError(404, 'missing');
      return requestReset(operator.id, action.email, action.reason);
    case 'cancel-reset':
      return cancelReset({ id: action.reset });
    case 'alert-operator':
      return scoped(operator.id, '', async (tx) => {
        await onlyOperators(tx);
        const { rows } = await tx.query<{ done: boolean }>('select name_alert_operator($1) done', [
          action.person,
        ]);
        if (!rows[0].done) throw new ClientError(404, 'missing');
        return { id: action.person };
      });
    case 'password-link':
      return passwordLink(operator.id, action.email, action.reason);
    case 'retry-job':
      return scoped(operator.id, action.workspace, async (tx) => {
        const { rows } = await tx.query(
          `update jobs set failed_at=null,last_error=null,attempts=0,run_at=now()
           where id=$1 and failed_at is not null returning id`,
          [action.job],
        );
        if (!rows.length) throw new ClientError(409, 'jobGone');
        await audit(tx, action.workspace, operator.id, 'operator.job_retried', action.job);
        return { id: action.job };
      });
    case 'pause-work':
      return scoped(operator.id, action.workspace, async (tx) => {
        await onlyOperators(tx);
        const { rows } = await tx.query(
          `insert into service_pauses (workspace_id,target,reason,paused_by) select id,$2,$3,$4 from workspaces where id=$1
           on conflict (workspace_id,target) do update set reason=excluded.reason,paused_by=excluded.paused_by returning 1`,
          [action.workspace, action.target, action.reason, operator.id],
        );
        if (!rows.length) throw new ClientError(404, 'missing');
        await audit(tx, action.workspace, operator.id, 'operator.work_paused', action.target, {
          reason: action.reason,
        });
        return { target: action.target };
      });
    case 'resume-work':
      return scoped(operator.id, action.workspace, async (tx) => {
        await onlyOperators(tx);
        const { rows } = await tx.query('delete from service_pauses where target=$1 returning 1', [
          action.target,
        ]);
        if (rows.length)
          await audit(tx, action.workspace, operator.id, 'operator.work_resumed', action.target);
        return { target: action.target };
      });
    case 'withdraw-support':
      return scoped(operator.id, action.workspace, async (tx) => {
        const { rows } = await tx.query(
          `update support_grants set ended_at=now() where id=$1 and operator_id=$2 and declined_at is null
             and ended_at is null returning id`,
          [action.grant, operator.id],
        );
        if (!rows.length) throw new ClientError(409, 'supportClosed');
        await audit(tx, action.workspace, operator.id, 'support.end', action.grant);
        return { id: action.grant };
      });
    case 'approve-owner':
      // Read first, because the mail below goes out in the middle of a transaction.
      await platformLook();
      return scoped(operator.id, '', async (tx) => {
        if (linksOnly()) {
          const token = newToken();
          const { rows } = await tx.query<{ id: string }>('select approve_owner($1,$2) id', [
            action.email,
            digestOf(token),
          ]);
          return { ...rows[0], url: `${origin}/today#owner=${token}` };
        }
        const { rows } = await tx.query<{ id: string }>('select approve_owner($1) id', [action.email]);
        // Inside the transaction, so the list never shows someone who was not told.
        try {
          await sendMail('owner-approved', action.email, origin);
        } catch {
          throw new ClientError(502, 'mailFailed');
        }
        return rows[0];
      });
    case 'withdraw-owner':
      return scoped(operator.id, '', async (tx) => {
        const { rows } = await tx.query<{ gone: boolean }>('select withdraw_owner($1) gone', [
          action.approval,
        ]);
        if (!rows[0].gone) throw new ClientError(404, 'missing');
        return { id: action.approval };
      });
  }
}
