-- Staff count on a reminder by date and on an agreed follow-up to have gone. When the channel refuses one, however late
-- the answer comes, a job leaves a task for a person. A message that was held back has left this state before.
create function follow_undelivered() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  insert into public.jobs (workspace_id,kind,subject)
    select o.workspace_id,'outreach.undelivered',o.id::text from public.outreach o
      where o.workspace_id=new.workspace_id and o.id=new.outreach_id and o.message_id=new.id
        and o.workflow in ('rule','agreed') and o.state='sent'
    on conflict (workspace_id,kind,subject) do nothing;
  return null;
end $$;
create trigger promise_undelivered after update of state on messages for each row
  when (new.state='failed' and old.state is distinct from 'failed' and new.outreach_id is not null)
  execute function follow_undelivered();
