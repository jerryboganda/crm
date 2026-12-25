-- Phones and browsers that a person asked to be told on. They belong to an account and not to a business, so only the
-- accounts login reads them. Whoever holds the address and its keys can write to that screen, so both are sealed.
create table push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references "user"(id) on delete cascade,
  -- The sign-in that last used it. Ending that sign-in ends the device.
  session_id text not null,
  endpoint_digest text not null unique check (endpoint_digest ~ '^[0-9a-f]{64}$'),
  sealed text not null,
  label text not null check (char_length(label) between 1 and 60),
  locale text not null check (locale in ('en','ar')),
  -- Set at a client's own address, where no other business may show.
  place uuid references workspaces(id) on delete cascade,
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index push_devices_person on push_devices(user_id,created_at);
create index push_devices_session on push_devices(session_id);
create index push_devices_place on push_devices(place) where place is not null;
grant select,insert,update,delete on push_devices to crm_identity;

create table push_choices (
  user_id text primary key references "user"(id) on delete cascade,
  -- Groups of notices that stay inside the app.
  muted text[] not null default '{}' check (cardinality(muted)<=20),
  quiet_from text check (quiet_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  quiet_until text check (quiet_until ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  time_zone text check (char_length(time_zone) between 1 and 64),
  check (num_nulls(quiet_from,quiet_until,time_zone) in (0,3))
);
grant select,insert,update on push_choices to crm_identity;

-- Signing out ends one device. A new password or a lost place in a business ends them all. A sign-in that merely ran out
-- ends nothing, because the same person comes back the next morning.
grant select (user_id,session_id),delete on push_devices to crm_session_closer;
create function end_devices() returns trigger
  language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if tg_table_name='session' then
    delete from public.push_devices where session_id=old.id;
  elsif tg_table_name='account' then
    delete from public.push_devices where user_id=new."userId";
  else
    delete from public.push_devices where user_id=new.user_id;
  end if;
  return null;
end $$;
alter function end_devices() owner to crm_session_closer;
revoke execute on function end_devices() from public;
create trigger end_devices after delete on session
  for each row when (old."expiresAt">now()) execute function end_devices();
create trigger end_devices after update of password on account
  for each row when (new.password is distinct from old.password) execute function end_devices();
create trigger end_devices after insert or update of revoked_at on memberships
  for each row when (new.revoked_at is not null) execute function end_devices();

-- Which devices to tell, by number only. A person is told about a business they work in, and an operator about any, but
-- never at another client's own address. A phone nobody opened for a fortnight is left alone.
grant select (id,user_id,place,seen_at) on push_devices to crm_directory_reader;
create function push_targets(people text[]) returns table (device uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select d.id from public.push_devices d
      cross join (select nullif(current_setting('crm.workspace',true),'')::uuid id) here
    where d.user_id=any(people) and d.seen_at>now()-interval '14 days'
      and ((d.place is null and public.is_operator(d.user_id))
        or (coalesce(d.place,here.id)=here.id and exists (select 1 from public.memberships m
          where m.workspace_id=here.id and m.user_id=d.user_id and m.revoked_at is null)))
  $$;
alter function push_targets(text[]) owner to crm_directory_reader;
revoke execute on function push_targets(text[]) from public;
grant execute on function push_targets(text[]) to crm_runtime;

-- Every notice goes to the phones of the person it is for, whoever wrote it and whatever kind it is. The job names a device
-- and a chat, so a second notice about the same chat takes the place of the first. Two seconds let a burst settle.
create function queue_push() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  insert into public.jobs (workspace_id,kind,subject,run_at)
    select new.workspace_id,'push.send',device||' '||new.conversation_id,now()+interval '2 seconds'
    from public.push_targets(array[new.user_id])
    on conflict (workspace_id,kind,subject) do update
      set run_at=excluded.run_at,attempts=0,failed_at=null,last_error=null,id=gen_random_uuid();
  return null;
end $$;
create trigger queue_push after insert on notifications for each row execute function queue_push();

-- The app keeps the list of kinds in one place, `src/notice-kinds.ts`. The database only asks for a plain word.
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind ~ '^[a-z][a-z-]{1,30}$');
-- These two say how a chat stands now, so the newest takes the place of the one before it.
create unique index notifications_standing on notifications(workspace_id,user_id,conversation_id,kind)
  where kind in ('message','task');
create index notifications_unread on notifications(workspace_id,user_id,created_at desc) where read_at is null;
grant delete on notifications to crm_runtime;

-- Off until an owner says that a customer's name and words may show on a locked phone.
alter table workspaces add column names_in_notices boolean not null default false;
grant update (names_in_notices) on workspaces to crm_runtime;
