create table jobs (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  kind text not null check (char_length(kind) between 1 and 60),
  subject text not null check (char_length(subject) between 1 and 200),
  run_at timestamptz not null default now(),
  attempts integer not null default 0,
  failed_at timestamptz,
  last_error text check (char_length(last_error) <= 200),
  created_at timestamptz not null default now(),
  primary key (workspace_id,id),
  unique (workspace_id,kind,subject)
);
create index jobs_due on jobs(run_at,workspace_id,id) where failed_at is null;
alter table jobs enable row level security;
alter table jobs force row level security;
create policy workspace_scope on jobs to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select,insert,update,delete on jobs to crm_runtime;

grant select on jobs to crm_schedule_reader;
create policy dispatch_read on jobs for select to crm_schedule_reader using (true);

-- Lanes give every workspace a turn before a busy one gets a second.
create function due_jobs(kinds text[],batch integer) returns table (workspace_id uuid,id uuid)
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    select j.workspace_id,j.id from (
      select r.workspace_id,r.id,r.run_at,
        row_number() over (partition by r.workspace_id order by r.run_at,r.id) lane_position
      from public.jobs r where r.run_at<=now() and r.failed_at is null and r.kind=any(kinds)
    ) j order by j.lane_position,j.run_at,j.workspace_id,j.id limit least(batch,64)
  $$;
alter function due_jobs(text[],integer) owner to crm_schedule_reader;
revoke execute on function due_jobs(text[],integer) from public;
grant execute on function due_jobs(text[],integer) to crm_runtime;
