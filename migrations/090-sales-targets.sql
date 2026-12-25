-- What a person, a team or the whole business means to sell. Rows are only ever added: the newest one that had begun
-- stands for a period, so a new target leaves the finished ones as they were.
create table sales_targets (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  -- Neither a person nor a team: the whole business.
  user_id text,
  team_id uuid,
  period text not null check (period in ('day','week','month')),
  -- The first day of the first period it stands for.
  starts_on date not null,
  -- Both empty: from here on there is no target.
  deals int check (deals between 1 and 1000000),
  -- In the smallest unit of a currency that stays with the target when the business changes its own.
  value bigint check (value between 1 and 1000000000),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  set_by text not null,
  set_at timestamptz not null default clock_timestamp(),
  primary key (workspace_id,id),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id),
  foreign key (workspace_id,team_id) references teams(workspace_id,id),
  foreign key (workspace_id,set_by) references memberships(workspace_id,user_id),
  check (num_nonnulls(user_id,team_id)<2),
  check (period<>'week' or extract(isodow from starts_on)=1),
  check (period<>'month' or extract(day from starts_on)=1)
);
create index sales_targets_in_force on sales_targets(workspace_id,period,starts_on desc,set_at desc);

alter table sales_targets enable row level security;
alter table sales_targets force row level security;
create policy workspace_scope on sales_targets to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select,insert on sales_targets to crm_runtime;
create trigger live_target after insert on sales_targets
  for each row execute function announce_change('sale');

select let_eraser_in();
