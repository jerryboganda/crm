create table chatwoot_provisioning (
  workspace_id uuid primary key references workspaces(id),
  -- Unique across every workspace, so two businesses can never share one message account.
  account_id bigint unique,
  created_at timestamptz not null default now()
);
alter table chatwoot_provisioning enable row level security;
alter table chatwoot_provisioning force row level security;
create policy workspace_scope on chatwoot_provisioning to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select,insert on chatwoot_provisioning to crm_runtime;
grant update (account_id) on chatwoot_provisioning to crm_runtime;

alter table integration_credentials
  add column purpose text not null default 'signing' check (purpose in ('signing','api'));
alter table teams add column chatwoot_id bigint;
create unique index teams_chatwoot on teams(workspace_id,chatwoot_id);
