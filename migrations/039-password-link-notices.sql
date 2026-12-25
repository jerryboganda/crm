-- A password link made by an operator opens every business of that person, so each of them is told.
grant execute on function acting_operator() to crm_directory_reader;
create function businesses_of(person text) returns table (workspace_id uuid,owns boolean,mine boolean)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select m.workspace_id,m.role='owner',exists (select 1 from public.memberships o where o.workspace_id=m.workspace_id
      and o.user_id=current_setting('crm.actor',true) and o.role='owner' and o.revoked_at is null)
    from public.memberships m where m.user_id=person and m.revoked_at is null and public.acting_operator()
    order by m.workspace_id
  $$;
alter function businesses_of(text) owner to crm_directory_reader;
revoke execute on function businesses_of(text) from public;
grant execute on function businesses_of(text) to crm_runtime;

-- Every screen asks whether a notice waits, and the log is long.
create index tenant_audit_links on tenant_audit(workspace_id,action,subject)
  where action in ('operator.password_link','access.notice_read');
