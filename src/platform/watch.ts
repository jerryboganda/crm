import { audit } from '../access.ts';
import { chargeExtras, noticeOf, syncBilling } from '../billing.ts';
import { stripeSettings } from '../config.ts';
import { origin, scoped, type Transaction } from '../db.ts';
import { addressesOf } from '../identity.ts';
import { enqueue, type Job } from '../jobs.ts';
import { sendMail, type MailPurpose } from '../mail.ts';
import { homeOf } from '../places.ts';
import { accountOf, countUse, recordUse, storedBytes } from './usage.ts';

let nextRound = 0;

/** Once an hour for every business, because the operator sees what each one uses. The queue shares the work out between businesses. */
export async function scheduleBilling(clock = Date.now()) {
  if (clock < nextRound) return;
  nextRound = clock + 3_600_000;
  const { rows } = await scoped('', '', (tx) =>
    tx.query<{ workspace_id: string }>(
      'select workspace_id from billed_workspaces() union select workspace_id from open_workspaces()',
    ),
  );
  for (const { workspace_id } of rows)
    await scoped('', workspace_id, (tx) => enqueue(tx, workspace_id, 'billing.measure', workspace_id));
}

export async function measureUse({ workspace_id: workspace }: Job) {
  const { stale, closed } = await scoped('', workspace, async (tx) => ({
    stale: (
      await tx.query(
        `select 1 from subscriptions where synced_at is null or synced_at<now()-interval '1 day' or period_end<now()`,
      )
    ).rows.length,
    // The provider holds an invoice open for about an hour after a period ends, for exactly this last count.
    closed: (
      await tx.query<{ starts_at: Date; ends_at: Date }>(
        `select distinct starts_at,ends_at from usage_periods where ends_at<now() and ends_at>now()-interval '3 hours'`,
      )
    ).rows,
  }));
  if (stale && stripeSettings()) await syncBilling(workspace);
  for (const period of closed) await chargeExtras(workspace, period);
  await scoped('', workspace, async (tx) => {
    const account = await accountOf(tx, workspace);
    await recordUse(tx, workspace, account);
    for (const { measure, used, allowance } of await countUse(tx, workspace, account)) {
      const level = !allowance ? 0 : used >= allowance ? 100 : used >= allowance * 0.8 ? 80 : 0;
      const { rows } = await tx.query(
        `update usage_periods set told=$3::smallint where measure=$1 and starts_at=$2::timestamptz and told<$3::smallint returning 1`,
        [measure, account.starts_at.toISOString(), level],
      );
      if (rows.length) await enqueue(tx, workspace, 'billing.tell', `${measure}:${level}`);
    }
    const { rows: ending } = await tx.query(
      `update workspace_billing set reminded_at=now() where reminded_at is null and workspace_standing(workspace_id)='trial'
         and trial_ends_at<now()+interval '3 days' and exists (select 1 from platform_plans where offered) returning 1`,
    );
    if (ending.length) await enqueue(tx, workspace, 'billing.tell', 'trial');
    await remindOfEnd(tx, workspace);
    await tx.query(
      `insert into use_days (workspace_id,day,stored_bytes) values ($1,(now() at time zone 'UTC')::date,$2::bigint)
       on conflict (workspace_id,day) do update set stored_bytes=excluded.stored_bytes`,
      [workspace, Math.round(await storedBytes(tx, workspace))],
    );
  });
  await chargeExtras(workspace);
}

/**
 * Speaks of the end of a plan by hand three times: well ahead, in the last days, and once it has passed. An end that was
 * agreed on needs no last one. A renewal starts the count again.
 */
async function remindOfEnd(tx: Transaction, workspace: string) {
  const { rows } = await tx.query<{ reminded: number }>(
    `update subscriptions s set reminded=n.step from (select workspace_id,
         case when period_end<=now() then case when cancel_at is null then 3 else 0 end
           when period_end<=now()+interval '3 days' then 2 when period_end<=now()+${noticeOf('subscriptions')} then 1 else 0 end step
       from subscriptions where source='manual' and status='active') n
     where s.workspace_id=n.workspace_id and n.step>s.reminded returning s.reminded`,
  );
  if (!rows.length) return;
  await enqueue(tx, workspace, 'billing.tell', rows[0].reminded === 3 ? 'over' : 'ending');
}

const purposes: Record<string, MailPurpose> = {
  ending: 'plan-ending',
  over: 'plan-over',
  suspended: 'business-suspended',
  restored: 'business-restored',
  late: 'payment-late',
  trial: 'trial-ending',
  'messages:80': 'messages-near',
  'messages:100': 'messages-full',
  'ai:80': 'ai-near',
  'ai:100': 'ai-full',
};

/** Money and limits are the owners' business, so only they are told. */
export async function tellOwners({ workspace_id: workspace, subject }: Job) {
  const purpose = purposes[subject];
  if (!purpose) return;
  const found = await scoped('', workspace, async (tx) => {
    const { rows } = await tx.query<{ name: string; owners: string[]; fine: boolean }>(
      `select w.name,array(select user_id from memberships where workspace_id=w.id and role='owner' and revoked_at is null) owners,
         case $2 when 'late' then workspace_standing(w.id)<>'grace' when 'trial' then workspace_standing(w.id)<>'trial'
           when 'ending' then not exists (select 1 from subscriptions where source='manual' and status='active' and reminded in (1,2))
           when 'over' then not exists (select 1 from subscriptions where source='manual' and status='active' and reminded=3)
           when 'suspended' then not exists (select 1 from workspace_suspensions where restored_at is null)
           when 'restored' then exists (select 1 from workspace_suspensions where restored_at is null)
           else false end fine
       from workspaces w where w.id=$1`,
      [workspace, subject],
    );
    const { rows: staff } = ['ending', 'over'].includes(subject)
      ? await tx.query<{ user_id: string }>('select user_id from operators_to_tell()')
      : { rows: [] };
    const about = ['suspended', 'restored'].includes(subject) ? '/today' : '/settings/plan';
    return (
      rows[0] && {
        ...rows[0],
        operators: staff.map(({ user_id }) => user_id),
        url: `${await homeOf(tx)}${about}`,
      }
    );
  });
  // A payment that went through while this waited needs no warning.
  if (!found || found.fine) return;
  let told = false;
  try {
    for (const email of await addressesOf(found.owners))
      told = (await sendMail(purpose, email, found.url, found.name, '')) || told;
    // Whoever agreed the plan renews it, so they hear of its end as well.
    for (const email of await addressesOf(found.operators))
      await sendMail('client-plan', email, `${origin}/operator/plans`, found.name, '');
  } finally {
    // Without a mail account Today says it instead, and the log must not claim a warning that never left.
    if (told)
      await scoped('', workspace, (tx) => audit(tx, workspace, 'system', 'billing.owners_told', subject));
  }
}
