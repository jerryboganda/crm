create table ai_settings (
  workspace_id uuid primary key references workspaces(id),
  drafts boolean not null default false,
  voice boolean not null default false,
  -- Silent findings reach managers only and count in no report.
  checks text not null default 'off' check (checks in ('off','silent','on')),
  arabic text not null default 'egyptian' check (arabic in ('egyptian','standard')),
  text_cap integer not null default 2000000 check (text_cap between 10000 and 1000000000),
  speech_cap integer not null default 36000 check (speech_cap between 60 and 10000000),
  paused_at timestamptz,
  paused_by text,
  -- The owner's confirmation that redacted text and voice notes may go to the services they connect.
  agreed_at timestamptz,
  agreed_by text,
  updated_at timestamptz not null default now(),
  check ((paused_at is null) = (paused_by is null)),
  check ((agreed_at is null) = (agreed_by is null))
);

-- A changed model or key is a new row, so every result can name exactly what produced it.
create table ai_services (
  workspace_id uuid not null references workspaces(id),
  id uuid not null,
  purpose text not null check (purpose in ('text','backup','speech')),
  provider text not null check (char_length(provider) between 1 and 40),
  endpoint text check (char_length(endpoint) between 8 and 500),
  model text not null check (char_length(model) between 1 and 200),
  secret text,
  key_hint text not null check (char_length(key_hint) <= 8),
  enforces_schema boolean not null default false,
  -- What the owner says their provider charges, in US dollars. Used for estimates only.
  input_price numeric(12,4) check (input_price >= 0),
  output_price numeric(12,4) check (output_price >= 0),
  minute_price numeric(12,4) check (minute_price >= 0),
  connected_by text not null,
  connected_at timestamptz not null default now(),
  removed_at timestamptz,
  primary key (workspace_id,id),
  check ((secret is null) = (removed_at is not null)),
  foreign key (workspace_id,connected_by) references memberships(workspace_id,user_id)
);
create unique index ai_services_active on ai_services(workspace_id,purpose) where removed_at is null;

-- One sign-in at OpenRouter that has not come back yet.
create table ai_sign_ins (
  workspace_id uuid not null references workspaces(id),
  id uuid not null,
  user_id text not null,
  secret text not null,
  expires_at timestamptz not null default now()+interval '15 minutes',
  primary key (workspace_id,id),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id)
);

-- What each call used. The words sent and received are never kept here.
create table ai_usage (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  service_id uuid not null,
  operation text not null check (operation in ('test','draft','transcript','check','calibration')),
  subject uuid,
  state text not null default 'open' check (state in ('open','done','failed')),
  failure text check (char_length(failure) <= 40),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  audio_seconds integer not null default 0 check (audio_seconds >= 0),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (workspace_id,id),
  check ((state='open') = (finished_at is null)),
  foreign key (workspace_id,service_id) references ai_services(workspace_id,id)
);
create index ai_usage_recent on ai_usage(workspace_id,started_at desc);

-- Every saved version stays, so an old reply is compared with what was approved when it was sent.
create table approved_answers (
  workspace_id uuid not null references workspaces(id),
  id uuid not null,
  answer_id uuid not null,
  version integer not null check (version > 0),
  kind text not null check (kind in ('faq','package','policy')),
  title text not null check (char_length(title) between 1 and 200),
  body text not null check (char_length(body) between 1 and 4000),
  valid_until timestamptz,
  approved_by text not null,
  approved_at timestamptz not null default now(),
  retired_at timestamptz,
  primary key (workspace_id,id),
  unique (workspace_id,answer_id,version),
  foreign key (workspace_id,approved_by) references memberships(workspace_id,user_id)
);
create unique index approved_answers_current on approved_answers(workspace_id,answer_id) where retired_at is null;

create table product_versions (
  workspace_id uuid not null,
  product_id uuid not null,
  seen_at timestamptz not null default clock_timestamp(),
  name text not null,
  amount integer not null,
  currency char(3) not null,
  active boolean not null,
  price_until timestamptz,
  inclusions text[] not null,
  primary key (workspace_id,product_id,seen_at),
  foreign key (workspace_id,product_id) references products(workspace_id,id)
);
create function keep_product_version() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  if tg_op='INSERT' or (old.name,old.amount,old.currency,old.active,old.price_until,old.inclusions)
      is distinct from (new.name,new.amount,new.currency,new.active,new.price_until,new.inclusions) then
    insert into public.product_versions (workspace_id,product_id,name,amount,currency,active,price_until,inclusions)
      values (new.workspace_id,new.id,new.name,new.amount,new.currency,new.active,new.price_until,new.inclusions);
  end if;
  return null;
end $$;
create trigger product_version after insert or update on products
  for each row execute function keep_product_version();
alter table products no force row level security;
insert into product_versions (workspace_id,product_id,seen_at,name,amount,currency,active,price_until,inclusions)
  select workspace_id,id,updated_at,name,amount,currency,active,price_until,inclusions from products;
alter table products force row level security;

