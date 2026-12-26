-- Linked AI accounts (first provider: OpenCode) and per-feature AI routing. Design: docs/OPENCODE.md.

-- One linked account per workspace and provider. Its secret is sealed; a disconnected or broken account keeps the
-- row only so usage history still names it.
create table linked_accounts (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  provider text not null check (provider ~ '^[a-z][a-z0-9-]{1,39}$'),
  credential_kind text not null check (credential_kind in ('api_key','oauth')),
  external_id text check (char_length(external_id) <= 200),
  label text not null default '' check (char_length(label) <= 200),
  status text not null default 'active' check (status in ('active','needs_reconnect','disconnected')),
  secret text,
  key_hint text not null default '' check (char_length(key_hint) <= 8),
  expires_at timestamptz,
  paused_at timestamptz,
  paused_by text,
  failure text check (char_length(failure) <= 40),
  failed_at timestamptz,
  connected_by text not null,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id,id),
  unique (workspace_id,provider),
  check ((paused_at is null) = (paused_by is null)),
  check (status = 'active' or secret is null),
  foreign key (workspace_id,connected_by) references memberships(workspace_id,user_id),
  foreign key (workspace_id,paused_by) references memberships(workspace_id,user_id)
);

-- A device sign-in that has not come back yet.
create table linked_sign_ins (
  workspace_id uuid not null references workspaces(id),
  id uuid not null,
  user_id text not null,
  provider text not null check (provider ~ '^[a-z][a-z0-9-]{1,39}$'),
  secret text not null,
  expires_at timestamptz not null default now()+interval '15 minutes',
  created_at timestamptz not null default now(),
  primary key (workspace_id,id),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id)
);

-- The models one linked account can use today: Go subscription models and Console (pay-as-you-go or free) models.
create table linked_account_models (
  workspace_id uuid not null,
  account_id uuid not null,
  model_id text not null check (char_length(model_id) between 1 and 200),
  -- Where the model is served: Go base, Console paid, or Console free.
  tier text not null check (tier in ('go','console','free')),
  type text not null default 'chat' check (type in ('chat')),
  -- Whether the model accepts audio input as a chat model, which voice transcription needs.
  audio boolean not null default false,
  name text not null default '' check (char_length(name) <= 200),
  featured boolean not null default false,
  context_limit integer check (context_limit > 0),
  input_price numeric(12,4) check (input_price >= 0),
  output_price numeric(12,4) check (output_price >= 0),
  metadata jsonb not null default '{}',
  synced_at timestamptz not null default now(),
  primary key (workspace_id,account_id,model_id),
  foreign key (workspace_id,account_id) references linked_accounts(workspace_id,id) on delete cascade
);

-- One call through a linked account. No words are kept.
create table linked_usage (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  account_id uuid not null,
  feature text not null check (feature in
    ('draft_reply','draft_comment','check_reply','agent_reply','agent_test','calibration','profile_trial','transcribe_voice')),
  model_id text not null check (char_length(model_id) <= 200),
  tier text not null check (tier in ('go','console','free')),
  state text not null default 'open' check (state in ('open','done','failed')),
  failure text check (char_length(failure) <= 40),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  audio_seconds integer not null default 0 check (audio_seconds >= 0),
  -- What OpenCode reported: charged cost, list price and the Go allowance the call used, in US dollars.
  cost numeric(14,8),
  list_cost numeric(14,8),
  allowance numeric(14,8),
  billing_source text check (char_length(billing_source) <= 40),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (workspace_id,id),
  check ((state='open') = (finished_at is null)),
  foreign key (workspace_id,account_id) references linked_accounts(workspace_id,id)
);
create index linked_usage_recent on linked_usage(workspace_id,started_at desc);
create index linked_usage_account on linked_usage(workspace_id,account_id,started_at desc);

