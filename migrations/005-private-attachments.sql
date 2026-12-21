create table attachments (
  workspace_id uuid not null,
  id uuid not null,
  conversation_id uuid not null,
  uploaded_by text not null,
  name text not null,
  media_type text not null check (media_type in ('image/png','image/jpeg','application/pdf')),
  byte_count integer not null check (byte_count between 1 and 4194304),
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  primary key (workspace_id,id),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id),
  foreign key (workspace_id,uploaded_by) references memberships(workspace_id,user_id)
);
create index attachments_by_conversation on attachments(workspace_id,conversation_id,created_at,id);
alter table attachments enable row level security;
alter table attachments force row level security;
create policy workspace_scope on attachments to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select, insert on attachments to crm_runtime;
grant update (ready_at) on attachments to crm_runtime;
