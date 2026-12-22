create table integrations (
  workspace_id uuid not null references workspaces(id),
  id uuid not null,
  kind text not null check (kind in ('chatwoot','commerce')),
  external_id text check (char_length(external_id) between 1 and 200),
  status text not null default 'active' check (status in ('active','disconnected')),
  created_at timestamptz not null default now(),
  primary key (workspace_id,id)
);
create unique index integrations_active on integrations(workspace_id,kind) where status='active';

create table integration_credentials (
  workspace_id uuid not null,
  id uuid not null,
  integration_id uuid not null,
  sealed text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  primary key (workspace_id,id),
  foreign key (workspace_id,integration_id) references integrations(workspace_id,id)
);
create index integration_credentials_current on integration_credentials(workspace_id,integration_id);

create table channels (
  workspace_id uuid not null,
  id uuid not null,
  integration_id uuid not null,
  external_id text not null check (char_length(external_id) between 1 and 200),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (workspace_id,id),
  unique (workspace_id,integration_id,external_id),
  foreign key (workspace_id,integration_id) references integrations(workspace_id,id)
);

do $$ declare relation text; begin
  foreach relation in array array['integrations','integration_credentials','channels'] loop
    execute format('alter table %I enable row level security', relation);
    execute format('alter table %I force row level security', relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text = current_setting(''crm.workspace'',true))', relation);
    execute format('grant select,insert on %I to crm_runtime', relation);
  end loop;
end $$;
grant update (status) on integrations to crm_runtime;
grant update (expires_at) on integration_credentials to crm_runtime;
grant update (archived_at) on channels to crm_runtime;
