-- Staff answer and place WhatsApp calls in the browser. Meta then delivers this number's events here first, and
-- everything that is not a call is passed on to the message server unchanged. Nothing is recorded.
create table call_lines (
  workspace_id uuid not null,
  channel_id uuid not null,
  -- The app secret, the verify token and the number of the hook.
  sealed text not null,
  state text not null default 'starting' check (state in ('starting','on')),
  turned_on_by text not null,
  primary key (workspace_id,channel_id),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id) on delete cascade
);

create table calls (
  workspace_id uuid not null,
  id uuid not null,
  channel_id uuid not null,
  conversation_id uuid not null,
  -- Meta's own id of the call.
  provider_id text not null,
  direction text not null check (direction in ('incoming','outgoing')),
  state text not null default 'ringing'
    check (state in ('ringing','answering','answered','ended','missed','declined','failed')),
  -- Who has the chat, who is rung before everybody else.
  ring_first text,
  ring_all_at timestamptz not null default now(),
  -- Who answered or placed it.
  person text,
  -- How the two ends find each other. Kept only while the call lasts.
  offer text,
  answer text,
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz,
  -- The line of the call in its chat, written when it is over.
  message_id uuid,
  primary key (workspace_id,id),
  unique (workspace_id,provider_id),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id) on delete cascade,
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id) on delete cascade
);
create index calls_open on calls (workspace_id,created_at) where ended_at is null;
create index calls_of_chat on calls (workspace_id,conversation_id);
create index calls_of_message on calls (workspace_id,message_id) where message_id is not null;

do $$ declare item text; begin
  foreach item in array array['call_lines', 'calls'] loop
    execute format('alter table %I enable row level security', item);
    execute format('alter table %I force row level security', item);
    execute format('create policy workspace_scope on %I to crm_runtime
      using (workspace_id::text = current_setting(''crm.workspace'',true))', item);
    execute format('grant select,insert,update,delete on %I to crm_runtime', item);
  end loop;
end $$;

create trigger live_call after insert or update of state,answer,ring_all_at on calls
  for each row execute function announce_change('call','conversation_id');

select let_eraser_in();
