alter table invitations
  add column id uuid not null default gen_random_uuid(),
  add column revoked_at timestamptz,
  add column sent_at timestamptz;
-- Row security would hide every row from this repair when the owner is not a superuser.
alter table invitations no force row level security;
update invitations i set revoked_at=now() where used_at is null and exists (
  select 1 from invitations n where n.workspace_id=i.workspace_id and lower(n.email)=lower(i.email) and n.used_at is null
    and (n.expires_at,n.digest)>(i.expires_at,i.digest));
alter table invitations force row level security;
create unique index invitations_id on invitations(workspace_id,id);
create unique index invitations_open on invitations(workspace_id,lower(email)) where used_at is null and revoked_at is null;
create index invitations_for_email on invitations(lower(email)) where used_at is null and revoked_at is null;

alter table workspaces
  add column pipeline text check (pipeline in ('general','education','retail')),
  add column setup_skipped text[] not null default '{}'
    check (setup_skipped <@ array['catalogue','pipeline','channel','team','reply']),
  add column setup_finished_at timestamptz;
alter table workspaces no force row level security;
update workspaces set setup_finished_at=now(),
  pipeline=case completion_stage when 'Active' then 'education' else 'general' end;
alter table workspaces force row level security;
grant update (pipeline,completion_stage,setup_skipped,setup_finished_at) on workspaces to crm_runtime;

do $$ begin
  if not exists (select 1 from pg_roles where rolname='crm_directory_reader') then
    create role crm_directory_reader nologin noinherit nobypassrls;
  end if;
end $$;
grant usage on schema public to crm_directory_reader;
grant select (workspace_id,id,email,role,issuer,expires_at,used_at,revoked_at) on invitations to crm_directory_reader;
grant select (workspace_id,user_id,role,revoked_at) on memberships to crm_directory_reader;
grant select (id,name) on workspaces to crm_directory_reader;
create policy directory_read on invitations for select to crm_directory_reader using (true);
create policy directory_read on memberships for select to crm_directory_reader using (true);
create policy directory_read on workspaces for select to crm_directory_reader using (true);

-- The caller passes an address the person has already proved is theirs.
create function open_invitations(address text) returns table (workspace_id uuid,id uuid,business text,role text)
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    select i.workspace_id,i.id,w.name,i.role from public.invitations i
      join public.workspaces w on w.id=i.workspace_id
      join public.memberships m on (m.workspace_id,m.user_id)=(i.workspace_id,i.issuer)
    where lower(i.email)=lower(address) and i.used_at is null and i.revoked_at is null and i.expires_at>now()
      and m.role='owner' and m.revoked_at is null
    order by w.name,i.id limit 20
  $$;
alter function open_invitations(text) owner to crm_directory_reader;
revoke execute on function open_invitations(text) from public;
grant execute on function open_invitations(text) to crm_runtime,crm_identity;
