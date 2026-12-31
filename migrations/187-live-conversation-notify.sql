-- Carries who lost a chat and whether it had already been visible as unassigned, so unaffected staff do not refetch.
-- Brand-new chats inserted and auto-assigned in the same transaction were never visible unassigned to anyone else.
create or replace function announce_conversation() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  perform pg_notify('crm_live',json_build_object(
    'w',new.workspace_id,
    'k','conversation',
    'c',new.id,
    'f',old.assignee,
    'q',(old.assignee is null and old.xmin::text <> pg_current_xact_id()::text)
      or old.team_id is distinct from new.team_id
  )::text);
  return null;
end $$;
drop trigger if exists live_conversation on conversations;
create trigger live_conversation after update of assignee,team_id on conversations
  for each row execute function announce_conversation();