-- What the business's own website offered one customer, and for how long it kept saying so.
create table offer_readings (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  conversation_id uuid not null,
  account_id uuid,
  offers jsonb not null,
  read_at timestamptz not null default now(),
  same_until timestamptz not null default now(),
  primary key (workspace_id,id),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id)
);
create index offer_readings_recent on offer_readings(workspace_id,conversation_id,read_at desc);

create table ai_drafts (
  workspace_id uuid not null,
  id uuid not null,
  conversation_id uuid not null,
  asked_by text not null,
  service_id uuid,
  language text not null check (language in ('en','ar')),
  text text not null default '' check (char_length(text) <= 4000),
  sources jsonb not null default '[]',
  -- Why a person has to answer instead.
  help text check (char_length(help) <= 40),
  question text check (char_length(question) <= 500),
  state text not null default 'ready' check (state in ('ready','used','discarded')),
  edited boolean,
  message_id uuid,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  primary key (workspace_id,id),
  check (text <> '' or help is not null),
  check ((state='used') = (message_id is not null)),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id),
  foreign key (workspace_id,asked_by) references memberships(workspace_id,user_id),
  foreign key (workspace_id,service_id) references ai_services(workspace_id,id),
  foreign key (workspace_id,message_id) references messages(workspace_id,id)
);
create index ai_drafts_recent on ai_drafts(workspace_id,conversation_id,created_at desc);

create table transcripts (
  workspace_id uuid not null,
  attachment_id uuid not null,
  conversation_id uuid not null,
  service_id uuid,
  machine_text text check (char_length(machine_text) <= 20000),
  text text check (char_length(text) between 1 and 20000),
  language text check (language in ('en','ar','mixed')),
  seconds integer check (seconds >= 0),
  -- Words worth listening to again: figures, and names close to something the business sells.
  unclear jsonb not null default '[]',
  failure text check (char_length(failure) <= 40),
  confirmed_by text,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id,attachment_id),
  check ((confirmed_at is null) = (confirmed_by is null)),
  foreign key (workspace_id,attachment_id) references attachments(workspace_id,id),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id),
  foreign key (workspace_id,service_id) references ai_services(workspace_id,id),
  foreign key (workspace_id,confirmed_by) references memberships(workspace_id,user_id)
);

-- One row for each reply looked at, so the report can say how many were covered and how many were not.
create table message_checks (
  workspace_id uuid not null,
  message_id uuid not null,
  conversation_id uuid not null,
  staff_id text,
  medium text not null check (medium in ('text','voice')),
  language text check (language in ('en','ar')),
  sent_at timestamptz not null,
  state text not null check (state in ('waiting','partial','done')),
  reason text check (char_length(reason) <= 40),
  silent boolean not null,
  service_id uuid,
  checked_at timestamptz not null default now(),
  -- A person read the reply and found it right.
  cleared_by text,
  cleared_at timestamptz,
  primary key (workspace_id,message_id),
  check ((cleared_at is null) = (cleared_by is null)),
  foreign key (workspace_id,message_id) references messages(workspace_id,id),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id),
  foreign key (workspace_id,staff_id) references memberships(workspace_id,user_id),
  foreign key (workspace_id,service_id) references ai_services(workspace_id,id),
  foreign key (workspace_id,cleared_by) references memberships(workspace_id,user_id)
);
create index message_checks_recent on message_checks(workspace_id,sent_at desc,message_id);

create table reviews (
  workspace_id uuid not null,
  id uuid not null,
  message_id uuid not null,
  conversation_id uuid not null,
  category text not null check (category in
    ('price','currency','discount','expiry','condition','eligibility','promise')),
  excerpt text not null check (char_length(excerpt) between 1 and 1000),
  evidence jsonb not null default '[]',
  problem text check (char_length(problem) <= 500),
  correction text check (char_length(correction) <= 1000),
  confidence text not null check (confidence in ('high','medium','low')),
  needs_listening boolean not null default false,
  silent boolean not null,
  found_by text not null check (found_by in ('rule','ai','person')),
  service_id uuid,
  state text not null default 'open' check (state in ('open','accepted','amended','dismissed')),
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (workspace_id,id),
  check ((state='open') = (decided_at is null)),
  check ((decided_at is null) = (decided_by is null)),
  -- What nobody has listened to cannot count against anyone.
  check (state not in ('accepted','amended') or not needs_listening),
  foreign key (workspace_id,message_id) references messages(workspace_id,id),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id),
  foreign key (workspace_id,service_id) references ai_services(workspace_id,id),
  foreign key (workspace_id,decided_by) references memberships(workspace_id,user_id)
);
create index reviews_open on reviews(workspace_id,created_at,id) where state='open';
create index reviews_by_message on reviews(workspace_id,message_id);

create table review_decisions (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  review_id uuid not null,
  decision text not null check (decision in ('accepted','amended','dismissed','reopened')),
  reason text not null check (char_length(reason) between 1 and 500),
  correction text check (char_length(correction) <= 1000),
  actor_id text not null,
  decided_at timestamptz not null default clock_timestamp(),
  primary key (workspace_id,id),
  foreign key (workspace_id,review_id) references reviews(workspace_id,id),
  foreign key (workspace_id,actor_id) references memberships(workspace_id,user_id)
);
create index review_decisions_of on review_decisions(workspace_id,review_id,decided_at);

