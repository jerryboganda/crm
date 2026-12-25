-- Whoever is removed from a business is signed out on every device in the same step, so nothing can be left half done.
-- Someone who also works elsewhere signs in again there.
do $$ begin
  if not exists (select 1 from pg_roles where rolname='crm_session_closer') then
    create role crm_session_closer nologin noinherit nobypassrls;
  end if;
end $$;
grant usage on schema public to crm_session_closer;
grant select ("userId"),delete on session to crm_session_closer;

create function end_sessions() returns trigger
  language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  delete from public.session where "userId"=new.user_id;
  return null;
end $$;
alter function end_sessions() owner to crm_session_closer;
revoke execute on function end_sessions() from public;
create trigger end_sessions after insert or update of revoked_at on memberships
  for each row when (new.revoked_at is not null) execute function end_sessions();
