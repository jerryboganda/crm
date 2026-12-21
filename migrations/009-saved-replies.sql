create table saved_replies (
  workspace_id uuid not null references workspaces(id),
  id uuid not null,
  title text not null check (char_length(title) between 1 and 100),
  body text not null check (char_length(body) between 1 and 4000),
  language text not null check (language in ('en','ar')),
  archived_at timestamptz,
  primary key (workspace_id,id)
);
create unique index saved_replies_active_title on saved_replies(workspace_id,language,lower(title))
  where archived_at is null;
alter table saved_replies enable row level security;
alter table saved_replies force row level security;
create policy workspace_scope on saved_replies to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select,insert on saved_replies to crm_runtime;
grant update (archived_at) on saved_replies to crm_runtime;
