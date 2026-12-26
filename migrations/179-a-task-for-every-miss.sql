-- "Left as a task" now always means that there is one. Earlier, some only sent a notice, and those were stopped.
-- A non-superuser owner is also subject to forced row security, which would hide every row from the update.
alter table outreach no force row level security;
update outreach set state='stopped' where state='task' and task_id is null;
alter table outreach force row level security;
alter table outreach add constraint outreach_task_check check (state<>'task' or task_id is not null);

-- Whatever was planned for one customer leaves a task when the channel refuses it. A broadcast shows its own failures,
-- and nobody waits for the answer to a survey.
create or replace function follow_undelivered() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  insert into public.jobs (workspace_id,kind,subject)
    select o.workspace_id,'outreach.undelivered',o.id::text from public.outreach o
      where o.workspace_id=new.workspace_id and o.id=new.outreach_id and o.message_id=new.id
        and o.workflow not in ('survey','broadcast') and o.state='sent'
    on conflict (workspace_id,kind,subject) do nothing;
  return null;
end $$;
