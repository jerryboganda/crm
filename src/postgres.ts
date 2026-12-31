import { createHash } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import type { Transaction } from './migrations.ts';

/** Only production may name another host, so a development run cannot reach a real database. */
export function postgresUrl(value: string) {
  const url = new URL(value);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    (url.hostname !== '127.0.0.1' && process.env.NODE_ENV !== 'production') ||
    !url.port ||
    !url.username ||
    !url.password ||
    !/^\/[a-z][a-z0-9_]*$/.test(url.pathname) ||
    !['', '?sslmode=verify-full'].includes(url.search) ||
    url.hash
  ) {
    throw new Error('PostgreSQL requires a complete database URL, on loopback outside production');
  }
  return url;
}

/**
 * The most database connections one process opens. Fifty people whose screens load at the same moment wait for each
 * other when there are too few. All processes together have to stay under the server's own limit.
 */
export function poolSizes(env: Record<string, string | undefined> = process.env) {
  const size = (name: string, usual: number) => {
    const wanted = env[name] ? Number(env[name]) : usual;
    if (!Number.isInteger(wanted) || wanted < 2 || wanted > 500)
      throw new Error(`${name} must be a whole number from 2 to 500`);
    return wanted;
  };
  return { data: size('CRM_DATABASE_POOL', 20), identity: size('CRM_AUTH_DATABASE_POOL', 10) };
}

export function poolFor(connectionString: string, max = 5) {
  const pool = new Pool({
    connectionString,
    max,
    connectionTimeoutMillis: 5000,
    statement_timeout: 12_000,
  });
  pool.on('error', () => console.error('An idle PostgreSQL connection closed unexpectedly'));
  return pool;
}

/** A connection holds the plan of every statement it keeps, so their number has an end. */
const mostKept = 200;
const names = new Map<string, string>();
function nameOf(sql: string) {
  let name = names.get(sql);
  if (!name && names.size < mostKept) {
    name = createHash('sha256').update(sql).digest('base64url');
    names.set(sql, name);
  }
  return name;
}

function handle(client: PoolClient, keep: boolean): Transaction {
  return {
    query: async <T>(sql: string, args?: unknown[]) => {
      const name = keep ? nameOf(sql) : undefined;
      const result = await client.query({ text: sql, values: args, ...(name && { name }) });
      return { rows: result.rows as T[] };
    },
    exec: (sql) => client.query(sql),
  };
}

/**
 * With `keep` the connection remembers how it runs each statement. The planner needs longer for a long statement
 * than running it takes, so this is for what every open screen asks all day. The values must not be in the text.
 */
export async function pgTransaction<T>(pool: Pool, fn: (tx: Transaction) => Promise<T>, keep = false) {
  const client = await pool.connect();
  let destroy = false;
  try {
    await client.query('begin');
    const result = await fn(handle(client, keep));
    await client.query('commit');
    return result;
  } catch (error) {
    // An upgrade changed a table under a kept statement, which fails on this connection from now on.
    destroy = (error as { code?: string }).code === '0A000';
    try {
      await client.query('rollback');
    } catch {
      destroy = true;
    }
    throw error;
  } finally {
    client.release(destroy);
  }
}

/** Runs background work inside one workspace. An empty workspace sees no tenant rows. */
export type Runner = <T>(workspace: string, fn: (tx: Transaction) => Promise<T>) => Promise<T>;

export const poolRunner =
  (pool: Pool): Runner =>
  (workspace, fn) =>
    pgTransaction(pool, async (tx) => {
      await tx.query("select set_config('crm.workspace',$1,true),set_config('crm.actor','',true)", [
        workspace,
      ]);
      return fn(tx);
    });

