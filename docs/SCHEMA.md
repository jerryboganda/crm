# Tables

Generated from the migrations by `npm run schema`. A test fails when this page is out of date.

Tables of one business carry `workspace_id`, and PostgreSQL returns their rows only inside that business. Links to
`workspaces` and `memberships` are left out of the drawings, because nearly every table has them. Sign-in tables
belong to Better Auth and are left out as well.

## Businesses and people

```mermaid
erDiagram
  "user" ||--o{ authenticator_resets : has
  "user" ||--o{ memberships : has
  "user" ||--o{ operator_lessons : has
  "user" ||--o{ operators : has
  "user" ||--o{ password_links : has
  "user" ||--o{ push_choices : has
  "user" ||--o{ push_devices : has
  memberships ||--o{ invitations : has
  memberships ||--o{ lesson_looks : has
  memberships ||--o{ lesson_progress : has
  memberships ||--o{ lesson_suggestions : has
  memberships ||--o{ team_members : has
  teams ||--o{ team_members : has
  workspaces ||--o{ invitations : has
  workspaces ||--o{ memberships : has
  workspaces ||--o{ push_devices : has
  workspaces ||--o{ record_views : has
  workspaces ||--o{ retention_rules : has
  workspaces ||--o{ support_grants : has
  workspaces ||--o{ teams : has
  workspaces ||--o{ tenant_audit : has
  workspaces ||--o{ workspace_addresses : has
  workspaces ||--o{ workspace_closures : has
  workspaces ||--o{ workspace_suspensions : has
```

| Table | Kept for | Columns |
| --- | --- | --- |
| `workspaces` | One business. In its copy | `id` uuid, `name` text, `locale` text, `currency` character(3), `created_at` timestamptz, `time_zone` text, `escalation_policy` jsonb, `completion_stage` text, `pipeline` text?, `setup_skipped` text[], `setup_finished_at` timestamptz?, `accent` text?, `sender_name` text?, `logo_id` uuid?, `logo_type` text?, `logo_bytes` integer?, `auto_assign` boolean, `away_reply` jsonb?, `fulfil_minutes` integer, `outreach_policy` jsonb, `digested_on` date?, `attendance_policy` jsonb, `names_in_notices` boolean, `share_by` text, `chat_limit` integer, `away_minutes` integer?, `attribution_days` integer, `alert_contact` text?, `late_followups` integer? |
| `memberships` | One business. In its copy | `workspace_id` uuid, `user_id` text, `role` text, `name` text, `revoked_at` timestamptz?, `scope` text, `away_since` timestamptz?, `seen_at` timestamptz?, `languages` text[], `digest` boolean, `permissions` text[], `deputy` boolean, `chat_limit` integer?, `screen_at` timestamptz? |
| `invitations` | One business. Left out of its copy | `workspace_id` uuid, `digest` text, `email` text, `role` text, `issuer` text?, `expires_at` timestamptz, `used_at` timestamptz?, `id` uuid, `revoked_at` timestamptz?, `sent_at` timestamptz?, `operator_id` text? |
| `teams` | One business. In its copy | `workspace_id` uuid, `id` uuid, `name` text, `archived_at` timestamptz?, `chatwoot_id` bigint? |
| `team_members` | One business. In its copy | `workspace_id` uuid, `team_id` uuid, `user_id` text |
| `workspace_addresses` | One business. In its copy | `workspace_id` uuid, `kind` text, `host` text, `token` text, `created_at` timestamptz, `checked_at` timestamptz?, `verified_at` timestamptz?, `missing_since` timestamptz?, `taken` boolean, `seen_at` timestamptz? |
| `support_grants` | One business. In its copy | `workspace_id` uuid, `id` uuid, `operator_id` text, `operator_name` text, `reason` text, `hours` integer, `requested_at` timestamptz, `decided_by` text?, `approved_at` timestamptz?, `declined_at` timestamptz?, `expires_at` timestamptz?, `ended_at` timestamptz? |
| `operators` | Shared by the service | `user_id` text, `added_at` timestamptz, `takes_alerts` boolean |
| `owner_approvals` | Shared by the service | `id` uuid, `email` text, `approved_by` text, `created_at` timestamptz, `used_at` timestamptz?, `revoked_at` timestamptz?, `link_digest` text?, `claimed_by` text? |
| `authenticator_resets` | Shared by the service | `id` uuid, `user_id` text, `requested_by` text, `reason` text, `cancel_digest` text, `created_at` timestamptz, `run_at` timestamptz, `cancelled_at` timestamptz?, `done_at` timestamptz? |
| `password_links` | Shared by the service | `id` uuid, `user_id` text, `made_by` text, `reason` text, `created_at` timestamptz |
| `workspace_closures` | One business. Left out of its copy | `workspace_id` uuid, `requested_by` text, `requested_at` timestamptz, `erase_at` timestamptz |
| `workspace_suspensions` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `reason` text, `suspended_by` text, `suspended_at` timestamptz, `restored_by` text?, `restored_at` timestamptz? |
| `retention_rules` | One business. In its copy | `workspace_id` uuid, `files_months` integer?, `people_months` integer?, `updated_by` text, `updated_at` timestamptz, `views_months` integer |
| `erased_workspaces` | Shared by the service | `id` uuid, `closed_at` timestamptz, `erased_at` timestamptz |
| `tenant_audit` | One business. In its copy | `workspace_id` uuid, `id` uuid, `actor` text, `action` text, `subject` text, `occurred_at` timestamptz, `detail` jsonb? |
| `record_views` | One business. In its copy | `workspace_id` uuid, `id` uuid, `viewer` text, `kind` text, `subject` text, `viewed_at` timestamptz, `quarter` timestamptz |
| `push_devices` | Shared by the service | `id` uuid, `user_id` text, `session_id` text, `endpoint_digest` text, `sealed` text, `label` text, `locale` text, `place` uuid?, `created_at` timestamptz, `seen_at` timestamptz |
| `push_choices` | Shared by the service | `user_id` text, `muted` text[], `quiet_from` text?, `quiet_until` text?, `time_zone` text? |
| `lesson_progress` | One business. In its copy | `workspace_id` uuid, `user_id` text, `lesson` text, `version` smallint, `finished_at` timestamptz, `recalled` smallint |
| `lesson_looks` | One business. In its copy | `workspace_id` uuid, `user_id` text, `lessons` text[] |
| `lesson_suggestions` | One business. In its copy | `workspace_id` uuid, `user_id` text, `lesson` text, `suggested_by` text, `suggested_at` timestamptz |
| `operator_lessons` | Shared by the service | `user_id` text, `lesson` text, `version` smallint, `finished_at` timestamptz, `recalled` smallint |

## Customers and conversations

```mermaid
erDiagram
  channels ||--o{ conversations : has
  channels ||--o{ subject_pointers : has
  contacts ||--o{ contact_field_values : has
  contacts ||--o{ contact_identities : has
  contacts ||--o{ contact_labels : has
  contacts ||--o{ contact_merges : has
  contacts ||--o{ contact_pairs : has
  contacts ||--o{ contact_sources : has
  contacts ||--o{ conversations : has
  conversations ||--o{ attachments : has
  conversations ||--o{ conversation_consent_events : has
  conversations ||--o{ conversation_presence : has
  conversations ||--o{ conversation_transfers : has
  conversations ||--o{ inbox_escalations : has
  conversations ||--o{ messages : has
  conversations ||--o{ notifications : has
  custom_fields ||--o{ contact_field_values : has
  customer_accounts ||--o{ contact_pairs : has
  integrations ||--o{ contact_sources : has
  labels ||--o{ contact_labels : has
  labels ||--o{ subject_pointers : has
  media_assets ||--o{ attachments : has
  messages ||--o{ attachments : has
  messages ||--o{ contact_field_values : has
  messages ||--o{ conversation_consent_events : has
  messages ||--o{ conversation_transfers : has
  messages ||--o{ message_mentions : has
  messages ||--o{ notifications : has
  outreach ||--o{ messages : has
  products ||--o{ subject_pointers : has
  subjects ||--o{ member_subjects : has
  subjects ||--o{ subject_pointers : has
  teams ||--o{ conversation_transfers : has
  teams ||--o{ conversations : has
```

