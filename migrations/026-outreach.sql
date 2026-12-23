-- Automatic messages wait outside quiet hours and stay under these limits. Times are in the business's own zone.
alter table workspaces add column outreach_policy jsonb not null default
  '{"quietFrom":"21:00","quietTo":"09:00","perDay":1,"perWeek":3,"perDeal":1,"consent":"recorded"}';
grant update (outreach_policy) on workspaces to crm_runtime;

alter table conversations
  add column resolved_at timestamptz,
  add column resolved_by text,
  -- Messages up to this one were dealt with, so they no longer count as waiting for an answer.
  add column resolved_arrival bigint,
  add column outreach_held_at timestamptz,
  add column outreach_held_by text,
  add foreign key (workspace_id,resolved_by) references memberships(workspace_id,user_id),
  add foreign key (workspace_id,outreach_held_by) references memberships(workspace_id,user_id);
grant update (resolved_at,resolved_by,resolved_arrival,outreach_held_at,outreach_held_by) on conversations to crm_runtime;

create table outreach_workflows (
  workspace_id uuid not null references workspaces(id),
  kind text not null check (kind in ('unanswered','interested','offer-sent','awaiting-payment','abandoned-checkout','survey')),
  -- Only chats that fall quiet after this moment are followed up, so switching on never writes to old customers.
  enabled_at timestamptz,
  delay_minutes integer not null check (delay_minutes between 0 and 43200),
  acts text not null default 'send' check (acts in ('send','task')),
  channels uuid[] not null default '{}',
  text_en text not null check (char_length(text_en) between 1 and 1000),
  text_ar text not null check (char_length(text_ar) between 1 and 1000),
  templates jsonb not null default '{}',
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id,kind),
  foreign key (workspace_id,updated_by) references memberships(workspace_id,user_id)
);

create table outreach_pauses (
  workspace_id uuid not null references workspaces(id),
  target text not null check (target ~ '^(all|workflow:[a-z-]{1,40}|channel:[0-9a-f-]{36})$'),
  paused_by text not null,
  paused_at timestamptz not null default now(),
  primary key (workspace_id,target),
  foreign key (workspace_id,paused_by) references memberships(workspace_id,user_id)
);

create table message_templates (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  channel_id uuid not null,
  name text not null check (char_length(name) between 1 and 512),
  language text not null check (char_length(language) between 2 and 20),
  category text not null check (char_length(category) between 1 and 40),
  status text not null check (char_length(status) between 1 and 40),
  body text not null check (char_length(body) <= 4000),
  fields text[] not null default '{}' check (cardinality(fields) <= 20),
  -- False when the wording needs something this app cannot fill, such as a picture or a changing link button.
  usable boolean not null,
  gone_at timestamptz,
  primary key (workspace_id,id),
  unique (workspace_id,channel_id,name,language),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id)
);

create table outreach (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  workflow text not null check (workflow in ('unanswered','interested','offer-sent','awaiting-payment','abandoned-checkout','survey','manual')),
  conversation_id uuid not null,
  opportunity_id uuid,
  ref text,
  -- One send for one silence. The same moment can never be planned twice, whoever runs the planning.
  send_key text not null check (char_length(send_key) between 1 and 200),
  -- The newest message when this was planned. Anything from the customer after it means they have answered.
  anchor bigint not null,
  text text check (char_length(text) between 1 and 4000),
  template jsonb,
  due_at timestamptz not null,
  first_due_at timestamptz not null,
  state text not null default 'scheduled' check (state in ('scheduled','sent','stopped','task')),
  reason text check (char_length(reason) between 1 and 40),
  message_id uuid,
  task_id uuid,
  created_by text,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  settled_by text,
  primary key (workspace_id,id),
  unique (workspace_id,send_key),
  check ((state='scheduled') = (settled_at is null)),
  check (workflow<>'manual' or (text is not null and created_by is not null)),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id),
  foreign key (workspace_id,opportunity_id) references opportunities(workspace_id,id),
  foreign key (workspace_id,ref) references orders(workspace_id,ref),
  foreign key (workspace_id,message_id) references messages(workspace_id,id),
  foreign key (workspace_id,task_id) references tasks(workspace_id,id),
  foreign key (workspace_id,created_by) references memberships(workspace_id,user_id),
  foreign key (workspace_id,settled_by) references memberships(workspace_id,user_id)
);
create index outreach_open on outreach(workspace_id,conversation_id) where state='scheduled';
create index outreach_by_conversation on outreach(workspace_id,conversation_id,created_at desc);
create index outreach_history on outreach(workspace_id,settled_at desc,id) where settled_at is not null;

