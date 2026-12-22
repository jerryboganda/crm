-- One outside address belongs to one business at a time. The index sees every workspace, which no query can.
create unique index integrations_account on integrations(external_id) where kind='chatwoot' and status='active';
-- Webhooks are sent once. This marks how far the catch-up reader has confirmed nothing was lost.
alter table integrations add column caught_up_at timestamptz;
grant update (caught_up_at) on integrations to crm_runtime;

alter table channels
  add column kind text not null default 'test'
    check (kind in ('whatsapp','instagram','messenger','web','email','telegram','sms','test')),
  add column name text check (char_length(name) between 1 and 200),
  add column address text check (char_length(address) between 1 and 300),
  add column asset text check (char_length(asset) between 3 and 320),
  add column team_id uuid,
  add column state text not null default 'connected' check (state in ('connected','attention')),
  add column connected_at timestamptz not null default now(),
  -- The code a business adds to its website. Chatwoot writes it with its own public address.
  add column snippet text check (char_length(snippet) <= 5000),
  add foreign key (workspace_id,team_id) references teams(workspace_id,id);
create unique index channels_asset on channels(asset) where archived_at is null;
grant update (name,address,asset,team_id,state,connected_at,snippet) on channels to crm_runtime;

alter table memberships
  add column away_since timestamptz,
  add column seen_at timestamptz,
  add column languages text[] not null default '{}' check (languages <@ array['en','ar']);
alter table workspaces
  add column auto_assign boolean not null default true,
  add column away_reply jsonb;
grant update (auto_assign,away_reply) on workspaces to crm_runtime;

alter table conversations
  alter column assignee drop not null,
  add column channel_id uuid,
  add column external_id bigint,
  add column person_key text check (char_length(person_key) between 1 and 300),
  add column language text check (language in ('en','ar')),
  add column assigned_at timestamptz,
  add column away_replied_at timestamptz,
  add column imported boolean not null default false,
  add unique (workspace_id,channel_id,external_id),
  add foreign key (workspace_id,channel_id) references channels(workspace_id,id),
  add check (channel_id is not null or external_id is null);
create index conversations_person on conversations(workspace_id,channel_id,person_key) where person_key is not null;
create index conversations_queue on conversations(workspace_id,waiting_since,id) where assignee is null;

create table contact_sources (
  workspace_id uuid not null,
  integration_id uuid not null,
  external_id bigint not null,
  contact_id uuid not null,
  primary key (workspace_id,integration_id,external_id),
  foreign key (workspace_id,integration_id) references integrations(workspace_id,id),
  foreign key (workspace_id,contact_id) references contacts(workspace_id,id)
);

-- `arrival` orders messages by when this app learned of them, which can differ from when they were written.
alter table messages
  add column arrival bigint generated always as identity,
  add column external_id bigint,
  add column source_id text check (char_length(source_id) between 1 and 500),
  add column automated boolean not null default false,
  add column imported boolean not null default false,
  add column sent_from text check (sent_from in ('phone','chatwoot')),
  add column state text check (state in ('queued','sending','sent','delivered','read','failed','unsure')),
  add column failure text check (char_length(failure) <= 40),
  add column attempted_at timestamptz,
  add check (state is null or direction='outgoing'),
  add unique (workspace_id,conversation_id,external_id),
  add unique (workspace_id,conversation_id,source_id);
create index messages_arrival on messages(workspace_id,conversation_id,arrival desc);
create index messages_trouble on messages(workspace_id,conversation_id) where state in ('failed','unsure');
grant update (external_id,source_id,state,failure,attempted_at,imported) on messages to crm_runtime;

-- Status reports can arrive late or twice, so a message only moves forward. A failure stands until a new attempt succeeds.
create function next_state(held text,reported text) returns text language sql immutable set search_path=pg_catalog as $$
  select case
    when reported='failed' then case when held in ('delivered','read') then held else 'failed' end
    when held='failed' then case when reported in ('delivered','read') then reported else held end
    when array_position(array['queued','sending','unsure','sent','delivered','read'],reported)
      > coalesce(array_position(array['queued','sending','unsure','sent','delivered','read'],held),0) then reported
    else held end
$$;

create table message_mentions (
  workspace_id uuid not null,
  message_id uuid not null,
  user_id text not null,
  primary key (workspace_id,message_id,user_id),
  foreign key (workspace_id,message_id) references messages(workspace_id,id),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id)
);

