import { z } from 'zod';
import { audit } from '../access.ts';
import { lockCapacity, seatsTaken } from '../billing.ts';
import { chatwootPlatform, linksOnly } from '../config.ts';
import { scoped, type Transaction } from '../db.ts';
import { ClientError, timeZone, uuid } from '../http.ts';
import { inviteAdmin } from '../invitations.ts';
import { enqueue } from '../jobs.ts';
import { onlyOperators } from '../operators.ts';
import { agree, agreement } from './by-hand.ts';
import type { Standing } from './usage.ts';

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const cap = (least: number) => z.number().int().min(least).max(1000).nullable();
/** An empty figure leaves it to the plan. */
const limits = { seats: cap(1), channels: cap(1), numbers: cap(0) };
export const businessAction = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('create'),
      /** Chosen by the browser, so asking twice never makes two businesses. */
      request: uuid,
      name: z.string().trim().min(1).max(140),
      admin: email,
      locale: z.enum(['en', 'ar']),
      currency: z.string().regex(/^[A-Z]{3}$/),
      timeZone,
      ...limits,
      /** Left empty, the business starts on the trial once its admin comes in, if there is one. */
      agreement: agreement.nullable(),
    })
    .strict(),
  z.object({ action: z.literal('admin-link'), workspace: uuid, admin: email }).strict(),
  z.object({ action: z.literal('limits'), workspace: uuid, ...limits }).strict(),
  z
    .object({
      action: z.literal('suspend'),
      workspace: uuid,
      /** The staff read this, so it has to say why. */
      reason: z.string().trim().min(3).max(300),
    })
    .strict(),
  z.object({ action: z.literal('restore'), workspace: uuid }).strict(),
]);
type BusinessAction = z.infer<typeof businessAction>;
type Limits = { seats: number | null; channels: number | null; numbers: number | null };

export type Business = {
  id: string;
  name: string;
  created_at: string;
  time_zone: string;
  standing: Standing;
  closing: boolean;
  suspended_at: string | null;
  suspended_for: string | null;
  seats_used: number;
  seats: number | null;
  channels_used: number;
  channels: number | null;
  numbers_used: number;
  numbers: number | null;
  /** What the operator set, beside what holds in the end. */
  own_seats: number | null;
  own_channels: number | null;
  own_numbers: number | null;
  /** People whose screen was open in the last 15 minutes. A seat is taken whether or not anybody sits in it. */
  at_work: number;
  most_at_once: number | null;
  most_on: string | null;
  messages: number | null;
  messages_allowed: number | null;
  ai: number | null;
  ai_allowed: number | null;
  stored_bytes: number | null;
  admin_email: string | null;
  admin_until: string | null;
  admin_sent: string | null;
};

/** As many as `operator_businesses` lists. The search finds the rest. */
const listed = 500;

/** States and counts only. Nothing here comes from a conversation or names a customer. */
export async function readBusinesses(operator: string, find = '') {
  return scoped(operator, '', async (tx) => {
    await onlyOperators(tx);
    const { rows: businesses } = await tx.query<Business>(
      'select b.*,b.most_on::text most_on from operator_businesses($1) b',
      [find.trim()],
    );
    const { rows: plans } = await tx.query<{
      id: string;
      name: string;
      currency: string;
      seat_minor: number;
      every: string;
    }>(
      `select id,name,currency,seat_minor,every from platform_plans where starts_with(price_id,'manual:') order by name,id`,
    );
    const { rows: offers } = await tx.query('select 1 from platform_plans where offered limit 1');
    return {
      businesses,
      more: businesses.length === listed,
      plans,
      trials: offers.length > 0,
      links: linksOnly(),
    };
  });
}
export type BusinessesView = Awaited<ReturnType<typeof readBusinesses>>;

export async function setLimits(tx: Transaction, workspace: string, operator: string, wanted: Limits) {
  await lockCapacity(tx, workspace);
  if (wanted.seats !== null && (await seatsTaken(tx, workspace)) > wanted.seats)
    throw new ClientError(409, 'seatsInUse');
  const { rows } = await tx.query<Limits>('select seats,channels,numbers from workspace_limits');
  const before: Limits = rows[0] ?? { seats: null, channels: null, numbers: null };
  const { seats, channels, numbers } = wanted;
  if (before.seats === seats && before.channels === channels && before.numbers === numbers) return;
  await tx.query(
    `insert into workspace_limits (workspace_id,seats,channels,numbers,set_by) values ($1,$2,$3,$4,$5)
     on conflict (workspace_id) do update set seats=excluded.seats,channels=excluded.channels,numbers=excluded.numbers,
       set_by=excluded.set_by,set_at=now()`,
    [workspace, seats, channels, numbers, operator],
  );
  await audit(tx, workspace, operator, 'operator.limits', workspace, {
    before,
    after: { seats, channels, numbers },
  });
}

