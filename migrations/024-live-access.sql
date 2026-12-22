-- A screen that is already open has to notice when its reader loses access, not at its next poll.
create function announce_access() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  perform pg_notify('crm_live',json_build_object('w',new.workspace_id,'k','access','u',to_jsonb(new)->>tg_argv[0])::text);
  return null;
end $$;
create trigger live_member after update of role,revoked_at on memberships
  for each row when ((old.role,old.revoked_at) is distinct from (new.role,new.revoked_at))
  execute function announce_access('user_id');
create trigger live_support after update of ended_at on support_grants
  for each row when (old.ended_at is distinct from new.ended_at) execute function announce_access('operator_id');
