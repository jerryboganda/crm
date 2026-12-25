-- A share of what a sale brought in after refunds. No business has a rule until its owner makes one. Rows are only ever
-- added, and the newest one that had begun stands: a person's before their team's before everyone's.
create table commission_rules (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  -- Neither a person nor a team: everyone.
  user_id text,
  team_id uuid,
  starts_on date not null,
  -- Hundredths of a percent. Null ends the rule, and the next wider one stands again.
  rate_bps int check (rate_bps between 0 and 10000),
  set_by text not null,
  set_at timestamptz not null default clock_timestamp(),
  primary key (workspace_id,id),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id),
  foreign key (workspace_id,team_id) references teams(workspace_id,id),
  foreign key (workspace_id,set_by) references memberships(workspace_id,user_id),
  check (num_nonnulls(user_id,team_id)<2)
);
create index commission_rules_in_force on commission_rules(workspace_id,starts_on desc,set_at desc);

-- A finished month that the owner has closed. Until then every commission is an estimate.
create table commission_closings (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  month date not null check (extract(day from month)=1),
  closed_by text not null,
  closed_at timestamptz not null default now(),
  primary key (workspace_id,id),
  unique (workspace_id,month),
  foreign key (workspace_id,closed_by) references memberships(workspace_id,user_id)
);
-- Each sale of that month as it stood then. A refund or another owner that comes later shows up beside it.
create table commission_lines (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  closing_id uuid not null,
  ref text not null,
  user_id text not null,
  currency text not null,
  net int not null check (net>=0),
  rate_bps int not null check (rate_bps between 0 and 10000),
  amount int not null check (amount between 0 and net),
  primary key (workspace_id,id),
  unique (workspace_id,closing_id,ref),
  foreign key (workspace_id,closing_id) references commission_closings(workspace_id,id),
  foreign key (workspace_id,ref) references orders(workspace_id,ref),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id)
);

do $$ declare name text; begin
  foreach name in array array['commission_rules','commission_closings','commission_lines'] loop
    execute format('alter table %I enable row level security',name);
    execute format('alter table %I force row level security',name);
    execute format('create policy workspace_scope on %I to crm_runtime
      using (workspace_id::text = current_setting(''crm.workspace'',true))',name);
    execute format('grant select,insert on %I to crm_runtime',name);
  end loop;
end $$;
create trigger live_commission_rule after insert on commission_rules
  for each row execute function announce_change('sale');
create trigger live_commission_closing after insert on commission_closings
  for each row execute function announce_change('sale');

select let_eraser_in();
