create table conversation_consent_events (
  workspace_id uuid not null,
  conversation_id uuid not null,
  id uuid not null,
  purpose text not null check (purpose in ('marketing','sales-followup')),
  status text not null check (status in ('opt-in','opt-out')),
  source text not null check (length(btrim(source)) between 1 and 200),
  verified_at timestamptz not null,
  recorded_at timestamptz not null default clock_timestamp(),
  recorded_by text not null,
  primary key (workspace_id,id),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id),
  foreign key (workspace_id,recorded_by) references memberships(workspace_id,user_id),
  check (verified_at<=recorded_at)
);

create index consent_by_conversation on conversation_consent_events
  (workspace_id,conversation_id,purpose,verified_at desc);
alter table conversation_consent_events enable row level security;
alter table conversation_consent_events force row level security;
create policy workspace_scope on conversation_consent_events to crm_runtime
  using (workspace_id::text=current_setting('crm.workspace',true))
  with check (workspace_id::text=current_setting('crm.workspace',true));
grant select, insert on conversation_consent_events to crm_runtime;
