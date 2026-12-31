-- AI providers: an operator-run platform pool, per-client routing by pool with reasoning effort, and several accounts
-- per provider. Design: docs/AI_PROVIDERS.md.

-- The operator's own accounts. Not a business's records: they serve every client the operator gives them to.
create table platform_ai_accounts (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('opencode','claude-code','codex','cline','kilo')),
  -- api_key: a key or gateway token; oauth: a browser/device sign-in such as OpenCode Console; cli: an official CLI login.
  credential_kind text not null check (credential_kind in ('api_key','oauth','cli')),
  external_id text check (char_length(external_id) <= 200),
  label text not null default '' check (char_length(label) <= 200),
  status text not null default 'active' check (status in ('active','needs_reconnect','disconnected')),
  secret text,
  key_hint text not null default '' check (char_length(key_hint) <= 8),
  expires_at timestamptz,
  paused_at timestamptz,
  failure text check (char_length(failure) <= 40),
  failed_at timestamptz,
  -- Lower comes first. Accounts of one provider are tried in this order before another provider is asked.
  priority integer not null default 100 check (priority between 0 and 1000000),
  connected_by text not null,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status = 'active' or secret is null)
);
create index platform_ai_accounts_order on platform_ai_accounts(provider,priority,connected_at);

create table platform_ai_models (
  account_id uuid not null references platform_ai_accounts(id) on delete cascade,
  model_id text not null check (char_length(model_id) between 1 and 200),
  name text not null default '' check (char_length(name) <= 200),
  tier text not null default 'api' check (tier ~ '^[a-z][a-z0-9-]{1,19}$'),
  audio boolean not null default false,
  featured boolean not null default false,
  context_limit integer check (context_limit > 0),
  metadata jsonb not null default '{}',
  synced_at timestamptz not null default now(),
  primary key (account_id,model_id)
);

-- One row. The routing every client without its own operator routing gets when the platform pool is in force.
create table platform_ai_settings (
  id boolean primary key default true check (id),
  default_provider text check (default_provider in ('opencode','claude-code','codex','cline','kilo')),
  default_model_id text check (char_length(default_model_id) between 1 and 200),
  default_effort text check (default_effort in ('off','low','medium','high','max')),
  updated_by text,
  updated_at timestamptz not null default now(),
  check ((default_provider is null) = (default_model_id is null))
);
insert into platform_ai_settings (id) values (true);

-- A platform sign-in that has not come back yet. Only the operator who started it may finish it.
create table platform_ai_sign_ins (
  id uuid primary key,
  user_id text not null,
  provider text not null check (provider in ('opencode','claude-code','codex','cline','kilo')),
  method text not null check (method in ('oauth','cli')),
  secret text not null,
  expires_at timestamptz not null default now()+interval '15 minutes',
  created_at timestamptz not null default now()
);

-- What the operator chose for one client. A missing row means: the platform default applies when one is set, and the
-- client's own pool otherwise.
create table workspace_ai_routing (
  workspace_id uuid primary key references workspaces(id) on delete cascade,
  -- platform: served by the operator's accounts and counted against the client's plan. own: the client's own accounts.
  pool text not null default 'platform' check (pool in ('platform','own')),
  -- The client's default for the platform pool. Empty means the platform default.
  provider text check (provider in ('opencode','claude-code','codex','cline','kilo')),
  model_id text check (char_length(model_id) between 1 and 200),
  effort text check (effort in ('off','low','medium','high','max')),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  check ((provider is null) = (model_id is null))
);

-- One feature of one client may name another provider, model or effort for the platform pool. Tests follow the feature
-- they test, as everywhere else.
create table workspace_ai_feature_routing (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  feature text not null check (feature in ('draft_reply','draft_comment','check_reply','agent_reply','profile_trial')),
  provider text not null check (provider in ('opencode','claude-code','codex','cline','kilo')),
  model_id text not null check (char_length(model_id) between 1 and 200),
  effort text check (effort in ('off','low','medium','high','max')),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id,feature)
);

-- A client's own pool may now hold several accounts of one provider for the providers that allow it (all but OpenCode,
-- which keeps replacing its single account), and its feature rows carry a reasoning effort.
alter table linked_accounts drop constraint linked_accounts_workspace_id_provider_key;
alter table linked_accounts add column priority integer not null default 100 check (priority between 0 and 1000000);
alter table linked_accounts drop constraint linked_accounts_credential_kind_check;
alter table linked_accounts add constraint linked_accounts_credential_kind_check
  check (credential_kind in ('api_key','oauth','cli'));
grant update (priority) on linked_accounts to crm_runtime;

alter table linked_account_models drop constraint linked_account_models_tier_check;
alter table linked_account_models add constraint linked_account_models_tier_check
  check (tier in ('go','console','free','api','cli'));
alter table linked_usage drop constraint linked_usage_tier_check;
alter table linked_usage add constraint linked_usage_tier_check check (tier in ('go','console','free','api','cli'));

alter table ai_feature_settings add column effort text check (effort in ('off','low','medium','high','max'));
grant update (effort) on ai_feature_settings to crm_runtime;

-- Platform-pool calls count against the client's plan and caps exactly like our provision pool, so they live in ai_usage
-- beside provision calls. A row names either a provision service or a platform account, never both.
alter table ai_usage alter column service_id drop not null;
alter table ai_usage add column platform_account_id uuid references platform_ai_accounts(id);
alter table ai_usage add column provider text check (provider in ('opencode','claude-code','codex','cline','kilo'));
alter table ai_usage add constraint ai_usage_source_check check ((service_id is null) <> (platform_account_id is null));
alter table ai_usage add constraint ai_usage_account_pair check ((platform_account_id is null) = (provider is null));
grant select,insert (platform_account_id,provider) on ai_usage to crm_runtime;

-- Every client with what the operator chose for it, for the console's list. Only an operator reaches this.
create function operator_ai_routing() returns table (
    workspace_id uuid,assigned boolean,pool text,provider text,model_id text,effort text,overrides integer)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.id,r.workspace_id is not null,coalesce(r.pool,'platform'),r.provider,r.model_id,r.effort,
      (select count(*)::int from public.workspace_ai_feature_routing f where f.workspace_id=w.id)
    from public.workspaces w left join public.workspace_ai_routing r on r.workspace_id=w.id
$$;
grant execute on function operator_ai_routing() to crm_runtime;

do $$ declare relation text; begin
  foreach relation in array array['workspace_ai_routing','workspace_ai_feature_routing'] loop
    execute format('alter table %I enable row level security', relation);
    execute format('alter table %I force row level security', relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text = current_setting(''crm.workspace'',true)) with check (workspace_id::text = current_setting(''crm.workspace'',true))', relation);
    execute format('grant select,insert,update,delete on %I to crm_runtime', relation);
  end loop;
end $$;

-- An accuracy run may measure a platform account's model too.
alter table ai_calibrations
  add column platform_account_id uuid references platform_ai_accounts(id),
  add column effort text check (effort in ('off','low','medium','high','max'));
alter table ai_calibrations drop constraint ai_calibrations_check1;
alter table ai_calibrations add constraint ai_calibrations_account_check
  check (model_id is null or ((account_id is null) <> (platform_account_id is null)));

grant select,insert,update,delete on platform_ai_accounts,platform_ai_sign_ins to crm_runtime;
grant select,insert,update,delete on platform_ai_models to crm_runtime;
grant select,insert,update on platform_ai_settings to crm_runtime;

select let_eraser_in();
