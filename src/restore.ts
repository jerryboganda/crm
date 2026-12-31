import { type Moved, part } from './merges.ts';
import type { Transaction } from './migrations.ts';
import { tenantTables } from './postgres.ts';

/** Queues, screens and measurements. Bringing them back would repeat work or show a state that has passed. */
const passing = [
  'jobs',
  'notifications',
  'conversation_presence',
  'health_alerts',
  'exports',
  'ai_sign_ins',
  'webhook_deliveries',
  'account_requests',
  'linked_sign_ins',
  'linked_account_models',
  'inbox_escalations',
  'message_months',
  'meta_events',
];
/** The app deletes these on purpose, so a missing row usually means that someone took it away. */
export const deliberate = [
  'team_members',
  'subjects',
  'member_subjects',
  'subject_pointers',
  'channel_access',
  'comment_access',
  'conversion_settings',
  'workspace_addresses',
  'workspace_closures',
  'service_pauses',
  'outreach_pauses',
  'saved_views',
  'record_views',
  'saved_replies',
  'agent_profiles',
  'agent_test_cases',
  'message_prices',
  'message_allowances',
  'message_invoices',
  'message_invoice_lines',
  'lesson_suggestions',
  // A new reading or file replaces rows, and beside them the old ones would count twice.
  'ad_spend',
  'ad_spend_days',
];
/** Access, consent, money, attendance and the log. What happened after the backup always stands. */
const settled = [
  'memberships',
  'invitations',
  'support_grants',
  'api_keys',
  'webhook_endpoints',
  'integrations',
  'integration_credentials',
  'channels',
  'channel_checks',
  'number_moves',
  'meta_grants',
  'ai_services',
  'linked_accounts',
  'ai_feature_settings',
  'ai_linked_settings',
  'workspace_ai_routing',
  'workspace_ai_feature_routing',
  'conversation_consent_events',
  'contact_merges',
  'conversation_transfers',
  'reply_policies',
  'tenant_audit',
  'subscriptions',
  'platform_invoices',
  'usage_periods',
  'workspace_billing',
  'workspace_suspensions',
  'workspace_limits',
  'subscription_terms',
  'use_days',
  'orders',
  'refunds',
  'merchant_events',
  'manual_payments',
  'payment_claims',
  'owner_changes',
  'order_sources',
  'ad_accounts',
  'conversion_events',
  'sales_targets',
  'commission_rules',
  'commission_closings',
  'commission_lines',
  'message_charges',
  'message_spending',
  'shifts',
  'attendance_events',
  'activity_spans',
  'attendance_corrections',
  'report_snapshots',
  'comment_actions',
  // The mailbox, and what was read from it. Keys and reading marks as they are now are the right ones.
  'mail_accounts',
  'mail_threads',
  'mail_seen',
  // Where this number's calls are delivered now, and what was called since.
  'call_lines',
  'calls',
];

export type RestoreOptions = {
  workspace: string;
  /** Tables whose existing rows go back to what the backup held. */
  replace?: string[];
  /** Tables from `deliberate` whose missing rows come back too. */
  include?: string[];
};
export type RestoreLine = {
  table: string;
  /** In the backup and gone from the live database. */
  missing: number;
  /** In both, with different contents. */
  changed: number;
  /** Written since the backup. These always stay. */
  newer: number;
  /** Could not come back, because a newer record has taken its place. */
  blocked: number;
  action: 'added' | 'replaced' | 'left' | 'skipped';
};
export type Restored = { lines: RestoreLine[]; files: string[]; removedAgain: number };

