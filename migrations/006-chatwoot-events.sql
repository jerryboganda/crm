create table chatwoot_events (
  workspace_id uuid not null references workspaces(id),
  body_sha256 char(64) not null,
  delivery_id uuid,
  account_id bigint not null,
  inbox_id bigint not null,
  conversation_id bigint not null,
  message_id bigint not null,
  event_name text not null check (event_name in ('message_created','message_updated')),
  message_type text not null check (message_type in ('incoming','outgoing','activity','template')),
  private_note boolean not null,
  status text check (status in ('sent','delivered','read','failed')),
  source_created_at timestamptz not null,
  received_at timestamptz not null default now(),
  primary key (workspace_id,body_sha256)
);
create unique index chatwoot_message_created_once on chatwoot_events(workspace_id,account_id,message_id)
  where event_name='message_created';
alter table chatwoot_events enable row level security;
alter table chatwoot_events force row level security;
create policy workspace_scope on chatwoot_events to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select, insert on chatwoot_events to crm_runtime;