| Table | Kept for | Columns |
| --- | --- | --- |
| `contacts` | One business. In its copy | `workspace_id` uuid, `id` uuid, `name` text, `created_at` timestamptz, `country` text?, `language` text?, `interests` text[], `updated_at` timestamptz, `erased_at` timestamptz?, `time_zone` text?, `merged_into` uuid? |
| `contact_identities` | One business. In its copy | `workspace_id` uuid, `id` uuid, `contact_id` uuid, `kind` text, `value` text, `verified_at` timestamptz?, `created_at` timestamptz, `match` text |
| `custom_fields` | One business. In its copy | `workspace_id` uuid, `id` uuid, `key` text, `label_en` text, `label_ar` text, `type` text, `options` jsonb, `required` boolean, `position` integer, `created_at` timestamptz, `updated_at` timestamptz, `archived_at` timestamptz?, `must_cover` boolean |
| `contact_field_values` | One business. In its copy | `workspace_id` uuid, `contact_id` uuid, `field_id` uuid, `text_value` text?, `number_value` numeric(15,4)?, `date_value` date?, `updated_at` timestamptz, `message_id` uuid? |
| `labels` | One business. In its copy | `workspace_id` uuid, `id` uuid, `name` text, `colour` text, `created_at` timestamptz, `updated_at` timestamptz, `archived_at` timestamptz? |
| `contact_labels` | One business. In its copy | `workspace_id` uuid, `contact_id` uuid, `label_id` uuid, `applied_at` timestamptz, `removed_at` timestamptz? |
| `contact_sources` | One business. Left out of its copy | `workspace_id` uuid, `integration_id` uuid, `external_id` bigint, `contact_id` uuid |
| `contact_merges` | One business. In its copy | `workspace_id` uuid, `id` uuid, `kept_id` uuid, `merged_id` uuid, `reasons` text[], `moved` jsonb, `merged_by` text, `merged_at` timestamptz, `undone_by` text?, `undone_at` timestamptz? |
| `contact_pairs` | One business. In its copy | `workspace_id` uuid, `one_id` uuid, `two_id` uuid, `account_id` uuid?, `claimed_at` timestamptz?, `kept_apart_by` text?, `kept_apart_at` timestamptz? |
| `conversations` | One business. In its copy | `workspace_id` uuid, `id` uuid, `channel` text, `assignee` text?, `created_at` timestamptz, `contact_id` uuid, `team_id` uuid?, `last_message_at` timestamptz?, `first_reply_at` timestamptz?, `waiting_since` timestamptz?, `channel_id` uuid?, `external_id` bigint?, `person_key` text?, `language` text?, `assigned_at` timestamptz?, `away_replied_at` timestamptz?, `imported` boolean, `resolved_at` timestamptz?, `resolved_by` text?, `resolved_arrival` bigint?, `outreach_held_at` timestamptz?, `outreach_held_by` text?, `priority` text?, `priority_reason` text?, `priority_by` text?, `priority_at` timestamptz?, `erased_at` timestamptz?, `customer_typing_until` timestamptz?, `read_to` bigint?, `source_person` bigint?, `surface` text?, `subject` text? |
| `messages` | One business. In its copy | `workspace_id` uuid, `id` uuid, `conversation_id` uuid, `direction` text, `actor` text?, `text` text, `created_at` timestamptz, `request_id` uuid?, `arrival` bigint, `external_id` bigint?, `source_id` text?, `automated` boolean, `imported` boolean, `sent_from` text?, `state` text?, `failure` text?, `attempted_at` timestamptz?, `outreach_id` uuid?, `template` jsonb?, `needs_answer` boolean, `sender_name` text?, `by_ai` boolean, `resent_at` timestamptz?, `context` jsonb?, `email` jsonb?, `introduces` boolean, `charge_category` text?, `answers_id` uuid?, `mail_draft` text? |
| `message_mentions` | One business. In its copy | `workspace_id` uuid, `message_id` uuid, `user_id` text |
| `attachments` | One business. In its copy | `workspace_id` uuid, `id` uuid, `conversation_id` uuid, `uploaded_by` text?, `name` text, `media_type` text?, `byte_count` integer?, `created_at` timestamptz, `ready_at` timestamptz?, `message_id` uuid?, `external_id` bigint?, `voice` boolean, `failure` text?, `variant` text?, `image_id` uuid? |
| `conversation_consent_events` | One business. In its copy | `workspace_id` uuid, `conversation_id` uuid, `id` uuid, `purpose` text, `status` text, `source` text, `verified_at` timestamptz, `recorded_at` timestamptz, `recorded_by` text?, `message_id` uuid?, `by_link` boolean |
| `conversation_transfers` | One business. In its copy | `workspace_id` uuid, `id` uuid, `conversation_id` uuid, `at` timestamptz, `from_user` text?, `to_user` text?, `from_team` uuid?, `to_team` uuid?, `by_user` text?, `cause` text, `note_id` uuid? |
| `conversation_presence` | One business. Left out of its copy | `workspace_id` uuid, `conversation_id` uuid, `user_id` text, `replying_until` timestamptz?, `here_until` timestamptz |
| `notifications` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `user_id` text, `kind` text, `conversation_id` uuid, `message_id` uuid?, `created_at` timestamptz, `read_at` timestamptz? |
| `inbox_escalations` | One business. Left out of its copy | `workspace_id` uuid, `conversation_id` uuid, `waiting_since` timestamptz, `due_at` timestamptz?, `warned_at` timestamptz?, `escalated_at` timestamptz? |
| `reply_policies` | One business. In its copy | `workspace_id` uuid, `id` uuid, `until` timestamptz, `time_zone` text, `policy` jsonb |
| `saved_replies` | One business. In its copy | `workspace_id` uuid, `id` uuid, `title` text, `body` text, `language` text, `archived_at` timestamptz? |
| `saved_views` | One business. In its copy | `workspace_id` uuid, `id` uuid, `owner_id` text, `name` text, `filters` jsonb, `shared` boolean, `created_at` timestamptz |
| `subjects` | One business. In its copy | `workspace_id` uuid, `id` uuid, `name` text, `created_at` timestamptz |
| `member_subjects` | One business. In its copy | `workspace_id` uuid, `user_id` text, `subject_id` uuid |
| `subject_pointers` | One business. In its copy | `workspace_id` uuid, `id` uuid, `subject_id` uuid, `channel_id` uuid?, `label_id` uuid?, `product_id` uuid? |

## Channels and connections

```mermaid
erDiagram
  channels ||--o{ call_lines : has
  channels ||--o{ calls : has
  channels ||--o{ channel_checks : has
  channels ||--o{ history_imports : has
  channels ||--o{ mail_accounts : has
  channels ||--o{ meta_events : has
  channels ||--o{ meta_grants : has
  channels ||--o{ number_moves : has
  contacts ||--o{ account_requests : has
  contacts ||--o{ customer_accounts : has
  conversations ||--o{ calls : has
  integrations ||--o{ account_requests : has
  integrations ||--o{ channels : has
  integrations ||--o{ customer_accounts : has
  integrations ||--o{ integration_credentials : has
  mail_accounts ||--o{ mail_seen : has
  mail_accounts ||--o{ mail_threads : has
  messages ||--o{ channel_checks : has
  meta_requests ||--o{ meta_grants : has
  opportunities ||--o{ account_requests : has
  teams ||--o{ channels : has
  webhook_endpoints ||--o{ webhook_deliveries : has
```