const keyOf = (table: string) => (table === 'workspaces' ? 'id' : 'workspace_id');
const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
const batch = 500;
/** A backup cannot say whether these went out, so nothing sends them again. A person or the message server settles them. */
const asFound: Record<string, string> = {
  messages: `to_jsonb(r)||case when r.state in ('queued','sending') then '{"state":"unsure"}' else '{}' end::jsonb`,
  broadcasts: `to_jsonb(r)||case when r.approved_at is not null and r.planned_at is null and r.stopped_at is null
    then jsonb_build_object('stopped_at',now()) else '{}' end`,
  comment_actions: `to_jsonb(r)||case when r.state in ('queued','sending') then '{"state":"unsure"}' else '{}' end::jsonb`,
  // Nothing here would remember to forget which browser paid.
  merchant_events: `to_jsonb(r)||jsonb_build_object('payload',r.payload-'browser')`,
  conversion_events: `to_jsonb(r)||case when r.state in ('queued','sending')
    then '{"state":"unsure","reason":"unanswered"}' else '{}' end::jsonb`,
  outreach: `to_jsonb(r)||case when r.state='scheduled'
    then jsonb_build_object('state','stopped','reason','restored','settled_at',now()) else '{}' end`,
  // The profile and the model may be others by now, so every topic has to pass again.
  agent_topics: `to_jsonb(r)||'{"passed_at":null,"passed_run":null,"approved_at":null,"approved_by":null}'`,
  agent_test_runs: `to_jsonb(r)||case when r.finished_at is null
    then jsonb_build_object('finished_at',now(),'failure','restored') else '{}' end`,
  // Nobody knows what was said since, so a person looks before the agent answers there again.
  agent_chats: `to_jsonb(r)||jsonb_build_object('busy_until',null,'stopped_at',coalesce(r.stopped_at,now()),
    'stopped_why',coalesce(r.stopped_why,'restored'))`,
};

async function shape(tx: Transaction, table: string) {
  const { rows } = await tx.query<{ name: string; key: boolean }>(
    `select a.attname::text name,exists(select 1 from pg_index i where i.indrelid=a.attrelid and i.indisprimary
       and a.attnum=any(i.indkey)) key from pg_attribute a
     where a.attrelid=to_regclass('public.'||$1) and a.attnum>0 and not a.attisdropped and a.attgenerated='' order by a.attnum`,
    [table],
  );
  return {
    columns: rows.map(({ name }) => name),
    keys: rows.filter(({ key }) => key).map(({ name }) => name),
  };
}

async function marks(tx: Transaction, table: string, keys: string[], workspace: string) {
  const { rows } = await tx.query<{ key: string; mark: string }>(
    `select json_build_array(${keys.map((key) => `r.${quoted(key)}::text`).join(',')})::text key,md5(to_jsonb(r)::text) mark
     from ${table} r where r.${keyOf(table)}=$1`,
    [workspace],
  );
  return new Map(rows.map(({ key, mark }) => [key, mark]));
}

/** Triggers were off, and with them the checks that records point at something. */
async function verify(tx: Transaction, workspace: string) {
  const { rows } = await tx.query<{ child: string; parent: string; pairs: [string, string][] }>(
    `select c.conrelid::regclass::text child,c.confrelid::regclass::text parent,
       (select json_agg(json_build_array(a.attname,b.attname) order by k.n) from unnest(c.conkey,c.confkey) with ordinality k(x,y,n)
         join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.x join pg_attribute b on b.attrelid=c.confrelid and b.attnum=k.y) pairs
     from pg_constraint c where c.contype='f' and c.conrelid::regclass::text=any($1::text[])`,
    [tenantTables],
  );
  for (const { child, parent, pairs } of rows) {
    const { rows: loose } = await tx.query(
      `select 1 from ${child} c where c.${keyOf(child)}=$1 and ${pairs.map(([own]) => `c.${quoted(own)} is not null`).join(' and ')}
         and not exists (select 1 from ${parent} p where ${pairs.map(([own, other]) => `p.${quoted(other)}=c.${quoted(own)}`).join(' and ')}) limit 1`,
      [workspace],
    );
    if (loose.length) throw new Error(`A record in ${child} points at a missing one in ${parent}`);
  }
}

/** A merge leaves a number or address with the merged profile when the other has it as well. */
const heldOnce = `and not exists (select 1 from contact_identities k
  where (k.workspace_id,k.contact_id,k.kind,k.value)=(x.workspace_id,p.merged_into,x.kind,x.value))`;

type Merge = { id: string; kept: string; merged: string; moved: Moved };
/**
 * Merges that stood when the backup was made and were undone since. Erasing somebody takes their merges away, so for
 * them a missing one says the same.
 */
async function undoneSince(backup: Transaction, live: Transaction, workspace: string, gone: string[]) {
  const { rows } = await backup.query<Merge>(
    `select id,kept_id kept,merged_id merged,moved from contact_merges where workspace_id=$1 and undone_at is null
     order by merged_at desc,id desc`,
    [workspace],
  );
  const { rows: now } = await live.query<{ id: string; undone: boolean }>(
    'select id,undone_at is not null undone from contact_merges where workspace_id=$1',
    [workspace],
  );
  const known = new Map(now.map(({ id, undone }) => [id, undone]));
  return rows.filter(
    ({ id, kept, merged }) => known.get(id) ?? (gone.includes(kept) || gone.includes(merged)),
  );
}

