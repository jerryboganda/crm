import { z } from 'zod';
import type { Transaction } from '../../db.ts';
import { note } from './audit.ts';
import { conflict, denied } from './common.ts';
import { ruleNames } from './lists.ts';

export { ruleNames };

const text = (most: number) => z.string().trim().max(most);
const currency = z.string().regex(/^[A-Z]{3}$/);
/** What a client is shown before accepting, in both languages of the product. */
export const rulesShape = z
  .object(
    Object.fromEntries(
      ruleNames.map((name) => [name, z.object({ en: text(1500).min(10), ar: text(1500).min(10) }).strict()]),
    ) as Record<(typeof ruleNames)[number], z.ZodObject<{ en: z.ZodString; ar: z.ZodString }>>,
  )
  .strict();
export type Rules = z.infer<typeof rulesShape>;

export const settingsShape = z
  .object({
    approvalMinutes: z.number().int().min(5).max(1440),
    proposalDays: z.number().int().min(1).max(90),
    tokenMinutes: z.number().int().min(5).max(60),
    trialDays: z.number().int().min(1).max(60),
    creditDaysMax: z.number().int().min(0).max(90),
    marginFloorBps: z.number().int().min(0).max(10_000),
    dailyOperations: z.number().int().min(1).max(1000),
    ceilings: z.record(currency, z.number().int().min(0).max(2_000_000_000)),
    supportHours: text(200),
    supportContact: text(200),
    incidentLead: text(200),
    escalation: text(1000),
  })
  .strict();

export type Settings = z.infer<typeof settingsShape> & {
  writeEnabled: boolean;
  stoppedAt: string | null;
  stopReason: string | null;
  rules: Rules | null;
  rulesVersion: number;
  rulesConfirmedAt: string | null;
  updatedAt: string;
};

export async function readSettings(tx: Transaction): Promise<Settings> {
  const { rows } = await tx.query<Settings & { rules: Rules | Record<string, never> }>(
    `select write_enabled "writeEnabled",stopped_at "stoppedAt",stop_reason "stopReason",approval_minutes "approvalMinutes",
       proposal_days "proposalDays",token_minutes "tokenMinutes",trial_days "trialDays",credit_days_max "creditDaysMax",
       margin_floor_bps "marginFloorBps",daily_operations "dailyOperations",ceilings,rules,rules_version "rulesVersion",
       rules_confirmed_at "rulesConfirmedAt",coalesce(support_hours,'') "supportHours",
       coalesce(support_contact,'') "supportContact",coalesce(incident_lead,'') "incidentLead",
       coalesce(escalation,'') escalation,updated_at "updatedAt" from platform_settings`,
  );
  const found = rows[0];
  return { ...found, rules: found.rulesVersion ? (found.rules as Rules) : null };
}

export async function saveSettings(tx: Transaction, operator: string, next: z.infer<typeof settingsShape>) {
  const before = await readSettings(tx);
  await tx.query(
    `update platform_settings set approval_minutes=$1,proposal_days=$2,token_minutes=$3,trial_days=$4,credit_days_max=$5,
       margin_floor_bps=$6,daily_operations=$7,ceilings=$8::jsonb,support_hours=$9,support_contact=$10,incident_lead=$11,
       escalation=$12,updated_by=$13,updated_at=now()`,
    [
      next.approvalMinutes,
      next.proposalDays,
      next.tokenMinutes,
      next.trialDays,
      next.creditDaysMax,
      next.marginFloorBps,
      next.dailyOperations,
      JSON.stringify(next.ceilings),
      next.supportHours || null,
      next.supportContact || null,
      next.incidentLead || null,
      next.escalation || null,
      operator,
    ],
  );
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'policy.saved',
    outcome: 'succeeded',
    before: Object.fromEntries(Object.keys(next).map((key) => [key, before[key as keyof Settings]])),
    after: next,
  });
}

/** A change of the written rules needs a fresh confirmation, and ends every approval given under the old ones. */
export async function saveRules(tx: Transaction, operator: string, rules: Rules) {
  await tx.query(
    `update platform_settings set rules=$1::jsonb,rules_version=rules_version+1,rules_confirmed_by=null,
       rules_confirmed_at=null,updated_by=$2,updated_at=now()`,
    [JSON.stringify(rules), operator],
  );
  await note(tx, { actor: { id: operator, kind: 'operator' }, action: 'rules.saved', outcome: 'succeeded' });
}

export async function confirmRules(tx: Transaction, operator: string, version: number) {
  const { rows } = await tx.query(
    `update platform_settings set rules_confirmed_by=$1,rules_confirmed_at=now() where rules_version=$2 and rules_version>0
       returning rules_version`,
    [operator, version],
  );
  if (!rows.length) throw conflict('changed');
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'rules.confirmed',
    outcome: 'succeeded',
    version,
  });
}

export async function releaseWrites(tx: Transaction, operator: string, enabled: boolean) {
  await tx.query('update platform_settings set write_enabled=$1,updated_by=$2,updated_at=now()', [
    enabled,
    operator,
  ]);
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: enabled ? 'release.write_on' : 'release.write_off',
    outcome: 'succeeded',
  });
  if (!enabled) await holdOperations(tx, 'writeDisabled');
}

/** Work that has not finished waits for a person. What already happened stays, and so does the log. */
export async function holdOperations(tx: Transaction, reason: string, executor: string | null = null) {
  await tx.query(
    `update platform_operations set status='blocked',reason=$1,updated_at=now()
     where status in ('queued','running','blocked') and ($2::uuid is null or executor_id=$2)`,
    [reason, executor],
  );
}

export async function stopAll(tx: Transaction, operator: string, reason: string) {
  await tx.query('update platform_settings set stopped_at=now(),stopped_by=$1,stop_reason=$2', [
    operator,
    reason,
  ]);
  await holdOperations(tx, 'emergencyStop');
  await note(tx, {
    actor: { id: operator, kind: 'operator' },
    action: 'stop.all',
    outcome: 'succeeded',
    reason,
  });
}

export async function liftStop(tx: Transaction, operator: string) {
  await tx.query('update platform_settings set stopped_at=null,stopped_by=null,stop_reason=null');
  await note(tx, { actor: { id: operator, kind: 'operator' }, action: 'stop.lifted', outcome: 'succeeded' });
}

/** Whether a program may change anything at all just now. */
export async function assertWritable(tx: Transaction) {
  const settings = await readSettings(tx);
  if (settings.stoppedAt) throw denied('stopped');
  if (!settings.writeEnabled) throw denied('writeDisabled');
  return settings;
}