| Table | Kept for | Columns |
| --- | --- | --- |
| `integrations` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `kind` text, `external_id` text?, `status` text, `created_at` timestamptz, `caught_up_at` timestamptz?, `endpoint` text?, `payment_link` text?, `sync_cursor` text?, `synced_at` timestamptz?, `sync_failure` text?, `confirmed_by` text?, `confirmed_at` timestamptz? |
| `integration_credentials` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `integration_id` uuid, `sealed` text, `created_at` timestamptz, `expires_at` timestamptz?, `purpose` text |
| `channels` | One business. In its copy | `workspace_id` uuid, `id` uuid, `integration_id` uuid, `external_id` text, `archived_at` timestamptz?, `created_at` timestamptz, `kind` text, `name` text?, `address` text?, `asset` text?, `team_id` uuid?, `state` text, `connected_at` timestamptz, `snippet` text?, `phone_use` text?, `linked_id` text?, `linked_name` text?, `referrals_at` timestamptz?, `greeting` text?, `checks_from` timestamptz, `linked_checks_from` timestamptz, `phone_off` boolean, `phone_news_at` timestamptz?, `signature` text? |
| `channel_access` | One business. Left out of its copy | `workspace_id` uuid, `kind` text, `owner_id` text?, `approval` text, `test_account` text?, `updated_at` timestamptz, `reason` text?, `checked_on` date? |
| `channel_checks` | One business. In its copy | `workspace_id` uuid, `id` uuid, `channel_id` uuid, `surface` text?, `step` text, `worked` boolean, `message_id` uuid?, `account` text?, `note` text?, `checked_by` text, `checked_at` timestamptz |
| `number_moves` | One business. In its copy | `workspace_id` uuid, `id` uuid, `channel_id` uuid?, `phone` text?, `approver` text, `recorded_by` text, `recorded_at` timestamptz |
| `meta_grants` | One business. Left out of its copy | `workspace_id` uuid, `channel_id` uuid, `account` text, `person` text?, `opened_at` timestamptz, `checked_at` timestamptz?, `ended_at` timestamptz?, `ended_how` text?, `request` text?, `cleared_at` timestamptz? |
| `meta_events` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `channel_id` uuid, `digest` text, `person` text?, `message_ref` text?, `details` jsonb?, `happened_at` timestamptz, `received_at` timestamptz, `used_at` timestamptz? |
| `chatwoot_events` | One business. Left out of its copy | `workspace_id` uuid, `body_sha256` character(64), `delivery_id` uuid?, `account_id` bigint, `inbox_id` bigint, `conversation_id` bigint, `message_id` bigint, `event_name` text, `message_type` text, `private_note` boolean, `status` text?, `source_created_at` timestamptz, `received_at` timestamptz, `seen_at` timestamptz? |
| `mail_accounts` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `channel_id` uuid?, `name` text, `mailbox` text, `tenant` text, `client_id` uuid, `client_secret` text, `refresh_token` text?, `verifier` text?, `delta` text?, `since` timestamptz, `problem` text?, `state_digest` text?, `state_until` timestamptz?, `asked_by` text?, `asked_from` text? |
| `mail_threads` | One business. Left out of its copy | `workspace_id` uuid, `account_id` uuid, `thread` text, `chat` bigint, `latest` text? |
| `mail_seen` | One business. Left out of its copy | `workspace_id` uuid, `account_id` uuid, `letter` text |
| `call_lines` | One business. Left out of its copy | `workspace_id` uuid, `channel_id` uuid, `sealed` text, `state` text, `turned_on_by` text |
| `calls` | One business. In its copy | `workspace_id` uuid, `id` uuid, `channel_id` uuid, `conversation_id` uuid, `provider_id` text, `direction` text, `state` text, `ring_first` text?, `ring_all_at` timestamptz, `person` text?, `offer` text?, `answer` text?, `created_at` timestamptz, `answered_at` timestamptz?, `ended_at` timestamptz?, `message_id` uuid? |
| `chatwoot_provisioning` | One business. Left out of its copy | `workspace_id` uuid, `account_id` bigint?, `created_at` timestamptz |
| `history_imports` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `channel_id` uuid, `requested_by` text, `consented_at` timestamptz, `state` text, `progress` integer, `messages` integer, `failure` text?, `sealed` text?, `finished_at` timestamptz? |
| `customer_accounts` | One business. In its copy | `workspace_id` uuid, `id` uuid, `integration_id` uuid, `contact_id` uuid, `external_id` text, `hint` text?, `method` text, `linked_by` text?, `linked_at` timestamptz, `unlinked_at` timestamptz? |
| `account_requests` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `integration_id` uuid, `contact_id` uuid, `digest` text, `expected_id` text?, `requested_by` text, `created_at` timestamptz, `expires_at` timestamptz, `used_at` timestamptz?, `opportunity_id` uuid? |
| `api_keys` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `name` text, `digest` text, `hint` text, `scopes` text[], `created_by` text, `created_at` timestamptz, `expires_at` timestamptz?, `used_at` timestamptz?, `revoked_at` timestamptz? |
| `webhook_endpoints` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `url` text, `events` text[], `sealed` text, `old_sealed` text?, `old_until` timestamptz?, `created_by` text, `created_at` timestamptz, `failures` integer, `stopped_at` timestamptz?, `removed_at` timestamptz? |
| `webhook_deliveries` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `endpoint_id` uuid, `event` text, `subject` uuid?, `ref` text?, `state` text, `attempts` integer, `status` integer?, `failure` text?, `created_at` timestamptz, `tried_at` timestamptz? |

## Comments on posts and adverts

```mermaid
erDiagram
  channels ||--o{ comment_access : has
  channels ||--o{ comment_posts : has
  channels ||--o{ comments : has
  comment_posts ||--o{ comment_threads : has
  comment_threads ||--o{ comments : has
  comment_topics ||--o{ comment_actions : has
  comments ||--o{ comment_actions : has
  products ||--o{ comment_topics : has
  teams ||--o{ comment_threads : has
```

| Table | Kept for | Columns |
| --- | --- | --- |
| `comment_access` | One business. Left out of its copy | `workspace_id` uuid, `channel_id` uuid, `secret` text, `granted` text[]?, `followed` boolean, `failure` text?, `opened_at` timestamptz |
| `comment_posts` | One business. In its copy | `workspace_id` uuid, `id` uuid, `channel_id` uuid, `platform` text, `external_id` text, `placement` text, `ad_id` text?, `excerpt` text?, `url` text?, `looked_at` timestamptz?, `created_at` timestamptz |
| `comment_threads` | One business. In its copy | `workspace_id` uuid, `id` uuid, `post_id` uuid, `root` text, `assignee` text?, `team_id` uuid?, `by_hand_at` timestamptz?, `done_at` timestamptz?, `waiting_since` timestamptz?, `last_at` timestamptz, `created_at` timestamptz |
| `comments` | One business. In its copy | `workspace_id` uuid, `id` uuid, `thread_id` uuid, `channel_id` uuid, `external_id` text, `author_ref` text?, `author_name` text?, `text` text, `own` boolean, `hidden` boolean, `gone_at` timestamptz?, `written_at` timestamptz, `changed_at` timestamptz, `received_at` timestamptz |
| `comment_topics` | One business. In its copy | `workspace_id` uuid, `id` uuid, `name` text, `words` text[], `platform` text?, `placement` text?, `text_en` text?, `text_ar` text?, `product_id` uuid?, `created_by` text, `approved_by` text?, `approved_at` timestamptz?, `archived_at` timestamptz?, `changed_at` timestamptz |
| `comment_actions` | One business. In its copy | `workspace_id` uuid, `id` uuid, `comment_id` uuid, `kind` text, `text` text, `actor` text?, `topic_id` uuid?, `state` text, `failure` text?, `external_id` text?, `attempted_at` timestamptz?, `created_at` timestamptz, `settled_at` timestamptz? |

## Sales and payments

```mermaid
erDiagram
  attachments ||--o{ payment_claims : has
  case_categories ||--o{ customer_cases : has
  contacts ||--o{ tasks : has
  conversations ||--o{ customer_cases : has
  conversations ||--o{ offer_readings : has
  conversations ||--o{ opportunities : has
  conversations ||--o{ tasks : has
  custom_fields ||--o{ product_attributes : has
  customer_cases ||--o{ case_entries : has
  integrations ||--o{ products : has
  integrations ||--o{ quotes : has
  merchant_events ||--o{ sales_issues : has
  messages ||--o{ payment_claims : has
  opportunities ||--o{ opportunity_losses : has
  opportunities ||--o{ quotes : has
  opportunities ||--o{ tasks : has
  orders ||--o{ customer_cases : has
  orders ||--o{ manual_payments : has
  orders ||--o{ opportunity_losses : has
  orders ||--o{ owner_changes : has
  orders ||--o{ payment_claims : has
  orders ||--o{ refunds : has
  orders ||--o{ sales_issues : has
  orders ||--o{ stock_moves : has
  products ||--o{ opportunity_losses : has
  products ||--o{ product_versions : has
  products ||--o{ quote_lines : has
  products ||--o{ stock_moves : has
  quotes ||--o{ orders : has
  quotes ||--o{ quote_lines : has
  sales_stages ||--o{ opportunities : has
  sales_stages ||--o{ opportunity_losses : has
  tasks ||--o{ reminder_jobs : has
  tasks ||--o{ task_changes : has
  touches ||--o{ opportunities : has
  touches ||--o{ orders : has
```