-- What each AI feature uses. A missing row means the defaults: provision pool, disabled except the trial-style rows.
create table ai_feature_settings (
  workspace_id uuid not null references workspaces(id),
  feature text not null check (feature in
    ('draft_reply','draft_comment','check_reply','agent_reply','agent_test','calibration','profile_trial','transcribe_voice')),
  enabled boolean not null default false,
  source text not null default 'provision' check (source = 'provision' or source ~ '^[a-z][a-z0-9-]{1,39}$'),
  -- The linked account's provider model. Null for the provision pool.
  model_id text check (char_length(model_id) between 1 and 200),
  -- Reply checks only: silent keeps findings from staff, on shows them as today. Off is enabled=false.
  mode text check (mode in ('silent','on')),
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (workspace_id,feature),
  check ((source = 'provision') = (model_id is null)),
  check (feature = 'check_reply' or mode is null),
  check (feature <> 'check_reply' or (enabled = (mode is not null))),
  foreign key (workspace_id,updated_by) references memberships(workspace_id,user_id)
);

-- Workspace-wide fallback from linked accounts to the provision pool. Off unless the owner turns it on.
create table ai_linked_settings (
  workspace_id uuid primary key references workspaces(id),
  fallback boolean not null default false,
  updated_by text,
  updated_at timestamptz not null default now(),
  foreign key (workspace_id,updated_by) references memberships(workspace_id,user_id)
);

-- Existing flags become feature rows before the tables are locked down.
insert into ai_feature_settings (workspace_id,feature,enabled,source,mode)
select s.workspace_id,f.feature,
  case f.feature
    when 'draft_reply' then s.drafts
    when 'draft_comment' then s.drafts
    when 'agent_reply' then s.drafts
    when 'transcribe_voice' then s.voice
    when 'check_reply' then s.checks <> 'off'
    else true
  end,
  'provision',
  case when f.feature='check_reply' and s.checks='silent' then 'silent'
       when f.feature='check_reply' and s.checks='on' then 'on' end
from ai_settings s
cross join (values ('draft_reply'),('draft_comment'),('check_reply'),('agent_reply'),('agent_test'),('calibration'),
  ('profile_trial'),('transcribe_voice')) f(feature);

-- A legacy write to ai_settings (an old screen, a test, the connect flow) keeps the provision-sourced feature rows
-- in step. Per-feature writes set crm.skip_feature_sync so the mirror columns do not write back over them.
create function sync_ai_features_from_settings() returns trigger
  language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare
  item text;
  the_mode text;
begin
  if current_setting('crm.skip_feature_sync',true) = '1' then return new; end if;
  foreach item in array array['draft_reply','draft_comment','agent_reply'] loop
    insert into public.ai_feature_settings (workspace_id,feature,enabled,source)
      values (new.workspace_id,item,new.drafts,'provision')
      on conflict (workspace_id,feature) do update set enabled=excluded.enabled,updated_at=now()
        where ai_feature_settings.source='provision';
  end loop;
  insert into public.ai_feature_settings (workspace_id,feature,enabled,source)
    values (new.workspace_id,'transcribe_voice',new.voice,'provision')
    on conflict (workspace_id,feature) do update set enabled=excluded.enabled,updated_at=now()
      where ai_feature_settings.source='provision';
  the_mode := case new.checks when 'silent' then 'silent' when 'on' then 'on' else null end;
  insert into public.ai_feature_settings (workspace_id,feature,enabled,source,mode)
    values (new.workspace_id,'check_reply',new.checks<>'off','provision',the_mode)
    on conflict (workspace_id,feature) do update set enabled=excluded.enabled,mode=excluded.mode,updated_at=now()
      where ai_feature_settings.source='provision';
  foreach item in array array['agent_test','calibration','profile_trial'] loop
    insert into public.ai_feature_settings (workspace_id,feature,enabled,source)
      values (new.workspace_id,item,true,'provision') on conflict (workspace_id,feature) do nothing;
  end loop;
  return new;
end $$;
create trigger ai_settings_features after insert or update of drafts,voice,checks on ai_settings
  for each row execute function sync_ai_features_from_settings();

-- Reply checks and voice transcription queue from the feature rows, whichever pool serves them.
create or replace function queue_reply_check() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare
  by_person boolean := not new.by_ai and (new.actor is not null or not new.automated);
  leaving boolean := tg_op='INSERT';
  share integer;
  drawn boolean := false;