export const tenantTables = [
  'workspaces',
  'workspace_addresses',
  'memberships',
  'invitations',
  'conversations',
  'messages',
  'conversation_transfers',
  'reply_policies',
  'sales_stages',
  'opportunities',
  'products',
  'quotes',
  'tasks',
  'task_changes',
  'merchant_events',
  'orders',
  'refunds',
  'tenant_audit',
  'reminder_jobs',
  'inbox_escalations',
  'attachments',
  'chatwoot_events',
  'opportunity_losses',
  'workspace_billing',
  'saved_replies',
  'conversation_consent_events',
  'contacts',
  'contact_identities',
  'custom_fields',
  'product_attributes',
  'contact_field_values',
  'labels',
  'contact_labels',
  'teams',
  'team_members',
  'saved_views',
  'lesson_progress',
  'lesson_looks',
  'lesson_suggestions',
  'integrations',
  'integration_credentials',
  'channels',
  'subjects',
  'member_subjects',
  'subject_pointers',
  'jobs',
  'chatwoot_provisioning',
  'support_grants',
  'contact_sources',
  'message_mentions',
  'notifications',
  'conversation_presence',
  'mail_accounts',
  'mail_threads',
  'mail_seen',
  'call_lines',
  'calls',
  'history_imports',
  'channel_access',
  'channel_checks',
  'number_moves',
  'meta_events',
  'meta_grants',
  'comment_access',
  'comment_posts',
  'comment_threads',
  'comments',
  'comment_topics',
  'comment_actions',
  'quote_lines',
  'touches',
  'stock_moves',
  'customer_accounts',
  'contact_merges',
  'contact_pairs',
  'account_requests',
  'manual_payments',
  'payment_claims',
  'sales_issues',
  'case_categories',
  'customer_cases',
  'case_entries',
  'outreach_workflows',
  'outreach_pauses',
  'broadcasts',
  'message_templates',
  'reminder_rules',
  'reminder_steps',
  'outreach',
  'survey_answers',
  'ai_settings',
  'ai_services',
  'ai_sign_ins',
  'ai_usage',
  'linked_accounts',
  'linked_sign_ins',
  'linked_account_models',
  'linked_usage',
  'ai_feature_settings',
  'ai_linked_settings',
  'workspace_ai_routing',
  'workspace_ai_feature_routing',
  'agent_profiles',
  'agent_test_cases',
  'agent_test_runs',
  'agent_test_results',
  'agent_topics',
  'agent_chats',
  'agent_handovers',
  'approved_answers',
  'approved_links',
  'media_assets',
  'media_asset_products',
  'product_versions',
  'offer_readings',
  'ai_drafts',
  'transcripts',
  'quality_guides',
  'quality_settings',
  'message_checks',
  'reviews',
  'review_decisions',
  'ai_calibrations',
  'campaigns',
  'campaign_keys',
  'ad_accounts',
  'ad_units',
  'ad_spend',
  'ad_spend_days',
  'fx_rates',
  'sales_targets',
  'owner_changes',
  'order_sources',
  'conversion_settings',
  'conversion_events',
  'commission_rules',
  'commission_closings',
  'commission_lines',
  'message_charges',
  'message_prices',
  'message_allowances',
  'message_spending',
  'message_months',
  'message_invoices',
  'message_invoice_lines',
  'shifts',
  'attendance_events',
  'activity_spans',
  'attendance_corrections',
  'report_snapshots',
  'exports',
  'subscriptions',
  'platform_invoices',
  'usage_periods',
  'api_keys',
  'webhook_endpoints',
  'webhook_deliveries',
  'service_pauses',
  'health_alerts',
  'workspace_closures',
  'workspace_suspensions',
  'workspace_limits',
  'use_days',
  'subscription_terms',
  'retention_rules',
  'record_views',
  'template_offers',
];

async function verifyLogin(pool: Pool, role: 'crm_runtime' | 'crm_identity') {
  const { rows } = await pool.query<{ valid: boolean }>(
    `select session_user = $1 and current_user = $1
    and not (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication)
    and not exists (select 1 from pg_auth_members where member = r.oid)
    and not has_schema_privilege('public','CREATE')
    and has_table_privilege('public.workspaces', 'SELECT') = ($1 = 'crm_runtime')
    and has_table_privilege('public."user"', 'SELECT') = ($1 = 'crm_identity')
    and has_table_privilege('public."twoFactor"', 'SELECT') = ($1 = 'crm_identity') valid
    from pg_roles r where rolname=session_user`,
    [role],
  );
  if (!rows[0]?.valid) throw new Error(`PostgreSQL requires an independent restricted ${role} login`);
}

export async function openPostgres(dataUrl: string, identityUrl: string) {
  const data = postgresUrl(dataUrl);
  const identity = postgresUrl(identityUrl);
  if (data.host !== identity.host || data.pathname !== identity.pathname) {
    throw new Error('Product and identity pools must use the same PostgreSQL database');
  }
  const sizes = poolSizes();
  const db = await openWorkspacePool(dataUrl, sizes.data);
  const identityDb = poolFor(identityUrl, sizes.identity);
  try {
    await verifyLogin(identityDb, 'crm_identity');
    return { db, identityDb };
  } catch (error) {
    await Promise.all([db.end(), identityDb.end()]);
    throw error;
  }
}

export async function openWorkspacePool(url: string, max = 5) {
  const db = poolFor(postgresUrl(url).href, max);
  try {
    await verifyLogin(db, 'crm_runtime');
    const { rows } = await db.query<{ valid: boolean }>(
      `select count(*) = $2 and bool_and(
      c.relrowsecurity and c.relforcerowsecurity and pg_get_userbyid(c.relowner) <> current_user
    ) valid from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname=any($1::text[])`,
      [tenantTables, tenantTables.length],
    );
    if (!rows[0]?.valid) throw new Error('PostgreSQL tenant table ownership or row security is invalid');
    return db;
  } catch (error) {
    await db.end();
    throw error;
  }
}
