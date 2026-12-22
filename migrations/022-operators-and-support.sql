create table operators (
  user_id text primary key references "user"(id) on delete cascade,
  added_at timestamptz not null default now()
);
create table owner_approvals (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email=lower(email) and char_length(email)<=254),
  approved_by text not null,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  revoked_at timestamptz
);
create unique index owner_approvals_open on owner_approvals(email) where used_at is null and revoked_at is null;
create table worker_beats (name text primary key, beat_at timestamptz not null);
grant select,insert,update on worker_beats to crm_runtime;

create table support_grants (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  operator_id text not null,
  operator_name text not null,
  reason text not null check (char_length(reason) between 10 and 500),
  hours integer not null check (hours between 1 and 24),
  requested_at timestamptz not null default now(),
  decided_by text,
  approved_at timestamptz,
  declined_at timestamptz,
  expires_at timestamptz,
  ended_at timestamptz,
  primary key (workspace_id,id),
  check (num_nonnulls(approved_at,declined_at)<=1),
  check ((approved_at is null)=(expires_at is null))
);
create unique index support_grants_open on support_grants(workspace_id,operator_id)
  where declined_at is null and ended_at is null;
create index support_grants_operator on support_grants(operator_id);
alter table support_grants enable row level security;
alter table support_grants force row level security;
create policy workspace_scope on support_grants to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
create policy own_grants on support_grants for select to crm_runtime
  using (operator_id = current_setting('crm.actor',true));
grant select,insert on support_grants to crm_runtime;
grant update (decided_by,approved_at,declined_at,expires_at,ended_at) on support_grants to crm_runtime;

create policy support_scope on workspaces for select to crm_runtime using (exists (
  select 1 from support_grants g where g.workspace_id=workspaces.id and g.operator_id=current_setting('crm.actor',true)
    and g.approved_at is not null and g.ended_at is null and g.expires_at>now()));

create table authenticator_resets (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references "user"(id) on delete cascade,
  requested_by text not null,
  reason text not null check (char_length(reason) between 10 and 500),
  cancel_digest text not null unique,
  created_at timestamptz not null default now(),
  run_at timestamptz not null,
  cancelled_at timestamptz,
  done_at timestamptz
);
create unique index authenticator_resets_open on authenticator_resets(user_id)
  where cancelled_at is null and done_at is null;
grant select,insert,update on authenticator_resets to crm_identity;

-- This role sees counts and job states. It has no right to names, messages, contact details or files.
do $$ begin
  if not exists (select 1 from pg_roles where rolname='crm_operator_reader') then
    create role crm_operator_reader nologin noinherit nobypassrls;
  end if;
end $$;
grant usage on schema public to crm_operator_reader;
grant select on operators,worker_beats to crm_operator_reader;
grant select,insert,update on owner_approvals to crm_operator_reader;
grant select (id,name,created_at,setup_finished_at) on workspaces to crm_operator_reader;
grant select (workspace_id,revoked_at) on memberships to crm_operator_reader;
grant select (workspace_id,id,created_at,last_message_at) on conversations to crm_operator_reader;
grant select (workspace_id,kind,status) on integrations to crm_operator_reader;
grant select (workspace_id,trial_ends_at) on workspace_billing to crm_operator_reader;
grant select (workspace_id,id,kind,run_at,attempts,failed_at,last_error) on jobs to crm_operator_reader;
do $$ declare relation text; begin
  foreach relation in array array['workspaces','memberships','conversations','integrations','workspace_billing','jobs'] loop
    execute format('create policy operator_read on %I for select to crm_operator_reader using (true)', relation);
  end loop;
end $$;

create function is_operator(person text) returns boolean
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select exists (select 1 from public.operators where user_id=person)
  $$;
create function acting_operator() returns boolean
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select exists (select 1 from public.operators where user_id=current_setting('crm.actor',true))
  $$;

