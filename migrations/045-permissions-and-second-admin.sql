-- What a member may do beside answering customers. The owner may do all of it, so an owner's list is never read.
-- A deputy has the owner's rights, except closing the business and handing it over.
alter table memberships
  add column permissions text[] not null default '{}'
    check (permissions <@ array['verify_payments','change_targets','export_data']::text[]),
  add column deputy boolean not null default false,
  add constraint memberships_deputy check (not deputy or role='owner');

-- Managers and finance could verify payments and take data out until now, so they still can. Nobody could set targets.
alter table memberships no force row level security;
update memberships set permissions=array['verify_payments','export_data'] where role in ('manager','finance');
alter table memberships force row level security;

-- A screen that is open has to notice every change of what its reader may do, not only the loss of access.
drop trigger live_member on memberships;
create trigger live_member after update of role,scope,permissions,deputy,revoked_at on memberships
  for each row when ((old.role,old.scope,old.permissions,old.deputy,old.revoked_at)
    is distinct from (new.role,new.scope,new.permissions,new.deputy,new.revoked_at))
  execute function announce_access('user_id');

-- Whoever opens a business as its deputy does not own it, so an operator's link is not theirs to ask for.
grant select (deputy) on memberships to crm_directory_reader;
create or replace function businesses_of(person text) returns table (workspace_id uuid,owns boolean,mine boolean)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select m.workspace_id,m.role='owner' and not m.deputy,exists (select 1 from public.memberships o
      where o.workspace_id=m.workspace_id and o.user_id=current_setting('crm.actor',true) and o.role='owner' and o.revoked_at is null)
    from public.memberships m where m.user_id=person and m.revoked_at is null and public.acting_operator()
    order by m.workspace_id
  $$;
