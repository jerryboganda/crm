-- What the business asks of a good reply, in its own words. A version never changes, so an old reply is still judged by
-- the one in force when it was sent. A rule keeps its id from version to version.
create table quality_guides (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  version integer not null check (version > 0),
  rules jsonb not null check (jsonb_typeof(rules)='array' and jsonb_array_length(rules) between 1 and 30),
  published_by text not null,
  published_at timestamptz not null default clock_timestamp(),
  primary key (workspace_id,id),
  unique (workspace_id,version),
  foreign key (workspace_id,published_by) references memberships(workspace_id,user_id)
);

-- Shares in percent. Nothing is drawn until the business sets one.
create table quality_settings (
  workspace_id uuid primary key references workspaces(id),
  staff_share integer not null default 0 check (staff_share between 0 and 100),
  agent_share integer not null default 0 check (agent_share between 0 and 100),
  -- How many of the replies that the rules check are also read by the AI service.
  check_share integer not null default 100 check (check_share between 0 and 100),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  foreign key (workspace_id,updated_by) references memberships(workspace_id,user_id)
);

do $$ declare relation text; begin
  foreach relation in array array['quality_guides','quality_settings'] loop
    execute format('alter table %I enable row level security',relation);
    execute format('alter table %I force row level security',relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',relation);
    execute format('grant select,insert on %I to crm_runtime',relation);
  end loop;
end $$;
grant update (staff_share,agent_share,check_share,updated_by,updated_at) on quality_settings to crm_runtime;

-- A drawn reply waits for a person whether or not the automatic checks are on. Until those look at it, it is only drawn.
alter table message_checks drop constraint message_checks_state_check;
alter table message_checks add constraint message_checks_state_check check (state in ('drawn','waiting','partial','done'));
alter table message_checks
  add column drawn_at timestamptz,
  add column cleared_reason text check (char_length(cleared_reason) between 1 and 500),
  add check (state<>'drawn' or drawn_at is not null),
  add check (cleared_reason is null or cleared_at is not null);
create index message_checks_drawn on message_checks(workspace_id,message_id) where drawn_at is not null and cleared_at is null;
grant update (medium,cleared_reason) on message_checks to crm_runtime;
-- A trial finding about a drawn reply counts once a supervisor confirms it.
grant update (silent) on reviews to crm_runtime;

alter table reviews drop constraint reviews_category_check;
alter table reviews add constraint reviews_category_check check (category in
  ('price','currency','discount','expiry','condition','eligibility','promise','link','guide'));
alter table review_decisions drop constraint review_decisions_decision_check;
alter table review_decisions add constraint review_decisions_decision_check check (decision in
  ('accepted','amended','dismissed','reopened','answered','upheld'));
alter table review_decisions
  -- The guide in force when the reply was sent. Without a rule, whoever decided said that none of them covers it.
  add column guide_id uuid,
  add column rule_id uuid,
  add check (rule_id is null or guide_id is not null),
  add foreign key (workspace_id,guide_id) references quality_guides(workspace_id,id);
create index review_decisions_answered on review_decisions(workspace_id,review_id) where decision='answered';

-- Runs once a reply has really left. Demo messages have no delivery state and count as sent. A message that a colleague
-- planned counts as that colleague's. The agent's own replies are checked only when they are drawn, and texts that a
-- workflow sends by itself are nobody's reply.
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
      and exists (select 1 from public.ai_settings s where s.workspace_id=new.workspace_id and s.checks<>'off' and s.paused_at is null)
      and not exists (select 1 from public.message_checks c
        where (c.workspace_id,c.message_id)=(new.workspace_id,new.id) and c.state<>'drawn')) then
    insert into public.jobs (workspace_id,kind,subject) values (new.workspace_id,'reply.check',new.id)
      on conflict (workspace_id,kind,subject) do nothing;
  end if;
  return null;
end $$;
drop trigger reply_check_new on messages;
create trigger reply_check_new after insert on messages for each row
  when (new.direction='outgoing' and (not new.automated or new.by_ai or new.actor is not null) and not new.imported
    and (new.state is null or new.state in ('sent','delivered','read')))
  execute function queue_reply_check();
drop trigger reply_check_sent on messages;
create trigger reply_check_sent after update of state on messages for each row
  when (new.direction='outgoing' and (not new.automated or new.by_ai or new.actor is not null) and not new.imported
    and new.state in ('sent','delivered','read') and old.state is distinct from new.state)
  execute function queue_reply_check();

create trigger live_sample after insert or update of cleared_at on message_checks
  for each row when (new.drawn_at is not null) execute function announce_change('conversation','conversation_id');

-- What a reply was compared with can name what the customer was offered.
create function forget_reply_checks() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  update public.message_checks k set compared='[]',cleared_reason=case when k.cleared_reason is not null then '[erased]' end
    from public.conversations c
    where k.workspace_id=new.workspace_id and (c.workspace_id,c.id)=(k.workspace_id,k.conversation_id) and c.contact_id=new.id;
  return null;
end $$;
create trigger forget_reply_checks after update of erased_at on contacts for each row
  when (new.erased_at is not null) execute function forget_reply_checks();
-- A restore runs with triggers off and then forgets everybody again who was erased since the backup.
alter table contacts enable always trigger forget_reply_checks;

select let_eraser_in();
