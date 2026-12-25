-- Who writes to customers for a business, in its own words. A published wording never changes, so an old reply can be
-- read beside the one that was in force.
create table agent_profiles (
  workspace_id uuid not null references workspaces(id),
  id uuid not null,
  -- Null speaks for the whole business. A number with its own profile speaks for itself.
  channel_id uuid,
  -- Null until it is published.
  version integer check (version > 0),
  name_en text not null default '' check (char_length(name_en) <= 60),
  name_ar text not null default '' check (char_length(name_ar) <= 60),
  role_en text not null default '' check (char_length(role_en) <= 80),
  role_ar text not null default '' check (char_length(role_ar) <= 80),
  brand_en text not null default '' check (char_length(brand_en) <= 80),
  brand_ar text not null default '' check (char_length(brand_ar) <= 80),
  -- Blank uses the plain sentence that the app builds from the name, the role and the brand.
  greeting_en text not null default '' check (char_length(greeting_en) <= 400),
  greeting_ar text not null default '' check (char_length(greeting_ar) <= 400),
  identity_en text not null default '' check (char_length(identity_en) <= 300),
  identity_ar text not null default '' check (char_length(identity_ar) <= 300),
  -- Null follows the language of the business.
  language text check (language in ('en','ar')),
  dialect text not null default 'standard'
    check (dialect in ('standard','egyptian','gulf','levantine','maghrebi')),
  tone text not null default '' check (char_length(tone) <= 500),
  saved_by text not null,
  saved_at timestamptz not null default clock_timestamp(),
  published_by text,
  published_at timestamptz,
  restored_from integer check (restored_from > 0),
  retired_at timestamptz,
  primary key (workspace_id,id),
  check ((version is null) = (published_at is null)),
  check ((published_at is null) = (published_by is null)),
  check (retired_at is null or version is not null),
  check (version is null or '' not in (name_en,name_ar,role_en,role_ar,brand_en,brand_ar)),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id),
  foreign key (workspace_id,saved_by) references memberships(workspace_id,user_id),
  foreign key (workspace_id,published_by) references memberships(workspace_id,user_id)
);
create unique index agent_profiles_versions on agent_profiles(workspace_id,channel_id,version) nulls not distinct
  where version is not null;
create unique index agent_profiles_current on agent_profiles(workspace_id,channel_id) nulls not distinct
  where version is not null and retired_at is null;
create unique index agent_profiles_draft on agent_profiles(workspace_id,channel_id) nulls not distinct
  where version is null;

create function keep_published_profile() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  raise exception 'a published profile keeps its words' using errcode='insufficient_privilege';
end $$;
create trigger keep_published_words before update on agent_profiles for each row
  when (old.version is not null and to_jsonb(new)-'retired_at' is distinct from to_jsonb(old)-'retired_at')
  execute function keep_published_profile();
-- A business that closes takes its profiles with it. The app itself throws away drafts only.
create trigger keep_published_version before delete on agent_profiles for each row
  when (old.version is not null and current_user='crm_runtime')
  execute function keep_published_profile();

-- What customers ask about, in the business's own words, and who answers it.
create table agent_topics (
  workspace_id uuid not null references workspaces(id),
  id uuid not null,
  name_en text not null check (char_length(name_en) between 1 and 60),
  name_ar text not null check (char_length(name_ar) between 1 and 60),
  about text not null check (char_length(about) between 1 and 300),
  -- The agent itself, a team in this app, or an assistant or team that customers reach through a link.
  route text not null default 'agent' check (route in ('agent','team','link')),
  team_id uuid,
  link text check (char_length(link) <= 500 and link like 'https://%'),
  helper_en text check (char_length(helper_en) between 1 and 60),
  helper_ar text check (char_length(helper_ar) between 1 and 60),
  -- The test set wrote this once the agent answered the topic well enough. Nothing can be approved without it.
  passed_at timestamptz,
  approved_by text,
  approved_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  -- When the topic got its present meaning. Examples from before that say nothing about it.
  changed_at timestamptz not null default clock_timestamp(),
  archived_at timestamptz,
  primary key (workspace_id,id),
  check ((route='team') = (team_id is not null)),
  check ((route='link') = (link is not null)),
  check ((route='agent') = (helper_en is null) and (helper_en is null) = (helper_ar is null)),
  check ((approved_at is null) = (approved_by is null)),
  check (approved_at is null or (passed_at is not null and archived_at is null)),
  foreign key (workspace_id,team_id) references teams(workspace_id,id),
  foreign key (workspace_id,approved_by) references memberships(workspace_id,user_id)
);

-- What was tested and approved was the topic as it read then.
create function reopen_topic() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  new.passed_at:=null;
  new.approved_by:=null;
  new.approved_at:=null;
  new.changed_at:=clock_timestamp();
  return new;
end $$;
create trigger reopen_topic before update of about,route,team_id,link on agent_topics for each row
  when ((new.about,new.route,new.team_id,new.link) is distinct from (old.about,old.route,old.team_id,old.link))
  execute function reopen_topic();

do $$ declare relation text; begin
  foreach relation in array array['agent_profiles','agent_topics'] loop
    execute format('alter table %I enable row level security',relation);
    execute format('alter table %I force row level security',relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',relation);
    execute format('grant select on %I to crm_runtime',relation);
  end loop;
end $$;
grant insert,update,delete on agent_profiles to crm_runtime;
grant insert (workspace_id,id,name_en,name_ar,about,route,team_id,link,helper_en,helper_ar) on agent_topics to crm_runtime;
grant update (name_en,name_ar,about,route,team_id,link,helper_en,helper_ar,approved_by,approved_at,archived_at)
  on agent_topics to crm_runtime;

alter table ai_settings
  -- Answers that go out without a person. Off for everybody, and it needs a topic that a manager approved.
  add column automatic boolean not null default false,
  add check (not automatic or drafts),
  -- No dialect is more usual than another. A business that already chose keeps its own.
  alter column arabic set default 'standard';

alter table messages
  -- The message in which the agent said who it is. A conversation needs one.
  add column introduces boolean not null default false,
  add check (not introduces or direction='outgoing');
create index messages_introducing on messages(workspace_id,conversation_id) where introduces;
grant update (introduces) on messages to crm_runtime;

alter table ai_drafts
  add column topic_id uuid,
  -- The name it introduces, when it opens with the greeting.
  add column introduces_as text check (char_length(introduces_as) between 1 and 60),
  -- What a manager thought of it as an example.
  add column judged text check (judged in ('right','wrong')),
  add column judged_note text check (char_length(judged_note) between 1 and 300),
  add column judged_by text,
  add column judged_at timestamptz,
  add check ((judged is null) = (judged_by is null) and (judged is null) = (judged_at is null)),
  add check (judged is distinct from 'wrong' or judged_note is not null),
  add foreign key (workspace_id,topic_id) references agent_topics(workspace_id,id),
  add foreign key (workspace_id,judged_by) references memberships(workspace_id,user_id);
create index ai_drafts_by_topic on ai_drafts(workspace_id,topic_id,created_at desc) where topic_id is not null;
grant update (judged,judged_note,judged_by,judged_at) on ai_drafts to crm_runtime;

alter table ai_usage drop constraint ai_usage_operation_check;
alter table ai_usage add constraint ai_usage_operation_check
  check (operation in ('test','draft','preview','transcript','check','calibration'));

select let_eraser_in();
