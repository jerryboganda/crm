-- Deliveries from Meta that the message server has, by fingerprint only. A repeat is not passed on again.
create table meta_deliveries (
  digest text primary key check (digest ~ '^[a-f0-9]{64}$'),
  tried_at timestamptz not null default now(),
  passed_at timestamptz
);
create index meta_deliveries_age on meta_deliveries(tried_at);
grant select,insert,update,delete on meta_deliveries to crm_runtime;

-- What Meta says about how a customer came, or which story they answered, held until their message is here.
create table meta_events (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  channel_id uuid not null,
  digest text not null check (digest ~ '^[a-f0-9]{64}$'),
  -- The customer as Meta numbers them for this one account, and their message. Both go once the event is used.
  person text check (char_length(person) between 1 and 100),
  message_ref text check (char_length(message_ref) between 1 and 500),
  details jsonb check (jsonb_typeof(details)='object' and length(details::text)<=8000),
  happened_at timestamptz not null,
  received_at timestamptz not null default now(),
  used_at timestamptz,
  primary key (workspace_id,id),
  unique (workspace_id,digest),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id),
  check ((used_at is null)=(details is not null)),
  check (used_at is null or (person is null and message_ref is null))
);
create index meta_events_message on meta_events(workspace_id,channel_id,message_ref) where used_at is null;
create index meta_events_person on meta_events(workspace_id,channel_id,person) where used_at is null and message_ref is null;
alter table meta_events enable row level security;
alter table meta_events force row level security;
create policy workspace_scope on meta_events to crm_runtime using (workspace_id::text=current_setting('crm.workspace',true))
  with check (workspace_id::text=current_setting('crm.workspace',true));
grant select,insert,delete on meta_events to crm_runtime;
grant update (person,message_ref,details,used_at) on meta_events to crm_runtime;

-- The story, advert or link that a customer's message answers.
alter table messages add column context jsonb check (jsonb_typeof(context)='object' and length(context::text)<=3000);
-- Instagram through a Page shares the channel of the Page, so the chat itself says which of the two it is.
alter table conversations add column surface text check (surface in ('instagram'));

-- Meta names an account and no business. Answers with ids only.
grant select (linked_id) on channels to crm_directory_reader;
create function meta_channel(platform text,account text) returns table (workspace_id uuid,channel_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select c.workspace_id,c.id from public.channels c where c.archived_at is null
      and (c.asset=platform||':'||account or (platform='instagram' and c.linked_id=account))
    order by c.asset=platform||':'||account desc,c.id limit 1
  $$;
alter function meta_channel(text,text) owner to crm_directory_reader;
revoke execute on function meta_channel(text,text) from public;
grant execute on function meta_channel(text,text) to crm_runtime;

-- Forgetting a customer empties these too, whichever version of the forgetting function runs.
create function forget_with_chat() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  update public.messages set context=null where workspace_id=new.workspace_id and conversation_id=new.id and context is not null;
  update public.channel_checks k set note=null from public.messages m where k.workspace_id=new.workspace_id and k.note is not null
    and (m.workspace_id,m.id)=(k.workspace_id,k.message_id) and m.conversation_id=new.id;
  return null;
end $$;
revoke execute on function forget_with_chat() from public;
create trigger forget_context after update of erased_at on conversations for each row
  when (old.erased_at is null and new.erased_at is not null) execute function forget_with_chat();

select let_eraser_in();