begin
  if tg_op='UPDATE' then
    leaving := not public.has_left(old.state);
  end if;
  if leaving then
    select case when by_person then s.staff_share else s.agent_share end into share
      from public.quality_settings s where s.workspace_id=new.workspace_id;
    if random()*100 < share then
      insert into public.message_checks (workspace_id,message_id,conversation_id,staff_id,medium,sent_at,state,silent,drawn_at)
        values (new.workspace_id,new.id,new.conversation_id,case when by_person then new.actor end,'text',new.created_at,'drawn',false,clock_timestamp())
        on conflict do nothing;
      drawn := found;
    end if;
  end if;
  if drawn or (by_person
      and exists (select 1 from public.ai_feature_settings f
        left join public.ai_settings s on s.workspace_id=f.workspace_id
        left join public.linked_accounts a on (a.workspace_id,a.provider)=(f.workspace_id,f.source)
        where f.workspace_id=new.workspace_id and f.feature='check_reply' and f.enabled
          and ((f.source='provision' and s.workspace_id is not null and s.paused_at is null)
            or (f.source<>'provision' and a.status='active' and a.paused_at is null)))
      and not exists (select 1 from public.message_checks c
        where (c.workspace_id,c.message_id)=(new.workspace_id,new.id) and c.state<>'drawn')) then
    insert into public.jobs (workspace_id,kind,subject) values (new.workspace_id,'reply.check',new.id)
      on conflict (workspace_id,kind,subject) do nothing;
  end if;
  return null;
end $$;

create or replace function queue_transcript() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  insert into public.jobs (workspace_id,kind,subject)
    select f.workspace_id,'voice.transcribe',new.id from public.ai_feature_settings f
      left join public.ai_settings s on s.workspace_id=f.workspace_id
      left join public.linked_accounts a on (a.workspace_id,a.provider)=(f.workspace_id,f.source)
      join public.messages m on (m.workspace_id,m.id)=(new.workspace_id,new.message_id)
      where f.workspace_id=new.workspace_id and f.feature='transcribe_voice' and f.enabled and not m.imported
        and ((f.source='provision' and s.workspace_id is not null and s.paused_at is null)
          or (f.source<>'provision' and a.status='active' and a.paused_at is null))
        and not exists (select 1 from public.transcripts t where (t.workspace_id,t.attachment_id)=(new.workspace_id,new.id))
    on conflict (workspace_id,kind,subject) do nothing;
  return null;
end $$;

do $$ declare relation text; begin
  foreach relation in array array['linked_accounts','linked_sign_ins','linked_account_models','linked_usage',
      'ai_feature_settings','ai_linked_settings'] loop
    execute format('alter table %I enable row level security', relation);
    execute format('alter table %I force row level security', relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text = current_setting(''crm.workspace'',true)) with check (workspace_id::text = current_setting(''crm.workspace'',true))', relation);
    execute format('grant select,insert on %I to crm_runtime', relation);
  end loop;
end $$;
grant update (credential_kind,external_id,label,status,secret,key_hint,expires_at,paused_at,paused_by,failure,failed_at,
  connected_by,connected_at,updated_at) on linked_accounts to crm_runtime;
grant delete on linked_sign_ins to crm_runtime;
grant update (tier,type,audio,name,featured,context_limit,input_price,output_price,metadata,synced_at)
  on linked_account_models to crm_runtime;
grant delete on linked_account_models to crm_runtime;
grant update (state,failure,input_tokens,output_tokens,audio_seconds,cost,list_cost,allowance,billing_source,finished_at)
  on linked_usage to crm_runtime;
grant update (enabled,source,model_id,mode,updated_by,updated_at) on ai_feature_settings to crm_runtime;
grant update (fallback,updated_by,updated_at) on ai_linked_settings to crm_runtime;

-- A calibration run may measure a linked account's model instead of a provision service.
alter table ai_calibrations
  alter column service_id drop not null,
  add column account_id uuid,
  add column model_id text check (char_length(model_id) between 1 and 200),
  add check ((service_id is null) = (model_id is not null)),
  add check ((account_id is null) = (model_id is null)),
  add foreign key (workspace_id,account_id) references linked_accounts(workspace_id,id);

select let_eraser_in();