| Table | Kept for | Columns |
| --- | --- | --- |
| `sales_stages` | One business. In its copy | `workspace_id` uuid, `id` uuid, `kind` text, `name_en` text, `name_ar` text, `position` integer, `next_action_en` text?, `next_action_ar` text?, `hidden_at` timestamptz? |
| `opportunities` | One business. In its copy | `workspace_id` uuid, `id` uuid, `conversation_id` uuid, `name` text, `stage` text, `lost_reason` text?, `sales_owner` text?, `created_at` timestamptz, `stage_id` uuid, `qualified_at` timestamptz?, `intent` text?, `excluded_as` text?, `excluded_reason` text?, `excluded_by` text?, `excluded_at` timestamptz?, `source_touch_id` uuid?, `stage_changed_at` timestamptz |
| `product_attributes` | One business. In its copy | `workspace_id` uuid, `id` uuid, `key` text, `label_en` text, `label_ar` text, `type` text, `options` jsonb, `matters` boolean, `field_id` uuid?, `rule` text, `position` integer, `created_at` timestamptz, `updated_at` timestamptz, `archived_at` timestamptz? |
| `products` | One business. In its copy | `workspace_id` uuid, `id` uuid, `sku` text, `name` text, `amount` integer, `currency` character(3), `active` boolean, `updated_at` timestamptz, `stock` integer?, `needs_dispatch` boolean, `price_until` timestamptz?, `inclusions` text[], `source_id` uuid?, `attributes` jsonb, `valid_for` text?, `link_en` text?, `link_ar` text?, `site_sets` text[] |
| `product_versions` | One business. In its copy | `workspace_id` uuid, `product_id` uuid, `seen_at` timestamptz, `name` text, `amount` integer, `currency` character(3), `active` boolean, `price_until` timestamptz?, `inclusions` text[], `attributes` jsonb, `valid_for` text?, `link_en` text?, `link_ar` text?, `version` integer, `source` text, `language` text, `approved_by` text? |
| `quotes` | One business. In its copy | `workspace_id` uuid, `id` uuid, `opportunity_id` uuid, `name` text, `amount` integer, `currency` character(3), `created_at` timestamptz, `expires_at` timestamptz, `kind` text, `delivery_amount` integer, `deliver_to` text?, `regular_amount` integer?, `region` text?, `inclusions` text[], `checked_at` timestamptz, `source_id` uuid?, `checkout_url` text?, `account_id` uuid? |
| `quote_lines` | One business. In its copy | `workspace_id` uuid, `quote_id` uuid, `position` smallint, `product_id` uuid?, `sku` text?, `name` text, `unit_amount` integer?, `quantity` integer, `needs_dispatch` boolean |
| `offer_readings` | One business. In its copy | `workspace_id` uuid, `id` uuid, `conversation_id` uuid, `account_id` uuid?, `offers` jsonb, `read_at` timestamptz, `same_until` timestamptz |
| `orders` | One business. In its copy | `workspace_id` uuid, `ref` text, `quote_id` uuid, `status` text, `provider_ref` text?, `sent_at` timestamptz?, `settled_at` timestamptz?, `fulfilled_at` timestamptz?, `refunded` integer, `origin` text, `parent_ref` text?, `touch_id` uuid?, `opened_at` timestamptz?, `access_due_at` timestamptz?, `access_until` timestamptz?, `access_ended_at` timestamptz?, `dispatched_at` timestamptz?, `carrier` text?, `tracking` text?, `owner_id` text? |
| `refunds` | One business. In its copy | `workspace_id` uuid, `ref` text, `refund_id` text, `amount` integer, `refunded_at` timestamptz, `reference_key` text? |
| `merchant_events` | One business. In its copy | `workspace_id` uuid, `event_id` text, `payload` jsonb, `received_at` timestamptz, `disposition` text |
| `manual_payments` | One business. In its copy | `workspace_id` uuid, `id` uuid, `ref` text, `method` text, `reference` text, `paid_at` timestamptz, `note` text?, `recorded_by` text, `recorded_at` timestamptz, `state` text, `reviewed_by` text?, `reviewed_at` timestamptz?, `reason` text? |
| `payment_claims` | One business. In its copy | `workspace_id` uuid, `id` uuid, `ref` text, `claimed_by` text?, `claimed_at` timestamptz, `attachment_id` uuid?, `state` text, `reference` text?, `reason` text?, `closed_by` text?, `closed_at` timestamptz?, `message_id` uuid? |
| `owner_changes` | One business. In its copy | `workspace_id` uuid, `id` uuid, `ref` text, `from_user` text?, `to_user` text, `reason` text, `requested_by` text, `requested_at` timestamptz, `state` text, `decided_by` text?, `decided_at` timestamptz?, `decision_reason` text? |
| `sales_issues` | One business. In its copy | `workspace_id` uuid, `id` uuid, `kind` text, `subject` text, `code` text, `ref` text?, `event_id` text?, `owner_id` text?, `opened_at` timestamptz, `resolved_at` timestamptz?, `resolved_by` text?, `resolution` text? |
| `case_categories` | One business. In its copy | `workspace_id` uuid, `id` uuid, `kind` text?, `name_en` text, `name_ar` text, `position` integer, `hidden_at` timestamptz? |
| `customer_cases` | One business. In its copy | `workspace_id` uuid, `id` uuid, `category_id` uuid, `conversation_id` uuid, `ref` text?, `status` text, `owner_id` text?, `due_at` timestamptz, `cause` text?, `opened_by` text?, `opened_at` timestamptz, `updated_at` timestamptz, `closed_at` timestamptz? |
| `case_entries` | One business. In its copy | `workspace_id` uuid, `id` uuid, `case_id` uuid, `actor` text?, `at` timestamptz, `note` text?, `changes` jsonb |
| `stock_moves` | One business. In its copy | `workspace_id` uuid, `id` uuid, `product_id` uuid, `change` integer, `reason` text, `ref` text?, `actor` text?, `moved_at` timestamptz |
| `tasks` | One business. In its copy | `workspace_id` uuid, `id` uuid, `opportunity_id` uuid?, `owner_id` text?, `due_at` timestamptz, `note` text, `status` text, `reason` text?, `notified_at` timestamptz?, `conversation_id` uuid?, `contact_id` uuid?, `outcome` text?, `outcome_note` text?, `closed_at` timestamptz?, `closed_by` text? |
| `task_changes` | One business. In its copy | `workspace_id` uuid, `id` uuid, `task_id` uuid, `actor` text?, `changed_at` timestamptz, `old_due_at` timestamptz, `new_due_at` timestamptz, `old_owner` text?, `new_owner` text?, `reason` text? |
| `reminder_jobs` | One business. Left out of its copy | `workspace_id` uuid, `task_id` uuid, `due_at` timestamptz |
| `opportunity_losses` | One business. In its copy | `workspace_id` uuid, `id` uuid, `opportunity_id` uuid, `actor_id` text, `reason` text, `lost_at` timestamptz, `reopened_at` timestamptz?, `recovered_order_ref` text?, `stage_id` uuid?, `product_id` uuid?, `owner_id` text? |

## Follow-ups and broadcasts

```mermaid
erDiagram
  broadcasts ||--o{ outreach : has
  channels ||--o{ broadcasts : has
  channels ||--o{ message_templates : has
  conversations ||--o{ outreach : has
  conversations ||--o{ survey_answers : has
  custom_fields ||--o{ reminder_rules : has
  messages ||--o{ outreach : has
  messages ||--o{ survey_answers : has
  opportunities ||--o{ outreach : has
  orders ||--o{ outreach : has
  outreach ||--o{ survey_answers : has
  reminder_rules ||--o{ reminder_steps : has
  reminder_steps ||--o{ outreach : has
  tasks ||--o{ outreach : has
```

| Table | Kept for | Columns |
| --- | --- | --- |
| `outreach_workflows` | One business. In its copy | `workspace_id` uuid, `kind` text, `enabled_at` timestamptz?, `delay_minutes` integer, `acts` text, `channels` uuid[], `text_en` text, `text_ar` text, `templates` jsonb, `updated_by` text, `updated_at` timestamptz |
| `outreach_pauses` | One business. In its copy | `workspace_id` uuid, `target` text, `paused_by` text, `paused_at` timestamptz |
| `reminder_rules` | One business. In its copy | `workspace_id` uuid, `id` uuid, `name` text, `trigger` text, `field_id` uuid?, `until_paid` boolean, `channels` uuid[], `enabled_at` timestamptz?, `updated_by` text, `created_at` timestamptz, `updated_at` timestamptz, `removed_at` timestamptz? |
| `reminder_steps` | One business. In its copy | `workspace_id` uuid, `id` uuid, `rule_id` uuid, `days` integer, `at` time without time zone, `acts` text, `text_en` text, `text_ar` text, `templates` jsonb, `removed_at` timestamptz? |
| `outreach` | One business. In its copy | `workspace_id` uuid, `id` uuid, `workflow` text, `conversation_id` uuid, `opportunity_id` uuid?, `ref` text?, `send_key` text, `anchor` bigint, `text` text?, `template` jsonb?, `due_at` timestamptz, `first_due_at` timestamptz, `state` text, `reason` text?, `message_id` uuid?, `task_id` uuid?, `created_by` text?, `created_at` timestamptz, `settled_at` timestamptz?, `settled_by` text?, `broadcast_id` uuid?, `test` boolean, `step_id` uuid?, `purpose` text?, `agreed_message_id` uuid?, `time_zone` text? |
| `broadcasts` | One business. In its copy | `workspace_id` uuid, `id` uuid, `name` text, `channel_id` uuid?, `audience` jsonb, `text_en` text?, `text_ar` text?, `templates` jsonb, `due_at` timestamptz?, `per_minute` integer, `created_by` text, `created_at` timestamptz, `updated_at` timestamptz, `asked_by` text?, `approved_by` text?, `approved_at` timestamptz?, `started_at` timestamptz?, `planned_at` timestamptz?, `stopped_by` text?, `stopped_at` timestamptz? |
| `message_templates` | One business. In its copy | `workspace_id` uuid, `id` uuid, `channel_id` uuid, `name` text, `language` text, `category` text, `status` text, `body` text, `fields` text[], `usable` boolean, `gone_at` timestamptz? |
| `survey_answers` | One business. In its copy | `workspace_id` uuid, `outreach_id` uuid, `conversation_id` uuid, `message_id` uuid, `staff_id` text?, `score` smallint, `answered_at` timestamptz |

