import { z } from 'zod';
import { audit } from './access.ts';
import type { Transaction } from './db.ts';
import { ClientError } from './http.ts';

const seatLimit = z.number().int().min(1).max(100);
export const billingAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), seatLimit: seatLimit.default(3) }),
  z.object({ action: z.literal('seat-limit'), seatLimit }),
]);

export type BillingView = {
  seatsUsed: number;
  trial: {
    status: 'active' | 'ended';
    startedAt: string;
    endsAt: string;
    seatLimit: number;
  } | null;
};

async function lockCapacity(tx: Transaction, workspace: string) {
  // A capacity change and a redemption must use the same lock even before a trial row exists.
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 43712))', [workspace]);
}

export async function assertInvitedSeat(tx: Transaction, workspace: string, actor: string) {
  await lockCapacity(tx, workspace);
  const { rows } = await tx.query<{ full: boolean }>(
    `select exists(select 1 from workspace_billing b where b.workspace_id=$1 and b.seat_limit<=(
      select count(*) from memberships where workspace_id=$1 and revoked_at is null and user_id<>$2
    )) as full`,
    [workspace, actor],
  );
  if (rows[0].full) throw new ClientError(409, 'seatLimit');
}

export async function readBilling(tx: Transaction, workspace: string) {
  const { rows } = await tx.query<BillingView>(
    `select (select count(*)::int from memberships where workspace_id=$1 and revoked_at is null) as "seatsUsed",
    (select json_build_object('status',case when trial_ends_at>now() then 'active' else 'ended' end,
      'startedAt',trial_started_at,'endsAt',trial_ends_at,'seatLimit',seat_limit)
    from workspace_billing where workspace_id=$1) as trial`,
    [workspace],
  );
  return rows[0];
}

export async function updateBilling(
  tx: Transaction,
  workspace: string,
  actor: string,
  action: z.infer<typeof billingAction>,
) {
  await lockCapacity(tx, workspace);
  const current = await readBilling(tx, workspace);
  if (action.action === 'start' && current.trial) return current;
  if (action.action === 'seat-limit' && !current.trial) throw new ClientError(409, 'trialRequired');
  if (action.seatLimit < current.seatsUsed) throw new ClientError(409, 'seatLimit');
  if (action.action === 'start') {
    await tx.query('insert into workspace_billing (workspace_id,seat_limit) values ($1,$2)', [
      workspace,
      action.seatLimit,
    ]);
  } else if (action.seatLimit !== current.trial?.seatLimit) {
    await tx.query('update workspace_billing set seat_limit=$2 where workspace_id=$1', [
      workspace,
      action.seatLimit,
    ]);
  } else {
    return current;
  }
  await audit(tx, workspace, actor, `billing.${action.action}`, workspace);
  return readBilling(tx, workspace);
}