create table notifications (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  user_id text not null,
  kind text not null check (kind in ('mention','assigned','unassigned','failed')),
  conversation_id uuid not null,
  message_id uuid,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  primary key (workspace_id,id),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id),
  foreign key (workspace_id,message_id) references messages(workspace_id,id)
);
create index notifications_for on notifications(workspace_id,user_id,created_at desc,id);
create unique index notifications_open on notifications(workspace_id,user_id,kind,conversation_id)
  where read_at is null and kind in ('assigned','unassigned');

create table conversation_presence (
  workspace_id uuid not null,
  conversation_id uuid not null,
  user_id text not null,
  replying_until timestamptz,
  here_until timestamptz not null,
  primary key (workspace_id,conversation_id,user_id),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id)
);

create table history_imports (
  workspace_id uuid not null,
  id uuid not null,
  channel_id uuid not null,
  requested_by text not null,
  consented_at timestamptz not null default now(),
  state text not null default 'requested' check (state in ('requested','running','done','refused','failed')),
  progress integer not null default 0 check (progress between 0 and 100),
  messages integer not null default 0,
  failure text check (char_length(failure) <= 40),
  -- What proves a delivery came from the provider, encrypted like every other client secret.
  sealed text,
  finished_at timestamptz,
  primary key (workspace_id,id),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id),
  foreign key (workspace_id,requested_by) references memberships(workspace_id,user_id)
);
-- Who looks after each kind of channel, and how far its provider's approval has come.
create table channel_access (
  workspace_id uuid not null references workspaces(id),
  kind text not null check (kind in ('whatsapp','instagram','messenger','web','email','telegram')),
  owner_id text,
  approval text not null default 'none' check (approval in ('none','submitted','approved','refused')),
  test_account text check (char_length(test_account) between 1 and 200),
  updated_at timestamptz not null default now(),
  primary key (workspace_id,kind),
  foreign key (workspace_id,owner_id) references memberships(workspace_id,user_id)
);

create unique index history_imports_open on history_imports(workspace_id,channel_id)
  where state in ('requested','running','done');

do $$ declare relation text; begin
  foreach relation in array array['contact_sources','message_mentions','notifications','conversation_presence','history_imports','channel_access'] loop
    execute format('alter table %I enable row level security', relation);
    execute format('alter table %I force row level security', relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text = current_setting(''crm.workspace'',true))', relation);
    execute format('grant select,insert on %I to crm_runtime', relation);
  end loop;
end $$;
grant update (read_at) on notifications to crm_runtime;
grant update (replying_until,here_until),delete on conversation_presence to crm_runtime;
grant update (state,progress,messages,failure,finished_at,sealed) on history_imports to crm_runtime;
grant update (owner_id,approval,test_account,updated_at) on channel_access to crm_runtime;

alter table attachments
  drop constraint attachments_media_type_check,
  drop constraint attachments_byte_count_check,
  alter column uploaded_by drop not null,
  alter column media_type drop not null,
  alter column byte_count drop not null,
  add column message_id uuid,
  add column external_id bigint,
  add column voice boolean not null default false,
  add column failure text check (char_length(failure) <= 40),
  add check (byte_count between 1 and 16777216),
  add check (ready_at is null or (media_type is not null and byte_count is not null)),
  add unique (workspace_id,message_id,external_id),
  add foreign key (workspace_id,message_id) references messages(workspace_id,id);
create index attachments_by_message on attachments(workspace_id,message_id) where message_id is not null;
grant update (message_id,media_type,byte_count,failure) on attachments to crm_runtime;

-- An automatic reply, an imported message and a reply that never left do not answer the customer.
create or replace function sync_conversation_activity() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare answered timestamptz;
begin
  -- The lock comes first so the update below sees messages committed while waiting.
  perform 1 from public.conversations
    where (workspace_id,id)=(new.workspace_id,new.conversation_id) for no key update;
  select min(created_at) into answered from public.messages m
    where (m.workspace_id,m.conversation_id)=(new.workspace_id,new.conversation_id) and m.direction='outgoing'
      and not m.automated and not m.imported and m.state is distinct from 'failed';
  update public.conversations c set
    last_message_at=greatest(c.last_message_at,new.created_at),
    first_reply_at=answered,
    waiting_since=(select min(m.created_at) from public.messages m
      where (m.workspace_id,m.conversation_id)=(new.workspace_id,new.conversation_id) and m.direction='incoming' and not m.imported
      and m.created_at>coalesce((select max(o.created_at) from public.messages o
        where (o.workspace_id,o.conversation_id)=(new.workspace_id,new.conversation_id) and o.direction='outgoing'
          and not o.automated and not o.imported and o.state is distinct from 'failed'),'-infinity'))
    where (c.workspace_id,c.id)=(new.workspace_id,new.conversation_id);
  return null;