## Message costs

```mermaid
erDiagram
  channels ||--o{ message_charges : has
  channels ||--o{ message_invoices : has
  message_invoices ||--o{ message_invoice_lines : has
  messages ||--o{ message_charges : has
```

| Table | Kept for | Columns |
| --- | --- | --- |
| `message_charges` | One business. In its copy | `workspace_id` uuid, `message_id` uuid, `channel_id` uuid, `delivered_at` timestamptz, `country` character(2)?, `category` text, `exempt` text?, `followup` boolean |
| `message_prices` | One business. In its copy | `workspace_id` uuid, `id` uuid, `market` text, `category` text, `starts_on` date, `currency` character(3), `price` bigint, `set_by` text, `set_at` timestamptz |
| `message_allowances` | One business. In its copy | `workspace_id` uuid, `starts_on` date, `free_replies` integer, `set_by` text, `set_at` timestamptz |
| `message_spending` | One business. In its copy | `workspace_id` uuid, `paid_followups` boolean, `cap` bigint?, `currency` character(3)?, `warn_share` smallint, `updated_by` text, `updated_at` timestamptz |
| `message_months` | One business. Left out of its copy | `workspace_id` uuid, `month` date, `told` smallint, `invoice_asked_at` timestamptz? |
| `message_invoices` | One business. In its copy | `workspace_id` uuid, `id` uuid, `month` date, `channel_id` uuid?, `currency` character(3), `reference` text?, `added_by` text, `added_at` timestamptz, `closed_by` text?, `closed_at` timestamptz? |
| `message_invoice_lines` | One business. In its copy | `workspace_id` uuid, `id` uuid, `invoice_id` uuid, `market` text, `category` text, `quantity` integer, `amount` bigint, `note` text?, `noted_by` text?, `noted_at` timestamptz?, `counted` integer?, `expected` bigint? |

## AI and reviews

```mermaid
erDiagram
  agent_test_runs ||--o{ agent_test_results : has
  agent_test_runs ||--o{ agent_topics : has
  agent_topics ||--o{ ai_drafts : has
  ai_services ||--o{ ai_calibrations : has
  ai_services ||--o{ ai_drafts : has
  ai_services ||--o{ ai_usage : has
  ai_services ||--o{ message_checks : has
  ai_services ||--o{ reviews : has
  ai_services ||--o{ transcripts : has
  attachments ||--o{ transcripts : has
  channels ||--o{ agent_profiles : has
  comment_actions ||--o{ ai_drafts : has
  comments ||--o{ ai_drafts : has
  conversations ||--o{ agent_chats : has
  conversations ||--o{ agent_handovers : has
  conversations ||--o{ ai_drafts : has
  conversations ||--o{ message_checks : has
  conversations ||--o{ reviews : has
  conversations ||--o{ transcripts : has
  linked_accounts ||--o{ ai_calibrations : has
  linked_accounts ||--o{ linked_account_models : has
  linked_accounts ||--o{ linked_usage : has
  media_assets ||--o{ agent_chats : has
  media_assets ||--o{ media_asset_products : has
  messages ||--o{ ai_drafts : has
  messages ||--o{ message_checks : has
  messages ||--o{ reviews : has
  platform_ai_accounts ||--o{ ai_calibrations : has
  platform_ai_accounts ||--o{ ai_usage : has
  platform_ai_accounts ||--o{ platform_ai_models : has
  products ||--o{ approved_answers : has
  products ||--o{ approved_links : has
  products ||--o{ media_asset_products : has
  quality_guides ||--o{ review_decisions : has
  reviews ||--o{ review_decisions : has
  teams ||--o{ agent_topics : has
```

