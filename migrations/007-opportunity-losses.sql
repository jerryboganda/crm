create table opportunity_losses (
  workspace_id uuid not null,
  id uuid not null,
  opportunity_id uuid not null,
  actor_id text not null,
  reason text not null check (char_length(reason) between 1 and 140),
  lost_at timestamptz not null default now(),
  reopened_at timestamptz,
  recovered_order_ref text,
  primary key (workspace_id,id),
  foreign key (workspace_id,opportunity_id) references opportunities(workspace_id,id),
  foreign key (workspace_id,actor_id) references memberships(workspace_id,user_id),
  foreign key (workspace_id,recovered_order_ref) references orders(workspace_id,ref)
);
create index opportunity_loss_history on opportunity_losses(workspace_id,opportunity_id,lost_at desc,id);
alter table opportunity_losses enable row level security;
alter table opportunity_losses force row level security;
create policy workspace_scope on opportunity_losses to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select, insert on opportunity_losses to crm_runtime;
grant update (reopened_at,recovered_order_ref) on opportunity_losses to crm_runtime;