end $$;
create trigger conversation_activity_corrected after update of state,imported on messages
  for each row when ((old.state='failed') is distinct from (new.state='failed') or old.imported<>new.imported) execute function sync_conversation_activity();

create or replace function sync_inbox_escalation() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare waiting timestamptz;
begin
  -- The activity trigger runs first and has already locked the conversation and worked out who is waiting.
  select waiting_since into waiting from public.conversations
    where (workspace_id,id)=(new.workspace_id,new.conversation_id);
  if waiting is null then
    delete from public.inbox_escalations
      where (workspace_id,conversation_id)=(new.workspace_id,new.conversation_id);
  else
    insert into public.inbox_escalations (workspace_id,conversation_id,waiting_since,due_at)
      values (new.workspace_id,new.conversation_id,waiting,waiting)
      on conflict (workspace_id,conversation_id) do update
        set waiting_since=excluded.waiting_since,due_at=excluded.due_at,warned_at=null,escalated_at=null
        where inbox_escalations.waiting_since<>excluded.waiting_since;
  end if;
  return null;
end $$;
create trigger inbox_escalation_corrected after update of state,imported on messages
  for each row when ((old.state='failed') is distinct from (new.state='failed') or old.imported<>new.imported) execute function sync_inbox_escalation();

create function report_undelivered() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  insert into public.notifications (workspace_id,user_id,kind,conversation_id,message_id)
    select new.workspace_id,m.user_id,'failed',new.conversation_id,new.id from public.memberships m
      where (m.workspace_id,m.user_id)=(new.workspace_id,new.actor) and m.revoked_at is null;
  return null;
end $$;
create trigger message_undelivered after update of state on messages
  for each row when (new.state in ('failed','unsure') and old.state is distinct from new.state) execute function report_undelivered();

-- Listeners get names of records, never their contents. Each reader still has to load the record under its own rights.
create function announce_change() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare row jsonb := case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  perform pg_notify('crm_live',json_build_object('w',row->>'workspace_id','k',tg_argv[0],'c',row->>tg_argv[1],
    'u',case when tg_argv[0]='notice' then row->>'user_id' end)::text);
  return null;
end $$;
create trigger live_message after insert or update of state on messages
  for each row execute function announce_change('message','conversation_id');
create trigger live_file after update of ready_at,failure on attachments
  for each row execute function announce_change('message','conversation_id');
create trigger live_conversation after update of assignee,team_id on conversations
  for each row execute function announce_change('conversation','id');
create trigger live_presence after insert or delete on conversation_presence
  for each row execute function announce_change('presence','conversation_id');
-- Screens check in every few seconds. Only a visible difference is worth telling the others about.
create trigger live_presence_changed after update on conversation_presence for each row
  when (old.here_until<now() or coalesce(old.replying_until>now(),false)<>coalesce(new.replying_until>now(),false))
  execute function announce_change('presence','conversation_id');
create trigger live_notice after insert or update of read_at on notifications
  for each row execute function announce_change('notice','conversation_id');

-- A provider names the address it wrote to, not the business, so this lookup spans workspaces and returns ids only.
grant select (workspace_id,id,asset,archived_at) on channels to crm_directory_reader;
create policy directory_read on channels for select to crm_directory_reader using (true);
create function channel_owner(wanted text) returns table (workspace_id uuid,channel_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select c.workspace_id,c.id from public.channels c where c.asset=wanted and c.archived_at is null
  $$;
alter function channel_owner(text) owner to crm_directory_reader;
revoke execute on function channel_owner(text) from public;
grant execute on function channel_owner(text) to crm_runtime;

grant select (workspace_id,kind,status) on integrations to crm_schedule_reader;
create policy dispatch_read on integrations for select to crm_schedule_reader using (true);
create function connected_inboxes() returns table (workspace_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select i.workspace_id from public.integrations i where i.kind='chatwoot' and i.status='active'
  $$;
alter function connected_inboxes() owner to crm_schedule_reader;
revoke execute on function connected_inboxes() from public;
grant execute on function connected_inboxes() to crm_runtime;
