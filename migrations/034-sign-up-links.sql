-- Lets people in by a link that someone hands over, for a service without a mail account.
alter table owner_approvals
  add column link_digest text unique check (link_digest ~ '^[0-9a-f]{64}$'),
  add column claimed_by text;

create table password_links (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references "user"(id) on delete cascade,
  made_by text not null,
  reason text not null check (char_length(reason) between 1 and 500),
  created_at timestamptz not null default now()
);
grant select,insert on password_links to crm_identity;

create function approve_owner(address text,digest text) returns uuid
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    insert into public.owner_approvals (email,approved_by,link_digest)
    select lower(address),current_setting('crm.actor',true),digest where public.acting_operator()
    on conflict (email) where used_at is null and revoked_at is null
    do update set created_at=now(),approved_by=excluded.approved_by,link_digest=excluded.link_digest,claimed_by=null
    returning id
  $$;
create function owner_link(digest text) returns text
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select email from public.owner_approvals where link_digest=digest
      and used_at is null and revoked_at is null and created_at>now()-interval '14 days'
  $$;
create function claim_owner_link(digest text,person text,address text) returns boolean
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    with claimed as (update public.owner_approvals set claimed_by=person where link_digest=digest and email=lower(address)
      and used_at is null and revoked_at is null and created_at>now()-interval '14 days'
      and (claimed_by is null or claimed_by=person) returning 1)
    select exists (select 1 from claimed)
  $$;
create function owner_claimed(person text) returns boolean
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select exists (select 1 from public.owner_approvals where claimed_by=person
      and used_at is null and revoked_at is null and created_at>now()-interval '14 days')
  $$;
create function use_owner_claim(person text) returns boolean
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    with used as (update public.owner_approvals set used_at=now() where claimed_by=person
      and used_at is null and revoked_at is null and created_at>now()-interval '14 days' returning 1)
    select exists (select 1 from used)
  $$;
do $$ declare signature text; begin
  foreach signature in array array['approve_owner(text,text)','owner_link(text)','claim_owner_link(text,text,text)',
    'owner_claimed(text)','use_owner_claim(text)'] loop
    execute format('alter function %s owner to crm_operator_reader',signature);
    execute format('revoke execute on function %s from public',signature);
    execute format('grant execute on function %s to crm_runtime',signature);
  end loop;
end $$;
grant execute on function owner_link(text) to crm_identity;

grant select (digest) on invitations to crm_directory_reader;
create function invitation_link(token_digest text) returns table (email text,business text,role text)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select i.email,w.name,i.role from public.invitations i
      join public.workspaces w on w.id=i.workspace_id
      join public.memberships m on (m.workspace_id,m.user_id)=(i.workspace_id,i.issuer)
    where i.digest=token_digest and i.used_at is null and i.revoked_at is null and i.expires_at>now()
      and m.role='owner' and m.revoked_at is null
  $$;
-- A new password opens every business of that person, so an owner may give one only to someone who works nowhere else.
create function works_elsewhere(person text,workspace uuid) returns boolean
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select public.is_operator(person) or exists (select 1 from public.memberships
      where user_id=person and workspace_id<>workspace and revoked_at is null)
  $$;
alter function invitation_link(text) owner to crm_directory_reader;
alter function works_elsewhere(text,uuid) owner to crm_directory_reader;
revoke execute on function invitation_link(text),works_elsewhere(text,uuid) from public;
grant execute on function invitation_link(text) to crm_identity;
grant execute on function works_elsewhere(text,uuid) to crm_runtime;
