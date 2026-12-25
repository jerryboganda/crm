-- What the operator of the service allows one business, whatever its plan says. An empty figure leaves it to the plan.
create table workspace_limits (
  workspace_id uuid primary key references workspaces(id),
  seats integer check (seats between 1 and 1000),
  channels integer check (channels between 1 and 1000),
  -- WhatsApp numbers, which also count as channels.
  numbers integer check (numbers between 0 and 1000),
  set_by text not null,
  set_at timestamptz not null default now()
);
-- One row a day: the most people who were at work at the same moment, and what the files took up.
create table use_days (
  workspace_id uuid not null references workspaces(id),
  day date not null,
  people integer not null default 0 check (people>=0),
  stored_bytes bigint check (stored_bytes>=0),
  primary key (workspace_id,day)
);
do $$ declare item text; begin
  foreach item in array array['workspace_limits','use_days'] loop
    execute format('alter table %I enable row level security',item);
    execute format('alter table %I force row level security',item);
    execute format('create policy operator_read on %I for select to crm_operator_reader using (true)',item);
    execute format('grant select on %I to crm_operator_reader',item);
  end loop;
end $$;
create policy workspace_scope on use_days to crm_runtime using (workspace_id::text=current_setting('crm.workspace',true))
  with check (workspace_id::text=current_setting('crm.workspace',true));
grant select,insert,update on use_days to crm_runtime;
create policy workspace_scope on workspace_limits for select to crm_runtime
  using (workspace_id::text=current_setting('crm.workspace',true));
create policy operator_adds on workspace_limits for insert to crm_runtime
  with check (workspace_id::text=current_setting('crm.workspace',true) and acting_operator());
create policy operator_changes on workspace_limits for update to crm_runtime
  using (workspace_id::text=current_setting('crm.workspace',true) and acting_operator());
grant select,insert,update on workspace_limits to crm_runtime;

-- The operator can prepare a business before anyone works in it. Its first admin then comes in by a link from the
-- operator, and by nothing else that the operator could make.
alter table invitations
  alter column issuer drop not null,
  add column operator_id text,
  drop constraint invitations_role_check,
  add constraint invitations_role_check check (role in ('manager','agent','finance','owner')),
  add constraint invitations_from check (num_nonnulls(issuer,operator_id)=1),
  add constraint invitations_first_admin check ((role='owner')=(operator_id is not null));
create policy operator_invites on invitations as restrictive for insert to crm_runtime with check (operator_id is null
  or (acting_operator() and operator_id=current_setting('crm.actor',true)
    and not exists (select 1 from memberships m where m.workspace_id=invitations.workspace_id and m.revoked_at is null)));

grant select (operator_id) on invitations to crm_directory_reader;
-- An invitation counts while whoever sent it may still send one. The operator's counts until somebody works there.
create function invitation_stands(workspace uuid,sender text,service text) returns boolean
  language sql stable set search_path=pg_catalog,public,pg_temp as $$
    select case when service is null then exists (select 1 from public.memberships m
        where m.workspace_id=workspace and m.user_id=sender and m.role='owner' and m.revoked_at is null)
      else public.is_operator(service) and not exists (select 1 from public.memberships m
        where m.workspace_id=workspace and m.revoked_at is null) end
  $$;
grant execute on function invitation_stands(uuid,text,text) to crm_runtime,crm_directory_reader;
create or replace function open_invitations(address text) returns table (workspace_id uuid,id uuid,business text,role text)
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    select i.workspace_id,i.id,w.name,i.role from public.invitations i
      join public.workspaces w on w.id=i.workspace_id
    where lower(i.email)=lower(address) and i.used_at is null and i.revoked_at is null and i.expires_at>now()
      and public.invitation_stands(i.workspace_id,i.issuer,i.operator_id)
    order by w.name,i.id limit 20
  $$;
create or replace function invitation_link(token_digest text) returns table (email text,business text,role text)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select i.email,w.name,i.role from public.invitations i
      join public.workspaces w on w.id=i.workspace_id
    where i.digest=token_digest and i.used_at is null and i.revoked_at is null and i.expires_at>now()
      and public.invitation_stands(i.workspace_id,i.issuer,i.operator_id)
  $$;

select let_eraser_in();