create table survey_answers (
  workspace_id uuid not null,
  outreach_id uuid not null,
  conversation_id uuid not null,
  message_id uuid not null,
  -- Who had the chat when it was closed, so a later handover does not move the score.
  staff_id text,
  score smallint not null check (score between 1 and 5),
  answered_at timestamptz not null default now(),
  primary key (workspace_id,outreach_id),
  unique (workspace_id,message_id),
  foreign key (workspace_id,outreach_id) references outreach(workspace_id,id),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id),
  foreign key (workspace_id,message_id) references messages(workspace_id,id),
  foreign key (workspace_id,staff_id) references memberships(workspace_id,user_id)
);
create index survey_answers_recent on survey_answers(workspace_id,answered_at desc);

do $$ declare relation text; begin
  foreach relation in array array['outreach_workflows','outreach_pauses','message_templates','outreach','survey_answers'] loop
    execute format('alter table %I enable row level security', relation);
    execute format('alter table %I force row level security', relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text = current_setting(''crm.workspace'',true))', relation);
    execute format('grant select,insert on %I to crm_runtime', relation);
  end loop;
end $$;
grant update (enabled_at,delay_minutes,acts,channels,text_en,text_ar,templates,updated_by,updated_at) on outreach_workflows to crm_runtime;
grant delete on outreach_pauses to crm_runtime;
grant update (category,status,body,fields,usable,gone_at) on message_templates to crm_runtime;
grant update (due_at,first_due_at,anchor,text,state,reason,message_id,task_id,settled_at,settled_by) on outreach to crm_runtime;

alter table messages
  add column outreach_id uuid,
  add column template jsonb,
  -- A good rating is an answer in itself. It joins no queue.
  add column needs_answer boolean not null default true,
  add foreign key (workspace_id,outreach_id) references outreach(workspace_id,id);

-- A customer's own stop request has no member of staff behind it. The message is the evidence.
alter table conversation_consent_events
  alter column recorded_by drop not null,
  add column message_id uuid,
  add foreign key (workspace_id,message_id) references messages(workspace_id,id),
  add check (recorded_by is not null or message_id is not null);

alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('mention','assigned','unassigned','failed','paid','access','rating','followup'));

create function waiting_from(workspace uuid,conversation uuid,settled bigint) returns timestamptz
  language sql stable set search_path=pg_catalog,public,pg_temp as $$
    select min(m.created_at) from public.messages m
      where (m.workspace_id,m.conversation_id)=(workspace,conversation) and m.direction='incoming' and not m.imported
      and m.needs_answer and m.arrival>coalesce(settled,0)
      and m.created_at>coalesce((select max(o.created_at) from public.messages o
        where (o.workspace_id,o.conversation_id)=(workspace,conversation) and o.direction='outgoing'
          and not o.automated and not o.imported and o.state is distinct from 'failed'),'-infinity')
  $$;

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
    -- Either side writing again opens the matter again.
    resolved_at=case when tg_op='INSERT' and not new.imported and not new.automated and new.needs_answer
      then null else c.resolved_at end,
    waiting_since=public.waiting_from(c.workspace_id,c.id,c.resolved_arrival)
    where (c.workspace_id,c.id)=(new.workspace_id,new.conversation_id);
  return null;
end $$;

-- Nobody wrote an automatic follow-up, so whoever has the chat hears that it did not arrive.
create or replace function report_undelivered() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  insert into public.notifications (workspace_id,user_id,kind,conversation_id,message_id)
    select new.workspace_id,m.user_id,'failed',new.conversation_id,new.id from public.memberships m
      where m.workspace_id=new.workspace_id and m.revoked_at is null and m.user_id=coalesce(new.actor,
        case when new.outreach_id is not null and new.failure is distinct from 'heldBack' then (select c.assignee
          from public.conversations c where (c.workspace_id,c.id)=(new.workspace_id,new.conversation_id)) end);
  return null;
end $$;

create trigger live_outreach after insert or update of state,due_at,reason on outreach
  for each row execute function announce_change('conversation','conversation_id');
create trigger live_held after update of resolved_at,outreach_held_at on conversations
  for each row execute function announce_change('conversation','id');
create trigger live_rating after insert on survey_answers
  for each row execute function announce_change('conversation','conversation_id');

grant select (workspace_id,enabled_at,kind) on outreach_workflows to crm_schedule_reader;
grant select (workspace_id,state,due_at) on outreach to crm_schedule_reader;
create policy dispatch_read on outreach_workflows for select to crm_schedule_reader using (true);
create policy dispatch_read on outreach for select to crm_schedule_reader using (true);
create index outreach_due on outreach(due_at) where state='scheduled';
create function outreach_workspaces() returns table (workspace_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.workspace_id from public.outreach_workflows w where w.enabled_at is not null and w.kind<>'survey'
    union select o.workspace_id from public.outreach o where o.state='scheduled' and o.due_at<now()-interval '10 minutes'
  $$;
alter function outreach_workspaces() owner to crm_schedule_reader;
revoke execute on function outreach_workspaces() from public;
grant execute on function outreach_workspaces() to crm_runtime;
