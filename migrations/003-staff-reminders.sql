alter table tasks add column notified_at timestamptz;

create table reminder_jobs (
  workspace_id uuid not null,
  task_id uuid not null,
  due_at timestamptz not null,
  primary key (workspace_id,task_id),
  foreign key (workspace_id,task_id) references tasks(workspace_id,id)
);
create index reminder_jobs_due on reminder_jobs(due_at,workspace_id,task_id);
alter table reminder_jobs enable row level security;
alter table reminder_jobs force row level security;
create policy workspace_scope on reminder_jobs to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select, insert, update, delete on reminder_jobs to crm_runtime;

do $$ begin
  if not exists (select 1 from pg_roles where rolname='crm_schedule_reader') then
    create role crm_schedule_reader nologin noinherit nobypassrls;
  end if;
end $$;
grant usage on schema public to crm_schedule_reader;
grant select on reminder_jobs to crm_schedule_reader;
create policy dispatch_read on reminder_jobs for select to crm_schedule_reader using (true);

create function due_staff_reminders() returns table (workspace_id uuid,task_id uuid)
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    select j.workspace_id,j.task_id from (
      select r.workspace_id,r.task_id,r.due_at,
        row_number() over (partition by r.workspace_id order by r.due_at,r.task_id) lane_position
      from public.reminder_jobs r where r.due_at <= now()
    ) j order by j.lane_position,j.due_at,j.workspace_id,j.task_id limit 64
  $$;
alter function due_staff_reminders() owner to crm_schedule_reader;
revoke execute on function due_staff_reminders() from public;
grant execute on function due_staff_reminders() to crm_runtime;

create function sync_staff_reminder() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  if new.status <> 'scheduled' then
    delete from public.reminder_jobs where (workspace_id,task_id) = (new.workspace_id,new.id);
  elsif tg_op='INSERT' or (old.due_at,old.owner_id,old.status) is distinct from (new.due_at,new.owner_id,new.status) then
    insert into public.reminder_jobs (workspace_id,task_id,due_at) values (new.workspace_id,new.id,new.due_at)
      on conflict (workspace_id,task_id) do update set due_at=excluded.due_at;
    if new.notified_at is not null then
      update public.tasks set notified_at=null where (workspace_id,id) = (new.workspace_id,new.id);
    end if;
  end if;
  return null;
end $$;
create trigger staff_reminder_changed after insert or update of status,due_at,owner_id on tasks
  for each row execute function sync_staff_reminder();

insert into reminder_jobs (workspace_id,task_id,due_at)
  select workspace_id,id,due_at from tasks where status='scheduled';