| Table | Kept for | Columns |
| --- | --- | --- |
| `ai_settings` | One business. In its copy | `workspace_id` uuid, `drafts` boolean, `voice` boolean, `checks` text, `arabic` text, `text_cap` integer, `speech_cap` integer, `paused_at` timestamptz?, `paused_by` text?, `agreed_at` timestamptz?, `agreed_by` text?, `updated_at` timestamptz, `automatic` boolean |
| `ai_services` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `purpose` text, `provider` text, `endpoint` text?, `model` text, `secret` text?, `key_hint` text, `enforces_schema` boolean, `input_price` numeric(12,4)?, `output_price` numeric(12,4)?, `minute_price` numeric(12,4)?, `connected_by` text, `connected_at` timestamptz, `removed_at` timestamptz? |
| `ai_sign_ins` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `user_id` text, `secret` text, `expires_at` timestamptz |
| `ai_usage` | One business. In its copy | `workspace_id` uuid, `id` uuid, `service_id` uuid?, `operation` text, `subject` uuid?, `state` text, `failure` text?, `input_tokens` integer, `output_tokens` integer, `audio_seconds` integer, `started_at` timestamptz, `finished_at` timestamptz?, `platform_account_id` uuid?, `provider` text? |
| `agent_profiles` | One business. In its copy | `workspace_id` uuid, `id` uuid, `channel_id` uuid?, `version` integer?, `name_en` text, `name_ar` text, `role_en` text, `role_ar` text, `brand_en` text, `brand_ar` text, `greeting_en` text, `greeting_ar` text, `identity_en` text, `identity_ar` text, `language` text?, `dialect` text, `tone` text, `saved_by` text, `saved_at` timestamptz, `published_by` text?, `published_at` timestamptz?, `restored_from` integer?, `retired_at` timestamptz? |
| `agent_topics` | One business. In its copy | `workspace_id` uuid, `id` uuid, `name_en` text, `name_ar` text, `about` text, `route` text, `team_id` uuid?, `link` text?, `helper_en` text?, `helper_ar` text?, `passed_at` timestamptz?, `approved_by` text?, `approved_at` timestamptz?, `created_at` timestamptz, `changed_at` timestamptz, `archived_at` timestamptz?, `sells` boolean, `passed_run` uuid? |
| `agent_chats` | One business. In its copy | `workspace_id` uuid, `conversation_id` uuid, `busy_until` timestamptz?, `stopped_at` timestamptz?, `stopped_why` text?, `restarted_at` timestamptz?, `unclear` integer, `offered_image` uuid?, `notes` jsonb, `language` text?, `notes_version` integer, `notes_by` text?, `notes_at` timestamptz? |
| `agent_handovers` | One business. In its copy | `workspace_id` uuid, `id` uuid, `conversation_id` uuid, `reason` text, `summary` jsonb, `at` timestamptz |
| `agent_test_cases` | One business. In its copy | `workspace_id` uuid, `slot` smallint, `content` jsonb, `updated_by` text, `updated_at` timestamptz |
| `agent_test_runs` | One business. In its copy | `workspace_id` uuid, `id` uuid, `asked_by` text, `versions` jsonb, `cases` jsonb, `started_at` timestamptz, `finished_at` timestamptz?, `failure` text?, `passed` boolean?, `settled_at` timestamptz? |
| `agent_test_results` | One business. In its copy | `workspace_id` uuid, `run_id` uuid, `slot` smallint, `play` jsonb, `faults` text[], `topics` uuid[], `verdict` text?, `critical` boolean, `note` text?, `judged_by` text?, `judged_at` timestamptz? |
| `approved_answers` | One business. In its copy | `workspace_id` uuid, `id` uuid, `answer_id` uuid, `version` integer, `kind` text, `title` text, `body` text, `valid_until` timestamptz?, `approved_by` text, `approved_at` timestamptz, `retired_at` timestamptz?, `source` text?, `language` text, `valid_from` timestamptz, `keywords` text[], `product_id` uuid? |
| `approved_links` | One business. In its copy | `workspace_id` uuid, `id` uuid, `link_id` uuid, `version` integer, `purpose` text, `title` text, `url` text, `language` text, `needs` text?, `product_id` uuid?, `source` text?, `valid_from` timestamptz, `valid_until` timestamptz?, `approved_by` text, `approved_at` timestamptz, `retired_at` timestamptz? |
| `media_assets` | One business. In its copy | `workspace_id` uuid, `id` uuid, `asset_id` uuid, `version` integer, `file_id` uuid, `media_type` text, `byte_count` integer, `caption` text, `language` text, `source` text?, `valid_from` timestamptz, `valid_until` timestamptz?, `approved_by` text, `approved_at` timestamptz, `retired_at` timestamptz? |
| `media_asset_products` | One business. In its copy | `workspace_id` uuid, `image_id` uuid, `product_id` uuid |
| `ai_drafts` | One business. In its copy | `workspace_id` uuid, `id` uuid, `conversation_id` uuid?, `asked_by` text?, `service_id` uuid?, `language` text, `text` text, `sources` jsonb, `help` text?, `question` text?, `state` text, `edited` boolean?, `message_id` uuid?, `created_at` timestamptz, `settled_at` timestamptz?, `comment_id` uuid?, `comment_action_id` uuid?, `topic_id` uuid?, `introduces_as` text?, `judged` text?, `judged_note` text?, `judged_by` text?, `judged_at` timestamptz?, `lookup_ms` integer?, `total_ms` integer?, `answers_id` uuid?, `made_with` text? |
| `transcripts` | One business. In its copy | `workspace_id` uuid, `attachment_id` uuid, `conversation_id` uuid, `service_id` uuid?, `machine_text` text?, `text` text?, `language` text?, `seconds` integer?, `unclear` jsonb, `failure` text?, `confirmed_by` text?, `confirmed_at` timestamptz?, `created_at` timestamptz, `updated_at` timestamptz |
| `quality_guides` | One business. In its copy | `workspace_id` uuid, `id` uuid, `version` integer, `rules` jsonb, `published_by` text, `published_at` timestamptz |
| `quality_settings` | One business. In its copy | `workspace_id` uuid, `staff_share` integer, `agent_share` integer, `check_share` integer, `updated_by` text, `updated_at` timestamptz |
| `message_checks` | One business. In its copy | `workspace_id` uuid, `message_id` uuid, `conversation_id` uuid, `staff_id` text?, `medium` text, `language` text?, `sent_at` timestamptz, `state` text, `reason` text?, `silent` boolean, `service_id` uuid?, `checked_at` timestamptz, `cleared_by` text?, `cleared_at` timestamptz?, `compared` jsonb, `drawn_at` timestamptz?, `cleared_reason` text? |
| `reviews` | One business. In its copy | `workspace_id` uuid, `id` uuid, `message_id` uuid, `conversation_id` uuid, `category` text, `excerpt` text, `evidence` jsonb, `problem` text?, `correction` text?, `confidence` text, `needs_listening` boolean, `silent` boolean, `found_by` text, `service_id` uuid?, `state` text, `decided_by` text?, `decided_at` timestamptz?, `created_at` timestamptz |
| `review_decisions` | One business. In its copy | `workspace_id` uuid, `id` uuid, `review_id` uuid, `decision` text, `reason` text, `correction` text?, `actor_id` text, `decided_at` timestamptz, `guide_id` uuid?, `rule_id` uuid? |
| `ai_calibrations` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `service_id` uuid?, `examples` text, `asked_by` text, `results` jsonb, `total` integer, `started_at` timestamptz, `finished_at` timestamptz?, `failure` text?, `account_id` uuid?, `model_id` text?, `platform_account_id` uuid?, `effort` text? |
| `ai_labels` | Shared by the service | `examples` text, `example` text, `errors` text[], `labelled_by` text, `labelled_at` timestamptz |
| `linked_accounts` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `provider` text, `credential_kind` text, `external_id` text?, `label` text, `status` text, `secret` text?, `key_hint` text, `expires_at` timestamptz?, `paused_at` timestamptz?, `paused_by` text?, `failure` text?, `failed_at` timestamptz?, `connected_by` text, `connected_at` timestamptz, `updated_at` timestamptz, `priority` integer |
| `linked_sign_ins` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `user_id` text, `provider` text, `secret` text, `expires_at` timestamptz, `created_at` timestamptz |
| `linked_account_models` | One business. Left out of its copy | `workspace_id` uuid, `account_id` uuid, `model_id` text, `tier` text, `type` text, `audio` boolean, `name` text, `featured` boolean, `context_limit` integer?, `input_price` numeric(12,4)?, `output_price` numeric(12,4)?, `metadata` jsonb, `synced_at` timestamptz |
| `linked_usage` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `account_id` uuid, `feature` text, `model_id` text, `tier` text, `state` text, `failure` text?, `input_tokens` integer, `output_tokens` integer, `audio_seconds` integer, `cost` numeric(14,8)?, `list_cost` numeric(14,8)?, `allowance` numeric(14,8)?, `billing_source` text?, `started_at` timestamptz, `finished_at` timestamptz? |
| `ai_feature_settings` | One business. In its copy | `workspace_id` uuid, `feature` text, `enabled` boolean, `source` text, `model_id` text?, `mode` text?, `updated_by` text?, `updated_at` timestamptz, `effort` text? |
| `ai_linked_settings` | One business. In its copy | `workspace_id` uuid, `fallback` boolean, `updated_by` text?, `updated_at` timestamptz |
| `workspace_ai_routing` | One business. In its copy | `workspace_id` uuid, `pool` text, `provider` text?, `model_id` text?, `effort` text?, `updated_by` text, `updated_at` timestamptz |
| `workspace_ai_feature_routing` | One business. In its copy | `workspace_id` uuid, `feature` text, `provider` text, `model_id` text, `effort` text?, `updated_by` text, `updated_at` timestamptz |
| `platform_ai_accounts` | Shared by the service | `id` uuid, `provider` text, `credential_kind` text, `external_id` text?, `label` text, `status` text, `secret` text?, `key_hint` text, `expires_at` timestamptz?, `paused_at` timestamptz?, `failure` text?, `failed_at` timestamptz?, `priority` integer, `connected_by` text, `connected_at` timestamptz, `updated_at` timestamptz |
| `platform_ai_models` | Shared by the service | `account_id` uuid, `model_id` text, `name` text, `tier` text, `audio` boolean, `featured` boolean, `context_limit` integer?, `metadata` jsonb, `synced_at` timestamptz |
| `platform_ai_settings` | Shared by the service | `id` boolean, `default_provider` text?, `default_model_id` text?, `default_effort` text?, `updated_by` text?, `updated_at` timestamptz |
| `platform_ai_sign_ins` | Shared by the service | `id` uuid, `user_id` text, `provider` text, `method` text, `secret` text, `expires_at` timestamptz, `created_at` timestamptz |

## Attendance

```mermaid
erDiagram
  shifts ||--o{ activity_spans : has
  shifts ||--o{ attendance_corrections : has
  shifts ||--o{ attendance_events : has
```

| Table | Kept for | Columns |
| --- | --- | --- |
| `shifts` | One business. In its copy | `workspace_id` uuid, `id` uuid, `user_id` text, `started_at` timestamptz, `ended_at` timestamptz?, `breaks` jsonb, `on_break_since` timestamptz?, `flagged_at` timestamptz?, `connected_until` timestamptz, `disconnected_since` timestamptz? |
| `attendance_events` | One business. In its copy | `workspace_id` uuid, `id` uuid, `user_id` text, `shift_id` uuid?, `kind` text, `at` timestamptz, `written_at` timestamptz, `sign_in` uuid? |
| `activity_spans` | One business. In its copy | `workspace_id` uuid, `id` uuid, `shift_id` uuid, `from_at` timestamptz, `until_at` timestamptz |
| `attendance_corrections` | One business. In its copy | `workspace_id` uuid, `id` uuid, `shift_id` uuid, `requested_by` text, `requested_at` timestamptz, `reason` text, `before` jsonb, `after` jsonb, `state` text, `decided_by` text?, `decided_at` timestamptz?, `decision_reason` text? |

## Reports and advertising

