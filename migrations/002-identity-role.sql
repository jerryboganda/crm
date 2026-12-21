do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'crm_identity') then
    create role crm_identity nologin noinherit nobypassrls;
  end if;
end $$;

revoke create on schema public from public;
grant usage on schema public to crm_identity, crm_runtime;
grant select, insert, update on "user" to crm_identity;
grant select, insert, update, delete on session, account, verification to crm_identity;
