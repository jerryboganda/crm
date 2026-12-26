-- The agent that answers customers by itself, and the moment it gives a chat to a person.

alter table ai_usage drop constraint ai_usage_operation_check;
alter table ai_usage add constraint ai_usage_operation_check
  check (operation in ('test','draft','preview','transcript','check','calibration','agent'));

create or replace function pause_target(kind text) returns text language sql immutable set search_path=pg_catalog as $$
  select case when kind in ('outreach.send','away.reply','broadcast.start') then 'followups'
    when kind in ('voice.transcribe','reply.check','ai.calibrate','agent.reply') then 'ai'
    when kind='webhook.send' then 'updates' end
$$;

-- 'agent' is a chat that the agent gave to a person, or that a person gave back to it.
alter table conversation_transfers drop constraint conversation_transfers_cause_check;
alter table conversation_transfers add constraint conversation_transfers_cause_check check (cause in
  ('taken','replied','taken_over','assigned','handed_over','returned','routed','overdue','staff_left','topic','team','holder_away','agent',
   'carried_over'));

-- Where the agent stands in one chat. Once it has stopped there, only a person starts it again.
create table agent_chats (
  workspace_id uuid not null,
  conversation_id uuid not null,
  -- Until then an answer is on its way and nobody else is asked. When it passes without one, a person is.
  busy_until timestamptz,
  stopped_at timestamptz,
  stopped_why text check (stopped_why ~ '^[a-zA-Z]{2,40}$'),
  -- Whoever started it again had read everything up to here.
  restarted_at timestamptz,
  -- How often in a row it did not understand.
  unclear integer not null default 0 check (unclear>=0),
  -- The comparison it asked the customer about and has not sent.
  offered_image uuid,
  -- What the customer told, and what the agent recommended and why. Checked against the customer's own words.
  notes jsonb not null default '{}' check (jsonb_typeof(notes)='object'),
  primary key (workspace_id,conversation_id),
  check ((stopped_at is null)=(stopped_why is null)),
  check (stopped_at is null or busy_until is null),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id),
  foreign key (workspace_id,offered_image) references media_assets(workspace_id,id)
);

-- What the next person needs to know, as it stood when the agent let go of the chat.
create table agent_handovers (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  conversation_id uuid not null,
  reason text not null check (reason ~ '^[a-zA-Z]{2,40}$'),
  summary jsonb not null check (jsonb_typeof(summary)='object'),
  at timestamptz not null default clock_timestamp(),
  primary key (workspace_id,id),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id)
);
create index agent_handovers_by_chat on agent_handovers(workspace_id,conversation_id,at desc);

do $$ declare relation text; begin
  foreach relation in array array['agent_chats','agent_handovers'] loop
    execute format('alter table %I enable row level security',relation);
    execute format('alter table %I force row level security',relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',relation);
    execute format('grant select,insert on %I to crm_runtime',relation);
  end loop;
end $$;
grant update (busy_until,stopped_at,stopped_why,restarted_at,unclear,offered_image,notes) on agent_chats to crm_runtime;

-- The customer's message that the agent answers with this one.
alter table messages
  add column answers_id uuid,
  add foreign key (workspace_id,answers_id) references messages(workspace_id,id),
  add check (answers_id is null or (by_ai and automated));
create index messages_answering on messages(workspace_id,answers_id) where answers_id is not null;

-- A suggestion that nobody asked for, or an answer that went out by itself.
alter table ai_drafts
  alter column asked_by drop not null,
  add column answers_id uuid,
  add foreign key (workspace_id,answers_id) references messages(workspace_id,id),
  add check (asked_by is not null or answers_id is not null);
create index ai_drafts_answering on ai_drafts(workspace_id,answers_id) where answers_id is not null;

-- A customer waits until the agent's answer has really left. One that fails, now or later, makes them wait again, and a
-- job looks for a person.
create function settle_agent_answer() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  if public.has_left(old.state)=public.has_left(new.state) and new.state is distinct from 'failed' then
    return null;
  end if;
  if public.has_left(new.state) then
    update public.messages set needs_answer=false
      where (workspace_id,conversation_id)=(new.workspace_id,new.conversation_id) and direction='incoming' and needs_answer
        and arrival<=(select a.arrival from public.messages a where (a.workspace_id,a.id)=(new.workspace_id,new.answers_id));
    update public.agent_chats set busy_until=null
      where (workspace_id,conversation_id)=(new.workspace_id,new.conversation_id) and not exists (select 1 from public.messages m
        where (m.workspace_id,m.conversation_id)=(new.workspace_id,new.conversation_id) and m.direction='incoming' and m.needs_answer
          and m.arrival>(select a.arrival from public.messages a where (a.workspace_id,a.id)=(new.workspace_id,new.answers_id)));
    return null;
  end if;
  update public.messages set needs_answer=true where (workspace_id,id)=(new.workspace_id,new.answers_id) and not needs_answer;
  if new.state='failed' and coalesce(new.failure,'') not in ('overtaken','handedOver') then
    insert into public.jobs (workspace_id,kind,subject) values (new.workspace_id,'agent.undelivered',new.id::text)
      on conflict (workspace_id,kind,subject) do nothing;
  end if;
  return null;
end $$;
create trigger agent_answer_settled after update of state on messages for each row
  when (new.answers_id is not null and old.state is distinct from new.state) execute function settle_agent_answer();

-- Chats that a person already has or has written in stay with people.
alter table conversations no force row level security;
alter table messages no force row level security;
alter table agent_chats no force row level security;
insert into agent_chats (workspace_id,conversation_id,stopped_at,stopped_why)
  select c.workspace_id,c.id,now(),'taken' from conversations c
  where c.assignee is not null or exists (select 1 from messages m
    where (m.workspace_id,m.conversation_id)=(c.workspace_id,c.id) and m.direction='outgoing' and not m.automated);
alter table conversations force row level security;
alter table messages force row level security;
alter table agent_chats force row level security;

-- The notes hold what a customer said, so they go with the customer.
create function forget_agent_notes() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  update public.agent_chats a set notes='{}',busy_until=null,offered_image=null from public.conversations c
    where a.workspace_id=new.workspace_id and (c.workspace_id,c.id)=(a.workspace_id,a.conversation_id) and c.contact_id=new.id;
  update public.agent_handovers a set summary='{}' from public.conversations c
    where a.workspace_id=new.workspace_id and (c.workspace_id,c.id)=(a.workspace_id,a.conversation_id) and c.contact_id=new.id;
  return null;
end $$;
create trigger forget_agent_notes after update of erased_at on contacts for each row
  when (new.erased_at is not null) execute function forget_agent_notes();
-- A restore runs with triggers off and then forgets everybody again who was erased since the backup.
alter table contacts enable always trigger forget_agent_notes;

create trigger live_agent_chat after insert or update of stopped_at on agent_chats
  for each row execute function announce_change('conversation','conversation_id');
create trigger live_handover after insert on agent_handovers
  for each row execute function announce_change('conversation','conversation_id');
create trigger live_agent_draft after insert on ai_drafts
  for each row when (new.asked_by is null) execute function announce_change('conversation','conversation_id');

select let_eraser_in();
