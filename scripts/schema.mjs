import { PGlite } from '@electric-sql/pglite';
import { readFileSync, writeFileSync } from 'node:fs';
import { exported, withheld } from '../src/business-file.ts';
import { migrate } from '../src/migrations.ts';
import { tenantTables } from '../src/postgres.ts';

const file = new URL('../docs/SCHEMA.md', import.meta.url);
const areas = {
  'Businesses and people': [
    'workspaces memberships invitations teams team_members workspace_addresses support_grants operators',
    'owner_approvals authenticator_resets password_links workspace_closures workspace_suspensions retention_rules erased_workspaces tenant_audit record_views',
    'push_devices push_choices lesson_progress lesson_looks lesson_suggestions operator_lessons',
  ],
  'Customers and conversations': [
    'contacts contact_identities custom_fields contact_field_values labels contact_labels contact_sources contact_merges contact_pairs conversations messages message_mentions',
    'attachments conversation_consent_events conversation_transfers conversation_presence notifications inbox_escalations reply_policies saved_replies saved_views',
    'subjects member_subjects subject_pointers',
  ],
  'Channels and connections': [
    'integrations integration_credentials channels channel_access channel_checks number_moves meta_grants meta_events chatwoot_events mail_accounts mail_threads mail_seen call_lines calls',
    'chatwoot_provisioning',
    'history_imports customer_accounts account_requests api_keys webhook_endpoints webhook_deliveries',
  ],
  'Comments on posts and adverts': [
    'comment_access comment_posts comment_threads comments comment_topics comment_actions',
  ],
  'Sales and payments': [
    'sales_stages opportunities product_attributes products product_versions quotes quote_lines offer_readings orders refunds merchant_events',
    'manual_payments payment_claims owner_changes sales_issues case_categories customer_cases case_entries stock_moves tasks task_changes reminder_jobs opportunity_losses',
  ],
  'Follow-ups and broadcasts': [
    'outreach_workflows outreach_pauses reminder_rules reminder_steps outreach broadcasts message_templates survey_answers',
  ],
  'Message costs': [
    'message_charges message_prices message_allowances message_spending message_months message_invoices',
    'message_invoice_lines',
  ],
  'AI and reviews': [
    'ai_settings ai_services ai_sign_ins ai_usage agent_profiles agent_topics agent_chats agent_handovers',
    'agent_test_cases agent_test_runs agent_test_results',
    'approved_answers approved_links media_assets media_asset_products ai_drafts transcripts',
    'quality_guides quality_settings message_checks reviews review_decisions ai_calibrations ai_labels',
    'linked_accounts linked_sign_ins linked_account_models linked_usage ai_feature_settings ai_linked_settings',
    'workspace_ai_routing workspace_ai_feature_routing platform_ai_accounts platform_ai_models platform_ai_settings platform_ai_sign_ins',
  ],
  Attendance: ['shifts attendance_events activity_spans attendance_corrections'],
  'Reports and advertising': [
    'report_snapshots touches campaigns campaign_keys ad_accounts ad_units ad_spend ad_spend_days fx_rates exports',
    'conversion_settings conversion_events order_sources sales_targets commission_rules commission_closings commission_lines',
  ],
  'Connected programs and delivery': [
    'platform_settings platform_identities platform_tokens platform_audit platform_alerts',
    'platform_contacts platform_proposals platform_approvals platform_operations platform_operation_steps',
    'platform_orders platform_payments billing_events platform_cost_rates',
    'platform_checks platform_delivery platform_acceptances platform_templates template_offers',
  ],
  'Plans and operation': [
    'workspace_billing platform_plans subscriptions subscription_terms workspace_limits platform_invoices usage_periods use_days platform_costs erased_income',
    'service_pauses health_alerts service_alerts jobs worker_beats request_limits service_pages platform_look meta_requests meta_deliveries schema_migrations',
  ],
};

const db = await PGlite.create();
await db.transaction(migrate);
const read = async (sql) => (await db.query(sql)).rows;
const tables = (
  await read(
    `select relname name from pg_class where relkind='r' and relnamespace='public'::regnamespace order by 1`,
  )
).map(({ name }) => name);
const columns =
  await read(`select c.relname "table",a.attname name,format_type(a.atttypid,a.atttypmod) type,a.attnotnull needed
  from pg_attribute a join pg_class c on c.oid=a.attrelid
  where c.relkind='r' and c.relnamespace='public'::regnamespace and a.attnum>0 and not a.attisdropped order by a.attnum`);
const links = await read(`select distinct c.conrelid::regclass::text child,c.confrelid::regclass::text parent
  from pg_constraint c where c.contype='f' and c.connamespace='public'::regnamespace order by 2,1`);
await db.close();

const identity = new Set(['user', 'account', 'session', 'verification', 'twoFactor', 'rateLimit']);
const placed = Object.values(areas).flatMap((lines) => lines.join(' ').split(' '));
const lost = tables.filter((name) => !placed.includes(name) && !identity.has(name));
const gone = placed.filter((name) => !tables.includes(name));
if (lost.length || gone.length)
  throw new Error(`Place these tables in scripts/schema.mjs: ${lost}. Remove these: ${gone}`);

const kept = (name) =>
  !tenantTables.includes(name)
    ? 'Shared by the service'
    : exported.includes(name)
      ? 'One business. In its copy'
      : withheld.includes(name)
        ? 'One business. Left out of its copy'
        : 'One business';
const text = [
  '# Tables',
  '',
  'Generated from the migrations by `npm run schema`. A test fails when this page is out of date.',
  '',
  'Tables of one business carry `workspace_id`, and PostgreSQL returns their rows only inside that business. Links to',
  '`workspaces` and `memberships` are left out of the drawings, because nearly every table has them. Sign-in tables',
  'belong to Better Auth and are left out as well.',
  '',
];
for (const [area, lines] of Object.entries(areas)) {
  const own = lines.join(' ').split(' ');
  const drawn = links.filter(
    ({ child, parent }) =>
      own.includes(child) &&
      child !== parent &&
      (area === 'Businesses and people' || !['workspaces', 'memberships'].includes(parent)),
  );
  text.push(`## ${area}`, '');
  if (drawn.length)
    text.push(
      '```mermaid',
      'erDiagram',
      ...drawn.map(({ child, parent }) => `  ${parent} ||--o{ ${child} : has`),
      '```',
      '',
    );
  text.push('| Table | Kept for | Columns |', '| --- | --- | --- |');
  for (const name of own) {
    const fields = columns
      .filter(({ table }) => table === name)
      .map(({ name: field, type, needed }) => `\`${field}\` ${type}${needed ? '' : '?'}`);
    text.push(`| \`${name}\` | ${kept(name)} | ${fields.join(', ')} |`);
  }
  text.push('');
}
const contents = text.join('\n').replace(/timestamp with time zone/g, 'timestamptz');
if (process.argv[2] === 'check') {
  if (readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== contents)
    throw new Error('docs/SCHEMA.md is out of date. Run npm run schema');
} else writeFileSync(file, contents);
