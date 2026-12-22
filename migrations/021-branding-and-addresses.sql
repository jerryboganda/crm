alter table workspaces
  add column accent text check (accent ~ '^#[0-9a-f]{6}$'),
  add column sender_name text check (length(sender_name) between 1 and 60),
  add column logo_id uuid,
  add column logo_type text check (logo_type in ('image/png','image/jpeg','image/webp')),
  add column logo_bytes integer check (logo_bytes between 1 and 524288),
  add constraint workspaces_logo_whole check (num_nulls(logo_id,logo_type,logo_bytes) in (0,3));
grant update (name,locale,currency,accent,sender_name,logo_id,logo_type,logo_bytes) on workspaces to crm_runtime;

create table workspace_addresses (
  workspace_id uuid not null references workspaces(id),
  kind text not null check (kind in ('platform','custom')),
  host text not null check (host=lower(host) and length(host) between 4 and 253),
  token text not null,
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  verified_at timestamptz,
  -- When the ownership record disappeared. The address is released after a week without it.
  missing_since timestamptz,
  taken boolean not null default false,
  -- The first visit proves the address reaches this app, and only then do emails link to it.
  seen_at timestamptz,
  primary key (workspace_id,kind)
);
create unique index workspace_addresses_host on workspace_addresses(host) where verified_at is not null;
alter table workspace_addresses enable row level security;
alter table workspace_addresses force row level security;
create policy workspace_scope on workspace_addresses to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select,insert,delete on workspace_addresses to crm_runtime;
grant update (checked_at,verified_at,missing_since,taken) on workspace_addresses to crm_runtime;

grant select (locale,accent,logo_id,logo_type,logo_bytes) on workspaces to crm_directory_reader;
grant select (workspace_id,host,verified_at,seen_at), update (seen_at) on workspace_addresses to crm_directory_reader;
create policy directory_read on workspace_addresses for select to crm_directory_reader using (true);
create policy directory_seen on workspace_addresses for update to crm_directory_reader using (true) with check (true);

-- What a stranger may learn from a client's own address: its name and its look.
create function workspace_at(address text) returns table (id uuid,name text,locale text,accent text,logo_id uuid)
  language sql volatile security definer set search_path=pg_catalog,public,pg_temp as $$
    with seen as (update public.workspace_addresses a set seen_at=now()
      where a.host=address and a.verified_at is not null and a.seen_at is null returning 1)
    select w.id,w.name,w.locale,w.accent,w.logo_id from public.workspace_addresses a
      join public.workspaces w on w.id=a.workspace_id where a.host=address and a.verified_at is not null
  $$;
create function workspace_logo(workspace uuid,logo uuid) returns table (logo_type text,logo_bytes integer)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.logo_type,w.logo_bytes from public.workspaces w where w.id=workspace and w.logo_id=logo
  $$;
alter function workspace_at(text) owner to crm_directory_reader;
alter function workspace_logo(uuid,uuid) owner to crm_directory_reader;
revoke execute on function workspace_at(text),workspace_logo(uuid,uuid) from public;
grant execute on function workspace_at(text),workspace_logo(uuid,uuid) to crm_runtime;