/** Merges stand as the live database knows them. What came back for a merged profile belongs to the one it became. */
async function settleMerges(tx: Transaction, workspace: string) {
  await tx.query(
    `update contacts p set merged_into=null where workspace_id=$1 and merged_into is not null and erased_at is null
       and not exists (select 1 from contact_merges g where (g.workspace_id,g.merged_id)=(p.workspace_id,p.id) and g.undone_at is null)`,
    [workspace],
  );
  const { rows } = await tx.query<{ kept: string; merged: string }>(
    `select kept_id kept,merged_id merged from contact_merges where workspace_id=$1 and undone_at is null order by merged_at,id`,
    [workspace],
  );
  for (const { kept, merged } of rows)
    await tx.query(
      'update contacts set merged_into=$2 where workspace_id=$1 and (id=$3 or merged_into=$3) and merged_into is distinct from $2',
      [workspace, kept, merged],
    );
  for (const table of [
    'conversations',
    'contact_sources',
    'contact_identities',
    'customer_accounts',
    'tasks',
  ])
    await tx.query(
      `update ${table} x set contact_id=p.merged_into from contacts p
       where x.workspace_id=$1 and (p.workspace_id,p.id)=(x.workspace_id,x.contact_id) and p.merged_into is not null
         ${table === 'contact_identities' ? heldOnce : ''}`,
      [workspace],
    );
}

/** An erased refund has another key here than in the backup, and would come back beside itself. */
async function erasedRefunds(backup: Transaction, live: Transaction, workspace: string) {
  const { rows } = await live.query<{ line: string }>(
    `select json_build_object('ref',ref,'amount',amount,'refunded_at',refunded_at::text)::text line from refunds
     where workspace_id=$1 and refund_id like 'manual:[erased]:%'`,
    [workspace],
  );
  const { rows: known } = await backup.query<{ key: string }>(
    `select json_build_array(r.workspace_id::text,r.ref::text,r.refund_id::text)::text key from refunds r
       join jsonb_to_recordset($2::jsonb) e(ref text,amount int,refunded_at timestamptz)
         on (e.ref,e.amount,e.refunded_at)=(r.ref,r.amount,r.refunded_at)
     where r.workspace_id=$1 and r.refund_id like 'manual:%'`,
    [workspace, `[${rows.map(({ line }) => line).join(',')}]`],
  );
  return known.map(({ key }) => key);
}

/**
 * Brings back what one business lost, from a backup opened beside the live database. Rows written since the backup
 * stay. Both handles belong to the database owner, and `live` is one transaction that the caller may roll back.
 */
