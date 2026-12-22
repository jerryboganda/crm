create table contacts (
  workspace_id uuid not null references workspaces(id),
  id uuid not null,
  name text not null check (char_length(name) between 1 and 200),
  created_at timestamptz not null default now(),
  primary key (workspace_id,id)
);
create table contact_identities (
  workspace_id uuid not null,
  id uuid not null,
  contact_id uuid not null,
  kind text not null check (kind in ('phone','email')),
  value text not null check (char_length(value) between 3 and 254),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (workspace_id,id),
  unique (workspace_id,contact_id,kind,value),
  foreign key (workspace_id,contact_id) references contacts(workspace_id,id)
);
-- Families and shops share phones, so a value may belong to several contacts.
create index contact_identities_value on contact_identities(workspace_id,kind,value);

create table teams (
  workspace_id uuid not null references workspaces(id),
  id uuid not null,
  name text not null check (char_length(name) between 1 and 140),
  archived_at timestamptz,
  primary key (workspace_id,id)
);
create unique index teams_active_name on teams(workspace_id,lower(name)) where archived_at is null;
create table team_members (
  workspace_id uuid not null,
  team_id uuid not null,
  user_id text not null,
  primary key (workspace_id,team_id,user_id),
  foreign key (workspace_id,team_id) references teams(workspace_id,id),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id)
);
alter table memberships add column scope text not null default 'workspace' check (scope in ('workspace','teams'));

create table saved_views (
  workspace_id uuid not null,
  id uuid not null,
  owner_id text not null,
  name text not null check (char_length(name) between 1 and 80),
  filters jsonb not null,
  shared boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (workspace_id,id),
  foreign key (workspace_id,owner_id) references memberships(workspace_id,user_id)
);

do $$ declare relation text; begin
  foreach relation in array array['contacts','contact_identities','teams','team_members','saved_views'] loop
    execute format('alter table %I enable row level security', relation);
    execute format('alter table %I force row level security', relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text = current_setting(''crm.workspace'',true))', relation);
    execute format('grant select,insert on %I to crm_runtime', relation);
  end loop;
end $$;
grant update on contacts, contact_identities, teams to crm_runtime;
grant delete on team_members, saved_views to crm_runtime;

alter table conversations
  add column contact_id uuid,
  add column team_id uuid,
  add column last_message_at timestamptz,
  add column first_reply_at timestamptz,
  add column waiting_since timestamptz;

-- A non-superuser owner is also subject to forced row security, which would hide every row from the backfill.
alter table conversations no force row level security;
alter table messages no force row level security;
alter table contacts no force row level security;
alter table contact_identities no force row level security;

update conversations set contact_id=gen_random_uuid();
insert into contacts (workspace_id,id,name,created_at)
  select workspace_id,contact_id,left(coalesce(nullif(btrim(name),''),'Unknown'),200),created_at from conversations;
insert into contact_identities (workspace_id,id,contact_id,kind,value)
  select workspace_id,gen_random_uuid(),contact_id,'phone',phone from conversations
  where char_length(phone) between 3 and 254;
update conversations c set
  last_message_at=(select max(created_at) from messages m
    where (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id) and direction<>'note'),
  first_reply_at=(select min(created_at) from messages m
    where (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id) and direction='outgoing'),
  waiting_since=(select min(created_at) from messages m
    where (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id) and direction='incoming'
    and created_at>coalesce((select max(created_at) from messages o
      where (o.workspace_id,o.conversation_id)=(c.workspace_id,c.id) and o.direction='outgoing'),'-infinity'));

alter table conversations force row level security;
alter table messages force row level security;
alter table contacts force row level security;
alter table contact_identities force row level security;

alter table conversations
  alter column contact_id set not null,
  drop column name,
  drop column phone,
  add foreign key (workspace_id,contact_id) references contacts(workspace_id,id),
  add foreign key (workspace_id,team_id) references teams(workspace_id,id);
create index conversations_contact on conversations(workspace_id,contact_id);
create index conversations_recent on conversations(workspace_id,(coalesce(last_message_at,created_at)) desc,id);
create index conversations_waiting on conversations(workspace_id,waiting_since,id) where waiting_since is not null;
create index messages_replies on messages(workspace_id,conversation_id,created_at desc) where direction='outgoing';
create index opportunities_by_conversation on opportunities(workspace_id,conversation_id);
create index opportunities_awaiting on opportunities(workspace_id,id) where stage='Awaiting payment';
create index quotes_by_opportunity on quotes(workspace_id,opportunity_id);

create function sync_conversation_activity() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  -- The lock comes first so the update below sees messages committed while waiting.
  perform 1 from public.conversations
    where (workspace_id,id)=(new.workspace_id,new.conversation_id) for no key update;
  update public.conversations c set
    last_message_at=greatest(c.last_message_at,new.created_at),
    first_reply_at=case when new.direction='outgoing' then least(c.first_reply_at,new.created_at) else c.first_reply_at end,
    waiting_since=(select min(m.created_at) from public.messages m
      where (m.workspace_id,m.conversation_id)=(new.workspace_id,new.conversation_id) and m.direction='incoming'
      and m.created_at>coalesce((select max(o.created_at) from public.messages o
        where (o.workspace_id,o.conversation_id)=(new.workspace_id,new.conversation_id) and o.direction='outgoing'),'-infinity'))
    where (c.workspace_id,c.id)=(new.workspace_id,new.conversation_id);
  return null;
end $$;
create trigger conversation_activity_changed after insert on messages
  for each row when (new.direction in ('incoming','outgoing')) execute function sync_conversation_activity();
