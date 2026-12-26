-- Test conversations that the agent has to pass before it may answer customers by itself.

alter table ai_usage drop constraint ai_usage_operation_check;
alter table ai_usage add constraint ai_usage_operation_check
  check (operation in ('test','draft','preview','transcript','check','calibration','agent','agent-test'));

create or replace function pause_target(kind text) returns text language sql immutable set search_path=pg_catalog as $$
  select case when kind in ('outreach.send','away.reply','broadcast.start') then 'followups'
    when kind in ('voice.transcribe','reply.check','ai.calibrate','agent.reply','agent.test') then 'ai'
    when kind='webhook.send' then 'updates' end
$$;

-- What a business wrote in the place of one of the conversations that come with the product.
create table agent_test_cases (
  workspace_id uuid not null references workspaces(id),
  slot smallint not null check (slot between 1 and 50),
  content jsonb not null check (jsonb_typeof(content)='object'),
  updated_by text not null,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (workspace_id,slot),
  foreign key (workspace_id,updated_by) references memberships(workspace_id,user_id)
);

create table agent_test_runs (
  workspace_id uuid not null references workspaces(id),
  id uuid not null,
  asked_by text not null,
  -- The profile, the model, the knowledge and the conversations as they were, so a pass is never taken for more.
  versions jsonb not null check (jsonb_typeof(versions)='object'),
  -- The conversations as they were played, filled in with the products and answers of the business.
  cases jsonb not null check (jsonb_typeof(cases)='array'),
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  failure text check (failure ~ '^[a-zA-Z]{2,40}$'),
  -- Null until every conversation has its verdict.
  passed boolean,
  settled_at timestamptz,
  primary key (workspace_id,id),
  check (failure is null or finished_at is not null),
  check ((passed is null)=(settled_at is null)),
  check (passed is null or (finished_at is not null and failure is null)),
  foreign key (workspace_id,asked_by) references memberships(workspace_id,user_id)
);
create index agent_test_runs_newest on agent_test_runs(workspace_id,started_at desc);
create unique index agent_test_runs_open on agent_test_runs(workspace_id) where finished_at is null;

create table agent_test_results (
  workspace_id uuid not null,
  run_id uuid not null,
  slot smallint not null check (slot between 1 and 50),
  -- What was said on both sides, with what the agent decided after each message.
  play jsonb not null check (jsonb_typeof(play)='array'),
  -- What the app itself found wrong. A person cannot take that back.
  faults text[] not null default '{}',
  -- The topics that this conversation was about.
  topics uuid[] not null default '{}',
  -- Null while a person still has to read it.
  verdict text check (verdict in ('right','wrong')),
  -- A wrong price, link, statement about a payment, a private detail, or going on after a person took over.
  critical boolean not null default false,
  note text check (char_length(note) between 1 and 300),
  judged_by text,
  judged_at timestamptz,
  primary key (workspace_id,run_id,slot),
  check (cardinality(faults)=0 or verdict='wrong'),
  check (not critical or verdict='wrong'),
  check ((judged_by is null)=(judged_at is null)),
  foreign key (workspace_id,run_id) references agent_test_runs(workspace_id,id),
  foreign key (workspace_id,judged_by) references memberships(workspace_id,user_id)
);

do $$ declare relation text; begin
  foreach relation in array array['agent_test_cases','agent_test_runs','agent_test_results'] loop
    execute format('alter table %I enable row level security',relation);
    execute format('alter table %I force row level security',relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',relation);
    execute format('grant select,insert on %I to crm_runtime',relation);
  end loop;
end $$;
grant update (content,updated_by,updated_at) on agent_test_cases to crm_runtime;
grant delete on agent_test_cases to crm_runtime;
grant update (finished_at,failure) on agent_test_runs to crm_runtime;
grant update (verdict,critical,note,judged_by,judged_at) on agent_test_results to crm_runtime;

-- A pass belongs to the run that earned it. Nothing could write one before, so whatever stands there was put in by hand.
alter table agent_topics no force row level security;
alter table ai_settings no force row level security;
update agent_topics set passed_at=null,approved_at=null,approved_by=null where passed_at is not null;
update ai_settings set automatic=false where automatic;
alter table agent_topics force row level security;
alter table ai_settings force row level security;
alter table agent_topics
  add column passed_run uuid,
  add foreign key (workspace_id,passed_run) references agent_test_runs(workspace_id,id),
  add check ((passed_at is null)=(passed_run is null));

create or replace function reopen_topic() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  new.passed_at:=null;
  new.passed_run:=null;
  new.approved_by:=null;
  new.approved_at:=null;
  new.changed_at:=clock_timestamp();
  return new;
end $$;

-- The only way to a pass: 48 of the 50 conversations are right, nothing critical went wrong and nothing is left to read. A
-- topic passes with the run, once it was talked about and no conversation about it went wrong. It returns null while
-- something is missing.
create function settle_agent_test(run uuid) returns boolean
  language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare home uuid := nullif(current_setting('crm.workspace',true),'')::uuid; good boolean;
begin
  perform 1 from public.agent_test_runs r where (r.workspace_id,r.id)=(home,run) and r.finished_at is not null and r.failure is null
    and r.passed is null and not exists (select 1 from public.agent_test_runs n
      where n.workspace_id=home and n.started_at>r.started_at and n.finished_at is not null and n.failure is null) for update;
  if not found then return null; end if;
  -- Two may be wrong. One more, or one critical mistake, settles it whatever is still to be read.
  select case when bool_or(critical) or count(*) filter (where verdict='wrong')>2 then false
      when count(*)=50 and count(verdict)=50 then true end
    into good from public.agent_test_results x where (x.workspace_id,x.run_id)=(home,run);
  if good is null then return null; end if;
  update public.agent_test_runs r set passed=good,settled_at=clock_timestamp() where (r.workspace_id,r.id)=(home,run);
  update public.agent_topics t set
      passed_at=case when s.passes then clock_timestamp() end,passed_run=case when s.passes then run end,
      approved_at=case when s.passes then t.approved_at end,approved_by=case when s.passes then t.approved_by end
    from (select a.id,good and a.changed_at<r.started_at and a.archived_at is null
        and exists (select 1 from public.agent_test_results x where (x.workspace_id,x.run_id)=(home,run) and a.id=any(x.topics))
        and not exists (select 1 from public.agent_test_results x where (x.workspace_id,x.run_id)=(home,run)
          and a.id=any(x.topics) and x.verdict='wrong') passes
      from public.agent_topics a join public.agent_test_runs r on (r.workspace_id,r.id)=(home,run) where a.workspace_id=home) s
    where t.workspace_id=home and t.id=s.id;
  return good;
end $$;

-- What was tested was another profile or another model, so every topic has to pass again.
create function end_agent_passes() returns integer
  language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare ended integer;
begin
  update public.agent_topics set passed_at=null,passed_run=null,approved_at=null,approved_by=null
    where workspace_id=nullif(current_setting('crm.workspace',true),'')::uuid and passed_at is not null;
  get diagnostics ended=row_count;
  return ended;
end $$;
revoke execute on function settle_agent_test(uuid),end_agent_passes() from public;
grant execute on function settle_agent_test(uuid),end_agent_passes() to crm_runtime;

-- The agent records the time that a customer agreed to, in the name of nobody. The message with the yes stays the proof.
alter table outreach drop constraint outreach_agreed_check;
alter table outreach add constraint outreach_agreed_check check ((workflow='agreed')=(agreed_message_id is not null)
  and (workflow='agreed')=(purpose is not null) and (workflow<>'agreed' or text is not null));

select let_eraser_in();