export async function restoreWorkspace(
  backup: Transaction,
  live: Transaction,
  { workspace, replace = [], include = [] }: RestoreOptions,
): Promise<Restored> {
  for (const table of replace)
    if (
      !tenantTables.includes(table) ||
      [...settled, ...passing, ...deliberate, 'workspaces'].includes(table)
    )
      throw new Error(`${table} cannot be replaced`);
  for (const table of include)
    if (!deliberate.includes(table)) throw new Error(`${table} is not a table that is left out`);
  const versions = await Promise.all(
    [backup, live].map(async (tx) =>
      (await tx.query<{ id: string }>('select id from schema_migrations order by id')).rows
        .map(({ id }) => id)
        .join(),
    ),
  );
  if (versions[0] !== versions[1]) throw new Error('Run the same migrations on the backup first');
  const { rows: erased } = await live.query('select 1 from erased_workspaces where id=$1', [workspace]);
  if (erased.length) throw new Error('This business was erased at its owner’s request');
  const { rows: known } = await backup.query('select 1 from workspaces where id=$1', [workspace]);
  if (!known.length) throw new Error('The backup does not hold this business');

  await live.query("select set_config('crm.workspace',$1,true),set_config('crm.actor','',true)", [workspace]);
  // Rows arrive as they were. Triggers would send updates and announce old changes as new.
  await live.exec('set local session_replication_role=replica');
  const { rows: gone } = await live.query<{ id: string }>(
    'select id from contacts where workspace_id=$1 and erased_at is not null',
    [workspace],
  );
  const { rows: goneComments } = await live.query<{ id: string }>(
    'select id from comments where workspace_id=$1 and gone_at is not null',
    [workspace],
  );

  const undone = await undoneSince(
    backup,
    live,
    workspace,
    gone.map(({ id }) => id),
  );

  const lines: RestoreLine[] = [];
  const files: string[] = [];
  const pictures: string[] = [];
  for (const table of tenantTables) {
    if (passing.includes(table)) continue;
    const { columns, keys } = await shape(live, table);
    const [before, now] = [
      await marks(backup, table, keys, workspace),
      await marks(live, table, keys, workspace),
    ];
    if (table === 'refunds')
      for (const key of await erasedRefunds(backup, live, workspace)) if (!now.has(key)) before.delete(key);
    const missing = [...before.keys()].filter((key) => !now.has(key));
    const changed = [...before]
      .filter(([key, mark]) => now.has(key) && now.get(key) !== mark)
      .map(([key]) => key);
    const line: RestoreLine = {
      table,
      missing: missing.length,
      changed: changed.length,
      newer: [...now.keys()].filter((key) => !before.has(key)).length,
      blocked: 0,
      action: 'left',
    };
    const held = deliberate.includes(table) && !include.includes(table);
    const wanted = [...(held ? [] : missing), ...(replace.includes(table) ? changed : [])];
    if (held && missing.length) line.action = 'skipped';
    else if (replace.includes(table) && changed.length) line.action = 'replaced';
    else if (missing.length) line.action = 'added';
    const list = columns.map(quoted).join(',');
    const target = keys.map(quoted).join(',');
    const rest = columns
      .filter((name) => !keys.includes(name))
      .map((name) => `${quoted(name)}=excluded.${quoted(name)}`);
    const conflict =
      replace.includes(table) && rest.length ? `(${target}) do update set ${rest.join(',')}` : 'do nothing';
    for (let start = 0; start < wanted.length; start += batch) {
      const { rows } = await backup.query<{ line: string }>(
        `select (${asFound[table] ?? 'to_jsonb(r)'})::text line from ${table} r where r.${keyOf(table)}=$1
           and json_build_array(${keys.map((key) => `r.${quoted(key)}::text`).join(',')})::text=any($2::text[])`,
        [workspace, wanted.slice(start, start + batch)],
      );
      const { rows: written } = await live.query(
        `insert into ${table} (${list}) overriding system value
         select ${list} from jsonb_populate_recordset(null::${table},$1::jsonb) on conflict ${conflict} returning 1`,
        [`[${rows.map((row) => row.line).join(',')}]`],
      );
      line.blocked += rows.length - written.length;
      if (table === 'attachments') files.push(...rows.map((row) => JSON.parse(row.line).id as string));
      if (table === 'media_assets')
        pictures.push(...rows.map((row) => `library-${JSON.parse(row.line).file_id}`));
    }
    if (line.missing || line.changed || line.newer) lines.push(line);
  }

  // Messages from after the backup are in neither database, but the message server still has them. It is read again
  // from the moment of the backup on, chat by chat from the start.
  if (lines.some(({ table, missing }) => table === 'messages' && missing)) {
    const { rows } = await backup.query<{ id: string; at: Date }>(
      'select id,coalesce(caught_up_at,created_at) at from integrations where workspace_id=$1',
      [workspace],
    );
    for (const { id, at } of rows)
      await live.query(
        'update integrations set caught_up_at=least(caught_up_at,$3) where workspace_id=$1 and id=$2',
        [workspace, id, at],
      );
    await live.query('update conversations set read_to=null where workspace_id=$1 and read_to is not null', [
      workspace,
    ]);
  }
  // Latest first, as people undo them.
  for (const merge of undone) await part(live, merge, replace.includes('contacts'));
  await live.query(
    'delete from contact_merges where workspace_id=$1 and undone_at is null and id=any($2::uuid[])',
    [workspace, undone.map(({ id }) => id)],
  );
  await settleMerges(live, workspace);
  for (const { id } of gone) await live.query('select forget_customer($1)', [id]);
  await live.query('select forget_comments($1,$2::uuid[])', [workspace, goneComments.map(({ id }) => id)]);
  await live.exec('set local session_replication_role=origin');
  await verify(live, workspace);
  const { rows: kept } = await live.query<{ id: string }>(
    'select id from attachments where workspace_id=$1 and id=any($2::uuid[])',
    [workspace, files],
  );
  return { lines, files: [...kept.map(({ id }) => id), ...new Set(pictures)], removedAgain: gone.length };
}