create function operator_workspaces() returns table (
    id uuid,name text,created_at timestamptz,ready boolean,staff integer,conversations integer,active_week integer,
    last_activity timestamptz,waiting_jobs integer,failed_jobs integer,messaging boolean,commerce boolean,trial_ends_at timestamptz)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.id,w.name,w.created_at,w.setup_finished_at is not null,
      (select count(*)::int from public.memberships m where m.workspace_id=w.id and m.revoked_at is null),
      c.total,c.week,c.latest,j.waiting,j.failed,
      exists (select 1 from public.integrations i where i.workspace_id=w.id and i.kind='chatwoot' and i.status='active'),
      exists (select 1 from public.integrations i where i.workspace_id=w.id and i.kind='commerce' and i.status='active'),
      b.trial_ends_at
    from public.workspaces w
      left join public.workspace_billing b on b.workspace_id=w.id
      cross join lateral (select count(*)::int total,
          count(*) filter (where coalesce(last_message_at,created_at)>now()-interval '7 days')::int week,
          max(coalesce(last_message_at,created_at)) latest
        from public.conversations where workspace_id=w.id) c
      cross join lateral (select count(*) filter (where failed_at is null)::int waiting,
          count(failed_at)::int failed from public.jobs where workspace_id=w.id) j
    where public.acting_operator()
    order by j.failed desc,c.latest desc nulls last,w.id limit 500
  $$;
create function operator_failed_jobs() returns table (
    workspace_id uuid,id uuid,business text,kind text,attempts integer,failed_at timestamptz,last_error text)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select j.workspace_id,j.id,w.name,j.kind,j.attempts,j.failed_at,j.last_error
    from public.jobs j join public.workspaces w on w.id=j.workspace_id
    where public.acting_operator() and j.failed_at is not null order by j.failed_at desc,j.id limit 100
  $$;
create function operator_health() returns table (
    checked_at timestamptz,worker_at timestamptz,overdue_jobs integer,oldest_overdue timestamptz)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select now(),(select max(beat_at) from public.worker_beats),count(*)::int,min(run_at)
    from public.jobs where failed_at is null and run_at<now()-interval '1 minute'
    having public.acting_operator()
  $$;

create function owner_approved(address text) returns boolean
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select exists (select 1 from public.owner_approvals where email=lower(address)
      and used_at is null and revoked_at is null and created_at>now()-interval '14 days')
  $$;
create function use_owner_approval(address text) returns boolean
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    with used as (update public.owner_approvals set used_at=now() where email=lower(address)
      and used_at is null and revoked_at is null and created_at>now()-interval '14 days' returning 1)
    select exists (select 1 from used)
  $$;
create function approve_owner(address text) returns uuid
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    insert into public.owner_approvals (email,approved_by)
    select lower(address),current_setting('crm.actor',true) where public.acting_operator()
    on conflict (email) where used_at is null and revoked_at is null
    do update set created_at=now(),approved_by=excluded.approved_by returning id
  $$;
create function withdraw_owner(approval uuid) returns boolean
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    with gone as (update public.owner_approvals set revoked_at=now()
      where id=approval and used_at is null and revoked_at is null and public.acting_operator() returning 1)
    select exists (select 1 from gone)
  $$;
create function approved_owners() returns table (id uuid,email text,expires_at timestamptz)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select a.id,a.email,a.created_at+interval '14 days' from public.owner_approvals a
    where public.acting_operator() and a.used_at is null and a.revoked_at is null
    order by a.created_at desc,a.id limit 100
  $$;

do $$ declare signature text; begin
  foreach signature in array array['is_operator(text)','acting_operator()','operator_workspaces()','operator_failed_jobs()',
    'operator_health()','owner_approved(text)','use_owner_approval(text)','approve_owner(text)','withdraw_owner(uuid)',
    'approved_owners()'] loop
    execute format('alter function %s owner to crm_operator_reader',signature);
    execute format('revoke execute on function %s from public',signature);
    execute format('grant execute on function %s to crm_runtime',signature);
  end loop;
end $$;
grant execute on function is_operator(text),owner_approved(text) to crm_identity;

-- Lets an owner reset only someone whose privileges end at that owner's own business.
grant execute on function is_operator(text) to crm_directory_reader;
create function privileged_elsewhere(person text,workspace uuid) returns boolean
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select public.is_operator(person) or exists (select 1 from public.memberships
      where user_id=person and workspace_id<>workspace and role in ('owner','manager') and revoked_at is null)
  $$;
alter function privileged_elsewhere(text,uuid) owner to crm_directory_reader;
revoke execute on function privileged_elsewhere(text,uuid) from public;
grant execute on function privileged_elsewhere(text,uuid) to crm_runtime;