/** The company itself, once for one id. Whether this call made it is what comes back. */
export async function insertBusiness(
  tx: Transaction,
  operator: string,
  company: { id: string; name: string; locale: 'en' | 'ar'; currency: string; timeZone: string },
) {
  const { rows } = await tx.query(
    `insert into workspaces (id,name,locale,currency,time_zone,completion_stage) values ($1,$2,$3,$4,$5,'Fulfilled')
     on conflict (id) do nothing returning id`,
    [company.id, company.name, company.locale, company.currency, company.timeZone],
  );
  if (!rows.length) return false;
  await audit(tx, company.id, operator, 'operator.business_created', company.id);
  if (chatwootPlatform()) await enqueue(tx, company.id, 'chatwoot.provision', company.id);
  return true;
}

async function create(operator: string, action: Extract<BusinessAction, { action: 'create' }>) {
  const { request: id, name, admin, locale, currency, seats, channels, numbers } = action;
  return scoped(operator, id, async (tx) => {
    await onlyOperators(tx);
    if (await insertBusiness(tx, operator, { id, name, locale, currency, timeZone: action.timeZone })) {
      if ([seats, channels, numbers].some((one) => one !== null))
        await setLimits(tx, id, operator, { seats, channels, numbers });
      if (action.agreement) await agree(tx, id, operator, action.agreement);
    } else {
      // The answer got lost. Only somebody's own unfinished request may be asked for again.
      const { rows: own } = await tx.query(
        `select 1 from tenant_audit where action='operator.business_created' and actor=$1 and subject=$2`,
        [operator, id],
      );
      if (!own.length) throw new ClientError(409, 'changed');
    }
    return adminLink(tx, id, operator, admin);
  });
}

async function adminLink(tx: Transaction, workspace: string, operator: string, admin: string) {
  if (await seatsTaken(tx, workspace)) throw new ClientError(409, 'adminInside');
  const { url } = await inviteAdmin(tx, workspace, operator, admin);
  await audit(tx, workspace, operator, 'operator.admin_invited', workspace);
  return { id: workspace, url };
}

/**
 * What waited is not sent late: the customer has moved on. Staff see why on each reply and can send it after all.
 * Automatic messages are held back for good, because their rules have to look again.
 */
async function dropWaiting(tx: Transaction, workspace: string) {
  await tx.query(
    `update messages set failure=case when attempted_at is not null then failure when outreach_id is null then 'suspended' else 'heldBack' end,
       state=case when attempted_at is null then 'failed' else 'unsure' end
     where workspace_id=$1 and direction='outgoing' and state in ('queued','sending')`,
    [workspace],
  );
  await tx.query(
    `update comment_actions set failure=case when attempted_at is null then 'suspended' else failure end,settled_at=now(),
       state=case when attempted_at is null then 'failed' else 'unsure' end
     where workspace_id=$1 and state in ('queued','sending')`,
    [workspace],
  );
  await tx.query(
    `delete from jobs where kind in ('message.send','comment.act','message.retry','away.reply','agent.reply','push.send','push.alert','push.spending','digest.send')`,
  );
}

/** An offer for last week is no news. The owner looks at it again, and one whose time is still to come stays as it is. */
const askAgain = (tx: Transaction) =>
  tx.query(
    `update broadcasts set approved_by=null,approved_at=null,asked_by=null,updated_at=now()
     where approved_at is not null and started_at is null and stopped_at is null and coalesce(due_at,approved_at)<=now()`,
  );

/** One change to one business, in the transaction of whoever asks, so that a caller can note it in the same step. */
export async function applyBusiness(
  tx: Transaction,
  operator: string,
  action: Exclude<BusinessAction, { action: 'create' }>,
) {
  const { workspace } = action;
  const { rows: found } = await tx.query('select 1 from workspaces where id=$1', [workspace]);
  if (!found.length) throw new ClientError(404, 'missing');
  switch (action.action) {
    case 'admin-link':
      return adminLink(tx, workspace, operator, action.admin);
    case 'limits':
      await setLimits(tx, workspace, operator, action);
      return { id: workspace };
    case 'suspend': {
      const { rows } = await tx.query<{ id: string }>(
        `insert into workspace_suspensions (workspace_id,reason,suspended_by) values ($1,$2,$3)
         on conflict (workspace_id) where restored_at is null do nothing returning id`,
        [workspace, action.reason, operator],
      );
      if (!rows.length) throw new ClientError(409, 'alreadySuspended');
      await audit(tx, workspace, operator, 'operator.suspended', rows[0].id, { reason: action.reason });
      await enqueue(tx, workspace, 'billing.tell', 'suspended');
      return { id: workspace };
    }
    case 'restore': {
      const { rows } = await tx.query<{ id: string }>(
        'update workspace_suspensions set restored_at=now(),restored_by=$1 where restored_at is null returning id',
        [operator],
      );
      if (!rows.length) throw new ClientError(409, 'notSuspended');
      await dropWaiting(tx, workspace);
      await askAgain(tx);
      await audit(tx, workspace, operator, 'operator.restored', rows[0].id);
      await enqueue(tx, workspace, 'billing.tell', 'restored');
      return { id: workspace };
    }
  }
}

export async function actBusinesses(
  operator: string,
  action: BusinessAction,
): Promise<{ id: string; url?: string }> {
  if (action.action === 'create') return create(operator, action);
  return scoped(operator, action.workspace, async (tx) => {
    await onlyOperators(tx);
    return applyBusiness(tx, operator, action);
  });
}
