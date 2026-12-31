import { inScope } from './access.ts';
import type { Transaction } from './db.ts';
import { PermanentFailure } from './jobs.ts';
import { objectStore } from './object-store.ts';
import { pictureKey } from './knowledge.ts';
import type { PlatformLook } from './platform-names.ts';
import { zipWriter } from './zip.ts';

/** Every table of a business is on one of these two lists. A test fails when a new one is on neither. */
export const exported = [
  'workspaces',
  'memberships',
  'teams',
  'team_members',
  'contacts',
  'contact_identities',
  'custom_fields',
  'product_attributes',
  'contact_field_values',
  'labels',
  'contact_labels',
  'subjects',
  'member_subjects',
  'subject_pointers',
  'contact_merges',
  'contact_pairs',
  'conversations',
  'messages',
  'message_mentions',
  'conversation_transfers',
  'reply_policies',
  'attachments',
  'transcripts',
  'conversation_consent_events',
  'sales_stages',
  'opportunities',
  'opportunity_losses',
  'tasks',
  'task_changes',
  'products',
  'product_versions',
  'stock_moves',
  'quotes',
  'quote_lines',
  'orders',
  'refunds',
  'manual_payments',
  'payment_claims',
  'owner_changes',
  'order_sources',
  'conversion_events',
  'merchant_events',
  'customer_accounts',
  'sales_issues',
  'case_categories',
  'customer_cases',
  'case_entries',
  'touches',
  'campaigns',
  'campaign_keys',
  'ad_units',
  'ad_spend',
  'ad_spend_days',
  'fx_rates',
  'sales_targets',
  'commission_rules',
  'commission_closings',
  'commission_lines',
  'saved_replies',
  'saved_views',
  'lesson_progress',
  'lesson_looks',
  'lesson_suggestions',
  'approved_answers',
  'approved_links',
  'media_assets',
  'media_asset_products',
  'message_templates',
  'outreach_workflows',
  'outreach_pauses',
  'broadcasts',
  'reminder_rules',
  'reminder_steps',
  'outreach',
  'survey_answers',
  'message_charges',
  'message_prices',
  'message_allowances',
  'message_spending',
  'message_invoices',
  'message_invoice_lines',
  'shifts',
  'attendance_events',
  'activity_spans',
  'attendance_corrections',
  'report_snapshots',
  'offer_readings',
  'ai_settings',
  'ai_usage',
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
  'ai_drafts',
  'quality_guides',
  'quality_settings',
  'message_checks',
  'reviews',
  'review_decisions',
  'channels',
  'channel_checks',
  'number_moves',
  'comment_posts',
  'comment_threads',
  'comments',
  'comment_topics',
  'comment_actions',
  'calls',
  'workspace_addresses',
  'support_grants',
  'platform_invoices',
  'usage_periods',
  'use_days',
  'subscription_terms',
  'retention_rules',
  'template_offers',
  'tenant_audit',
  'record_views',
] as const;
/** Keys and secrets, queues, and notes this app keeps to run itself. */
export const withheld = [
  'invitations',
  'integration_credentials',
  'integrations',
  'account_requests',
  'ai_services',
  'ai_sign_ins',
  'ai_calibrations',
  'linked_accounts',
  'linked_sign_ins',
  'linked_account_models',
  'linked_usage',
  'api_keys',
  'webhook_endpoints',
  'webhook_deliveries',
  'history_imports',
  'jobs',
  'reminder_jobs',
  'inbox_escalations',
  'notifications',
  'conversation_presence',
  'mail_accounts',
  'mail_threads',
  'mail_seen',
  'call_lines',
  'chatwoot_events',
  'chatwoot_provisioning',
  'channel_access',
  'meta_grants',
  'meta_events',
  'comment_access',
  'conversion_settings',
  'ad_accounts',
  'contact_sources',
  'exports',
  'subscriptions',
  'workspace_billing',
  'workspace_closures',
  'workspace_suspensions',
  'workspace_limits',
  'service_pauses',
  'health_alerts',
  'message_months',
] as const;

const readMe = `This file holds the records of one business.

Each .jsonl file is one kind of record, with one record on each line in JSON. Times are in UTC. Amounts are whole
numbers in the smallest unit of their currency. One message can cost less than that, so message_prices and
message_invoice_lines count in millionths of one whole unit. Records point at each other by "id".

Pictures, sound and documents come in separate files. attachments.jsonl lists them, and each one is stored under
files/<conversation id>/<attachment id>. media_assets.jsonl lists the approved pictures, stored under library/<file id>.
`;
const pageSize = 2000;
const fileLimit = 500_000_000;
const partLimit = 100_000_000;

export async function writeRecords(tx: Transaction, { names, support }: PlatformLook) {
  const zip = zipWriter();
  let rows = 0;
  zip.add(
    'README.txt',
    Buffer.from(`${readMe}\nMade by ${names.en}.${support ? ` Questions: ${support}` : ''}\n`),
  );
  for (const table of exported) {
    // Names come from the list above, never from a request.
    await tx.query(`declare records no scroll cursor for select to_jsonb(r)::text line from ${table} r`);
    const lines: string[] = [];
    for (;;) {
      const page = (await tx.query<{ line: string }>(`fetch ${pageSize} from records`)).rows;
      lines.push(...page.map(({ line }) => line));
      if (page.length < pageSize) break;
    }
    await tx.query('close records');
    if (lines.length) zip.add(`${table}.jsonl`, Buffer.from(lines.join('\n') + '\n'));
    rows += lines.length;
    if (zip.size > fileLimit) throw new PermanentFailure('tooLarge');
  }
  return { bytes: zip.finish(), rows };
}

/** A file of a chat, or a picture of the library when it belongs to none. */
type StoredFile = { id: string; conversation_id: string | null; name: string; byte_count: number };
export const filesAfter = async (tx: Transaction, after: string | null) => {
  const { rows } = await tx.query<StoredFile>(
    `select * from (select a.id,a.conversation_id,a.name,a.byte_count::float8 byte_count from attachments a
         join conversations c on c.id=a.conversation_id where a.ready_at is not null and ${inScope('c')}
       union all select file_id,null,min(caption),min(byte_count)::float8 from media_assets group by file_id) stored
     where $1::uuid is null or id>$1::uuid order by id limit 1001`,
    [after],
  );
  let bytes = 0;
  const taken = rows.slice(0, 1000).filter(({ byte_count }, index) => {
    bytes += byte_count;
    return index === 0 || bytes <= partLimit;
  });
  return { files: taken, more: rows.length > taken.length };
};

/** Read outside a transaction, because storage can be slow and the database should not wait for it. */
export async function writeFiles(workspace: string, files: StoredFile[]) {
  const zip = zipWriter();
  let missing = 0;
  for (const { id, conversation_id, name, byte_count } of files) {
    const plain = name.replace(/[^\p{L}\p{N}._ -]+/gu, '_').slice(-80);
    try {
      zip.add(
        `${conversation_id ? `files/${conversation_id}` : 'library'}/${id}-${plain}`,
        await objectStore().get(
          conversation_id ? `${workspace}/${id}` : pictureKey(workspace, id),
          byte_count,
        ),
        true,
      );
    } catch {
      missing++;
    }
  }
  if (missing === files.length && missing > 0) throw new Error('The file store did not answer');
  if (missing) zip.add('MISSING.txt', Buffer.from(`${missing} files could not be read.\n`));
  return { bytes: zip.finish(), rows: files.length - missing };
}