create table ai_calibrations (
  workspace_id uuid not null,
  id uuid not null,
  service_id uuid not null,
  examples text not null,
  asked_by text not null,
  results jsonb not null default '{}',
  total integer not null check (total > 0),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  failure text check (char_length(failure) <= 40),
  primary key (workspace_id,id),
  foreign key (workspace_id,service_id) references ai_services(workspace_id,id),
  foreign key (workspace_id,asked_by) references memberships(workspace_id,user_id)
);
create index ai_calibrations_recent on ai_calibrations(workspace_id,started_at desc);

alter table conversations
  add column priority text check (priority in ('high','normal','low')),
  add column priority_reason text check (char_length(priority_reason) between 1 and 200),
  add column priority_by text,
  add column priority_at timestamptz,
  add check ((priority is null) = (priority_by is null)),
  add foreign key (workspace_id,priority_by) references memberships(workspace_id,user_id);
grant update (priority,priority_reason,priority_by,priority_at) on conversations to crm_runtime;

do $$ declare relation text; begin
  foreach relation in array array['ai_settings','ai_services','ai_sign_ins','ai_usage','approved_answers','product_versions',
      'offer_readings','ai_drafts','transcripts','message_checks','reviews','review_decisions','ai_calibrations'] loop
    execute format('alter table %I enable row level security', relation);
    execute format('alter table %I force row level security', relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text = current_setting(''crm.workspace'',true))', relation);
    execute format('grant select,insert on %I to crm_runtime', relation);
  end loop;
end $$;
grant update on ai_settings to crm_runtime;
grant update (secret,removed_at,input_price,output_price,minute_price) on ai_services to crm_runtime;
grant delete on ai_sign_ins to crm_runtime;
grant update (state,failure,input_tokens,output_tokens,audio_seconds,finished_at) on ai_usage to crm_runtime;
grant update (retired_at) on approved_answers to crm_runtime;
grant update (same_until) on offer_readings to crm_runtime;
grant update (state,edited,message_id,settled_at) on ai_drafts to crm_runtime;
grant update (service_id,machine_text,text,language,seconds,unclear,failure,confirmed_by,confirmed_at,updated_at) on transcripts to crm_runtime;
grant update (state,reason,silent,service_id,checked_at,language,cleared_by,cleared_at) on message_checks to crm_runtime;
grant update (state,correction,needs_listening,decided_by,decided_at) on reviews to crm_runtime;
grant delete on reviews to crm_runtime;
grant update (results,finished_at,failure) on ai_calibrations to crm_runtime;

-- The right answers to the shared examples, confirmed by a bilingual person. They hold no client's data.
create table ai_labels (
  examples text not null,
  example text not null,
  errors text[] not null,
  labelled_by text not null,
  labelled_at timestamptz not null default now(),
  primary key (examples,example)
);
grant select,insert,update on ai_labels to crm_runtime;

-- A reply is checked once it has really left. Demo messages have no delivery state and count as sent.
create function queue_reply_check() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  insert into public.jobs (workspace_id,kind,subject)
    select s.workspace_id,'reply.check',new.id from public.ai_settings s
      where s.workspace_id=new.workspace_id and s.checks<>'off' and s.paused_at is null
        and not exists (select 1 from public.message_checks c where (c.workspace_id,c.message_id)=(new.workspace_id,new.id))
    on conflict (workspace_id,kind,subject) do nothing;
  return null;
end $$;
create trigger reply_check_new after insert on messages for each row
  when (new.direction='outgoing' and not new.automated and not new.imported
    and (new.state is null or new.state in ('sent','delivered','read')))
  execute function queue_reply_check();
create trigger reply_check_sent after update of state on messages for each row
  when (new.direction='outgoing' and not new.automated and not new.imported and new.state in ('sent','delivered','read')
    and old.state is distinct from new.state)
  execute function queue_reply_check();

create function queue_transcript() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  insert into public.jobs (workspace_id,kind,subject)
    select s.workspace_id,'voice.transcribe',new.id from public.ai_settings s
      join public.messages m on (m.workspace_id,m.id)=(new.workspace_id,new.message_id)
      where s.workspace_id=new.workspace_id and s.voice and s.paused_at is null and not m.imported
        and not exists (select 1 from public.transcripts t where (t.workspace_id,t.attachment_id)=(new.workspace_id,new.id))
    on conflict (workspace_id,kind,subject) do nothing;
  return null;
end $$;
create trigger voice_ready after update of ready_at,message_id on attachments for each row
  when (new.voice and new.ready_at is not null and new.message_id is not null)
  execute function queue_transcript();

alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('mention','assigned','unassigned','failed','paid','access','rating','followup','correction'));

create trigger live_transcript after insert or update of text,failure,confirmed_at on transcripts
  for each row execute function announce_change('message','conversation_id');
-- A fresh check takes back what no longer holds, and an open page has to hear about that too.
create trigger live_review after insert or delete or update of state on reviews
  for each row execute function announce_change('conversation','conversation_id');
create trigger live_priority after update of priority on conversations
  for each row execute function announce_change('conversation','id');