```mermaid
erDiagram
  ad_accounts ||--o{ ad_spend : has
  ad_accounts ||--o{ ad_spend_days : has
  ad_units ||--o{ ad_spend : has
  attendance_corrections ||--o{ report_snapshots : has
  campaigns ||--o{ ad_spend : has
  campaigns ||--o{ ad_units : has
  campaigns ||--o{ campaign_keys : has
  campaigns ||--o{ order_sources : has
  commission_closings ||--o{ commission_lines : has
  conversations ||--o{ touches : has
  orders ||--o{ commission_lines : has
  orders ||--o{ conversion_events : has
  orders ||--o{ order_sources : has
  shifts ||--o{ report_snapshots : has
  teams ||--o{ commission_rules : has
  teams ||--o{ sales_targets : has
```

| Table | Kept for | Columns |
| --- | --- | --- |
| `report_snapshots` | One business. In its copy | `workspace_id` uuid, `id` uuid, `kind` text, `user_id` text?, `shift_id` uuid?, `correction_id` uuid?, `local_day` date, `time_zone` text, `starts_at` timestamptz, `ends_at` timestamptz, `config` jsonb, `rows` jsonb, `totals` jsonb, `created_at` timestamptz |
| `touches` | One business. In its copy | `workspace_id` uuid, `id` uuid, `conversation_id` uuid, `source` text, `medium` text?, `campaign` text?, `campaign_ref` text?, `click_id` text?, `landing` text?, `evidence` text, `recorded_by` text?, `occurred_at` timestamptz, `ad_id` text?, `adset_id` text?, `ad_campaign_id` text?, `utm_term` text?, `utm_content` text?, `headline` text?, `source_url` text?, `click_kind` text? |
| `campaigns` | One business. In its copy | `workspace_id` uuid, `id` uuid, `family` text, `name` text, `created_at` timestamptz |
| `campaign_keys` | One business. In its copy | `workspace_id` uuid, `family` text, `key` text, `campaign_id` uuid, `proof` text, `added_by` text? |
| `ad_accounts` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `account` text, `name` text, `currency` character(3), `time_zone` text, `secret` text?, `from_day` date, `ended_at` timestamptz?, `tried_at` timestamptz?, `synced_at` timestamptz?, `failure` text?, `changed_by` text, `changed_at` timestamptz |
| `ad_units` | One business. In its copy | `workspace_id` uuid, `id` uuid, `campaign_id` uuid, `level` text, `parent_id` uuid?, `family` text, `ref` text?, `name` text |
| `ad_spend` | One business. In its copy | `workspace_id` uuid, `campaign_id` uuid, `day` date, `currency` character(3), `amount` bigint, `updated_at` timestamptz, `updated_by` text?, `conversations` integer?, `purchases` numeric(14,2)?, `purchase_value` bigint?, `id` uuid, `account_id` uuid?, `adset_id` uuid?, `ad_id` uuid? |
| `ad_spend_days` | One business. In its copy | `workspace_id` uuid, `id` uuid, `family` text, `day` date, `account_id` uuid?, `time_zone` text, `read_at` timestamptz, `read_by` text? |
| `fx_rates` | One business. In its copy | `workspace_id` uuid, `currency` character(3), `day` date, `rate` numeric(20,10), `home` character(3), `set_by` text, `set_at` timestamptz |
| `exports` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `kind` text, `filters` jsonb, `full_contacts` boolean, `requested_by` text, `state` text, `rows` integer?, `byte_count` bigint?, `created_at` timestamptz, `ready_at` timestamptz?, `expires_at` timestamptz?, `part` integer, `after_file` uuid?, `format` text, `locale` text, `failure` text? |
| `conversion_settings` | One business. Left out of its copy | `workspace_id` uuid, `dataset` text, `secret` text, `on_at` timestamptz?, `website` text, `chat` boolean, `needs_consent` boolean, `contact_details` boolean, `test_code` text?, `failure` text?, `changed_by` text, `changed_at` timestamptz |
| `conversion_events` | One business. In its copy | `workspace_id` uuid, `id` uuid, `ref` text, `name` text, `event_id` text, `place` text, `channel` text?, `state` text, `reason` text?, `occurred_at` timestamptz, `amount` bigint, `currency` text, `dataset` text?, `test` boolean, `matched` text[], `attempted_at` timestamptz?, `settled_at` timestamptz?, `answer_code` integer?, `trace` text?, `settled_by` text?, `created_at` timestamptz |
| `order_sources` | One business. In its copy | `workspace_id` uuid, `id` uuid, `ref` text, `choice` text, `campaign_id` uuid?, `reason` text, `decided_by` text, `decided_at` timestamptz |
| `sales_targets` | One business. In its copy | `workspace_id` uuid, `id` uuid, `user_id` text?, `team_id` uuid?, `period` text, `starts_on` date, `deals` integer?, `value` bigint?, `currency` text, `set_by` text, `set_at` timestamptz |
| `commission_rules` | One business. In its copy | `workspace_id` uuid, `id` uuid, `user_id` text?, `team_id` uuid?, `starts_on` date, `rate_bps` integer?, `set_by` text, `set_at` timestamptz |
| `commission_closings` | One business. In its copy | `workspace_id` uuid, `id` uuid, `month` date, `closed_by` text, `closed_at` timestamptz |
| `commission_lines` | One business. In its copy | `workspace_id` uuid, `id` uuid, `closing_id` uuid, `ref` text, `user_id` text, `currency` text, `net` integer, `rate_bps` integer, `amount` integer |

## Connected programs and delivery

```mermaid
erDiagram
  platform_approvals ||--o{ platform_operations : has
  platform_approvals ||--o{ platform_orders : has
  platform_identities ||--o{ platform_approvals : has
  platform_identities ||--o{ platform_operations : has
  platform_identities ||--o{ platform_tokens : has
  platform_operations ||--o{ platform_operation_steps : has
  platform_orders ||--o{ platform_acceptances : has
  platform_orders ||--o{ platform_payments : has
  platform_plans ||--o{ platform_orders : has
  platform_proposals ||--o{ platform_approvals : has
  platform_proposals ||--o{ platform_operations : has
  platform_proposals ||--o{ platform_orders : has
```

