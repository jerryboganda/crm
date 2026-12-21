create table workspace_billing (
  workspace_id uuid primary key references workspaces(id),
  trial_started_at timestamptz not null default now(),
  trial_ends_at timestamptz not null default (now() + interval '336 hours'),
  seat_limit integer not null check (seat_limit between 1 and 100),
  check (trial_ends_at > trial_started_at)
);

alter table workspace_billing enable row level security;
alter table workspace_billing force row level security;
create policy workspace_scope on workspace_billing to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select, insert on workspace_billing to crm_runtime;
grant update (seat_limit) on workspace_billing to crm_runtime;