| Table | Kept for | Columns |
| --- | --- | --- |
| `platform_settings` | Shared by the service | `id` boolean, `write_enabled` boolean, `stopped_at` timestamptz?, `stopped_by` text?, `stop_reason` text?, `approval_minutes` integer, `proposal_days` integer, `token_minutes` integer, `trial_days` integer, `credit_days_max` integer, `margin_floor_bps` integer, `daily_operations` integer, `ceilings` jsonb, `rules` jsonb, `rules_version` integer, `rules_confirmed_by` text?, `rules_confirmed_at` timestamptz?, `support_hours` text?, `support_contact` text?, `incident_lead` text?, `escalation` text?, `updated_by` text?, `updated_at` timestamptz |
| `platform_identities` | Shared by the service | `id` uuid, `client_id` text, `name` text, `role` text, `connection` text, `environment` text, `owner_id` text, `secret_digest` text, `secret_rotated_at` timestamptz, `redirect_uris` text[], `scopes` text[], `actions` text[], `companies` uuid[]?, `shared` boolean, `created_at` timestamptz, `revoked_at` timestamptz?, `revoked_by` text?, `stopped_at` timestamptz?, `stopped_by` text?, `stop_reason` text?, `last_used_at` timestamptz? |
| `platform_tokens` | Shared by the service | `digest` text, `identity_id` uuid, `kind` text, `family` uuid, `scopes` text[], `resource` text?, `redirect_uri` text?, `challenge` text?, `operator_id` text?, `created_at` timestamptz, `expires_at` timestamptz, `used_at` timestamptz?, `revoked_at` timestamptz? |
| `platform_audit` | Shared by the service | `seq` bigint, `id` uuid, `at` timestamptz, `correlation` uuid?, `actor` text, `actor_kind` text, `approver` text?, `action` text, `business` uuid?, `proposal_id` text?, `version` integer?, `operation_id` text?, `outcome` text, `reason` text?, `before` jsonb?, `after` jsonb?, `prev_hash` text, `hash` text |
| `platform_alerts` | Shared by the service | `code` text, `opened_at` timestamptz, `cleared_at` timestamptz?, `detail` text?, `told_at` timestamptz? |
| `platform_contacts` | Shared by the service | `id` uuid, `ref` text, `business` uuid?, `email` text?, `name` text?, `verification` text, `verified_by` text, `verified_at` timestamptz, `removed_at` timestamptz? |
| `platform_proposals` | Shared by the service | `id` text, `version` integer, `action` text, `business` uuid, `payload` jsonb, `digest` text, `preview` jsonb, `preconditions` jsonb, `rules_version` integer, `environment` text, `created_by` text, `created_kind` text, `created_at` timestamptz, `expires_at` timestamptz, `superseded_at` timestamptz? |
| `platform_approvals` | Shared by the service | `id` text, `proposal_id` text, `version` integer, `digest` text, `decision` text, `executor_id` uuid?, `environment` text, `approver_id` text, `proof` text, `note` text?, `created_at` timestamptz, `expires_at` timestamptz, `consumed_at` timestamptz?, `operation_id` text?, `revoked_at` timestamptz?, `revoke_reason` text? |
| `platform_operations` | Shared by the service | `id` text, `proposal_id` text, `version` integer, `approval_id` text, `executor_id` uuid, `approver_id` text, `business` uuid, `action` text, `idempotency_key` text, `request_digest` text, `environment` text, `correlation` uuid, `status` text, `reason` text?, `step` text?, `run_at` timestamptz, `claimed_until` timestamptz?, `claimed_at` timestamptz?, `woken_at` timestamptz?, `created_at` timestamptz, `updated_at` timestamptz, `finished_at` timestamptz? |
| `platform_operation_steps` | Shared by the service | `operation_id` text, `position` integer, `name` text, `status` text, `attempts` integer, `detail` jsonb, `error` text?, `started_at` timestamptz?, `finished_at` timestamptz? |
| `platform_orders` | Shared by the service | `id` uuid, `ref` text, `business` uuid, `proposal_id` text, `version` integer, `action` text, `approval_id` text, `approver_id` text, `plan_id` uuid?, `plan_revision` integer?, `plan_name` text?, `currency` character(3), `amount` integer, `discount` integer, `tax` integer, `seats` integer, `channels` integer?, `numbers` integer?, `months` integer?, `starts_on` date, `ends_before` date, `payment_method` text?, `credit_days` integer?, `rules_version` integer, `created_at` timestamptz, `expires_at` timestamptz, `cancelled_at` timestamptz?, `fulfilled_at` timestamptz?, `term_id` uuid? |
| `platform_payments` | Shared by the service | `id` uuid, `order_id` uuid, `business` uuid, `source` text, `reference` text, `invoice` text?, `provider_account` text?, `evidence` text?, `currency` character(3), `due` integer, `amount` integer, `refunded` integer, `disputed_at` timestamptz?, `dispute_closed_at` timestamptz?, `received_on` date, `method` text, `recorded_by` text, `recorded_at` timestamptz, `checked_by` text?, `checked_at` timestamptz?, `rejected_at` timestamptz?, `rejected_reason` text? |
| `billing_events` | Shared by the service | `id` text, `type` text, `happened_at` timestamptz, `received_at` timestamptz, `outcome` text, `reason` text?, `order_ref` text?, `business` uuid?, `amount` integer?, `currency` character(3)?, `reviewed_by` text?, `reviewed_at` timestamptz?, `review_note` text? |
| `platform_cost_rates` | Shared by the service | `currency` character(3), `category` text, `basis` text, `amount` integer, `paid_by` text, `estimate` boolean, `updated_by` text, `updated_at` timestamptz |
| `platform_checks` | Shared by the service | `business` uuid, `item` text, `state` text, `note` text?, `checked_by` text, `checked_at` timestamptz |
| `platform_delivery` | Shared by the service | `business` uuid, `region` text?, `display_name` text?, `next_review` date?, `contracted` jsonb, `updated_by` text, `updated_at` timestamptz |
| `platform_acceptances` | Shared by the service | `id` uuid, `business` uuid, `kind` text, `order_id` uuid?, `snapshot` jsonb, `digest` text?, `expires_at` timestamptz?, `accepted_at` timestamptz?, `accepted_name` text?, `reference` text?, `created_by` text, `created_at` timestamptz, `revoked_at` timestamptz? |
| `platform_templates` | Shared by the service | `id` uuid, `name` text, `content` jsonb, `version` integer, `updated_by` text, `updated_at` timestamptz, `removed_at` timestamptz? |
| `template_offers` | One business. In its copy | `workspace_id` uuid, `id` uuid, `name` text, `content` jsonb, `offered_by` text, `offered_at` timestamptz, `reviewed_by` text?, `reviewed_at` timestamptz?, `dismissed_at` timestamptz? |

## Plans and operation

```mermaid
erDiagram
  platform_plans ||--o{ subscription_terms : has
```

| Table | Kept for | Columns |
| --- | --- | --- |
| `workspace_billing` | One business. Left out of its copy | `workspace_id` uuid, `trial_started_at` timestamptz, `trial_ends_at` timestamptz, `seat_limit` integer, `reminded_at` timestamptz? |
| `platform_plans` | Shared by the service | `id` uuid, `price_id` text, `name` text, `currency` character(3), `seat_minor` integer, `every` text, `live` boolean, `channels` integer?, `messages` integer?, `ai_calls` integer?, `storage_mb` integer?, `extras` jsonb, `offered` boolean, `saved_by` text, `saved_at` timestamptz, `revision` integer |
| `subscriptions` | One business. Left out of its copy | `workspace_id` uuid, `customer_id` text, `subscription_id` text?, `price_id` text?, `status` text, `seats` integer?, `period_start` timestamptz?, `period_end` timestamptz?, `cancel_at` timestamptz?, `late_since` timestamptz?, `live` boolean, `extras` text[], `extra_cap` integer?, `synced_at` timestamptz?, `ended_at` timestamptz?, `source` text, `reminded` smallint |
| `subscription_terms` | One business. In its copy | `workspace_id` uuid, `id` uuid, `plan_id` uuid, `plan_name` text, `seats` integer, `months` integer, `amount` integer, `currency` character(3), `starts_at` timestamptz, `ends_at` timestamptz, `ended_at` timestamptz?, `paid_on` date?, `method` text?, `reference` text?, `recorded_by` text, `recorded_at` timestamptz, `refunded` integer |
| `workspace_limits` | One business. Left out of its copy | `workspace_id` uuid, `seats` integer?, `channels` integer?, `numbers` integer?, `set_by` text, `set_at` timestamptz |
| `platform_invoices` | One business. In its copy | `workspace_id` uuid, `id` text, `number` text?, `status` text, `currency` character(3), `total` integer, `paid` integer, `refunded` integer, `created_at` timestamptz, `source` text |
| `usage_periods` | One business. In its copy | `workspace_id` uuid, `measure` text, `starts_at` timestamptz, `ends_at` timestamptz, `used` integer, `allowance` integer?, `waived` integer, `charged` integer, `sending` integer, `told` smallint |
| `use_days` | One business. In its copy | `workspace_id` uuid, `day` date, `people` integer, `stored_bytes` bigint? |
| `platform_costs` | Shared by the service | `id` uuid, `month` date, `supplier` text, `amount` integer, `currency` character(3), `saved_by` text, `saved_at` timestamptz |
| `erased_income` | Shared by the service | `month` date, `currency` character(3), `live` boolean, `paid` bigint, `refunded` bigint |
| `service_pauses` | One business. Left out of its copy | `workspace_id` uuid, `target` text, `reason` text, `paused_by` text, `paused_at` timestamptz |
| `health_alerts` | One business. Left out of its copy | `workspace_id` uuid, `code` text, `opened_at` timestamptz, `cleared_at` timestamptz?, `told_at` timestamptz?, `told_to` text[]?, `rung_at` timestamptz?, `mailed` text[], `platform_state` text?, `platform_lead` uuid?, `platform_at` timestamptz? |
| `service_alerts` | Shared by the service | `code` text, `opened_at` timestamptz, `cleared_at` timestamptz?, `told_to` text?, `detail` text? |
| `jobs` | One business. Left out of its copy | `workspace_id` uuid, `id` uuid, `kind` text, `subject` text, `run_at` timestamptz, `attempts` integer, `failed_at` timestamptz?, `last_error` text?, `created_at` timestamptz |
| `worker_beats` | Shared by the service | `name` text, `beat_at` timestamptz |
| `request_limits` | Shared by the service | `key` text, `count` integer, `resets_at` timestamptz |
| `service_pages` | Shared by the service | `one` boolean, `details` jsonb, `shown` boolean, `changed_at` timestamptz, `changed_by` text |
| `platform_look` | Shared by the service | `one` boolean, `name_en` text?, `name_ar` text?, `accent` text?, `support` text?, `logo_id` uuid?, `logo_type` text?, `logo_bytes` integer?, `icon_id` uuid?, `icon_bytes` integer?, `changed_at` timestamptz, `changed_by` text |
| `meta_requests` | Shared by the service | `code` text, `kind` text, `digest` text, `received_at` timestamptz |
| `meta_deliveries` | Shared by the service | `digest` text, `tried_at` timestamptz, `passed_at` timestamptz? |
| `schema_migrations` | Shared by the service | `id` text |
