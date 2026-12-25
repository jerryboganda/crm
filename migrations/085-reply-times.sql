-- How long customers wait for a person. The waits themselves are worked out from the messages, in `src/waits.ts`.

-- The opening hours and the target a business had before it changed them. A wait that ended earlier is judged by what
-- held then. The settings of today stand in `workspaces`.
create table reply_policies (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  until timestamptz not null default clock_timestamp(),
  time_zone text not null,
  policy jsonb not null,
  primary key (workspace_id,id),
  unique (workspace_id,until)
);
alter table reply_policies enable row level security;
alter table reply_policies force row level security;
create policy workspace_scope on reply_policies to crm_runtime
  using (workspace_id::text=current_setting('crm.workspace',true))
  with check (workspace_id::text=current_setting('crm.workspace',true));
grant select,insert on reply_policies to crm_runtime;

create function keep_reply_policy() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  insert into public.reply_policies (workspace_id,time_zone,policy) values (old.id,old.time_zone,old.escalation_policy);
  return null;
end $$;
create trigger reply_policy_kept after update of time_zone,escalation_policy on workspaces for each row
  when (old.time_zone<>new.time_zone or old.escalation_policy-'warningMinutes'-'reassign'
    is distinct from new.escalation_policy-'warningMinutes'-'reassign')
  execute function keep_reply_policy();

-- A business that starts today answers within five working minutes. The others keep the times they work with.
alter table workspaces alter column escalation_policy set default
  '{"hours":[{"day":1,"opens":"09:00","closes":"17:00"},{"day":2,"opens":"09:00","closes":"17:00"},{"day":3,"opens":"09:00","closes":"17:00"},{"day":4,"opens":"09:00","closes":"17:00"},{"day":5,"opens":"09:00","closes":"17:00"}],"holidays":[],"warningMinutes":3,"escalationMinutes":5}';

-- A message without a state was never meant to leave this app, or came from outside after it had left.
create function has_left(state text) returns boolean language sql immutable set search_path=pg_catalog as $$
  select coalesce(state,'sent') in ('sent','delivered','read')
$$;

-- A reply the provider refused can be sent again. `attempted_at` stays, because the message server is searched back to it.
alter table messages add column resent_at timestamptz;
-- An agent asks for a person by saying that the customer's message needs an answer after all.
grant update (resent_at,needs_answer) on messages to crm_runtime;

-- What AI wrote is not a person's answer, whoever or whatever sent it.
create or replace function waiting_from(workspace uuid,conversation uuid,settled bigint) returns timestamptz
  language sql stable set search_path=pg_catalog,public,pg_temp as $$
    select min(m.created_at) from public.messages m
      where (m.workspace_id,m.conversation_id)=(workspace,conversation) and m.direction='incoming' and not m.imported
      and m.needs_answer and m.arrival>coalesce(settled,0)
      and m.created_at>coalesce((select max(o.created_at) from public.messages o
        where (o.workspace_id,o.conversation_id)=(workspace,conversation) and o.direction='outgoing'
          and not o.automated and not o.by_ai and not o.imported and o.state is distinct from 'failed'),'-infinity')
  $$;

-- The queue leaves out a chat as soon as somebody has written the answer. The customer waits until it has really left,
-- and so do the warnings.
create function unanswered_from(workspace uuid,conversation uuid,settled bigint) returns timestamptz
  language sql stable set search_path=pg_catalog,public,pg_temp as $$
    select min(m.created_at) from public.messages m
      where (m.workspace_id,m.conversation_id)=(workspace,conversation) and m.direction='incoming' and not m.imported
      and m.needs_answer and m.arrival>coalesce(settled,0)
      and m.created_at>coalesce((select max(o.created_at) from public.messages o
        where (o.workspace_id,o.conversation_id)=(workspace,conversation) and o.direction='outgoing'
          and not o.automated and not o.by_ai and not o.imported and public.has_left(o.state)),'-infinity')
  $$;

create or replace function sync_conversation_activity() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare answered timestamptz;
begin
  -- The lock comes first so the update below sees messages committed while waiting.
  perform 1 from public.conversations
    where (workspace_id,id)=(new.workspace_id,new.conversation_id) for no key update;
  select min(created_at) into answered from public.messages m
    where (m.workspace_id,m.conversation_id)=(new.workspace_id,new.conversation_id) and m.direction='outgoing'
      and not m.automated and not m.by_ai and not m.imported and m.state is distinct from 'failed';
  update public.conversations c set
    last_message_at=greatest(c.last_message_at,new.created_at),
    first_reply_at=answered,
    -- Either side writing again opens the matter again, and so does asking for a person since it was closed.
    resolved_at=case when not new.imported and not new.automated and new.needs_answer and (tg_op='INSERT'
      or not old.needs_answer and new.arrival>coalesce(c.resolved_arrival,0)) then null else c.resolved_at end,
    waiting_since=public.waiting_from(c.workspace_id,c.id,c.resolved_arrival)
    where (c.workspace_id,c.id)=(new.workspace_id,new.conversation_id);
  return null;
end $$;

create or replace function sync_inbox_escalation() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare waiting timestamptz;
begin
  -- The activity trigger runs first and locks the conversation. A reply that leaves changes nothing there, so lock here too.
  perform 1 from public.conversations
    where (workspace_id,id)=(new.workspace_id,new.conversation_id) for no key update;
  select public.unanswered_from(c.workspace_id,c.id,c.resolved_arrival) into waiting from public.conversations c
    where (c.workspace_id,c.id)=(new.workspace_id,new.conversation_id);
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

-- Asking for a person marks the customer's message as one that needs an answer, and the wait begins.
drop trigger conversation_activity_corrected on messages;
create trigger conversation_activity_corrected after update of state,imported,needs_answer on messages
  for each row when ((old.state='failed') is distinct from (new.state='failed') or old.imported<>new.imported
    or old.needs_answer<>new.needs_answer) execute function sync_conversation_activity();
drop trigger inbox_escalation_corrected on messages;
create trigger inbox_escalation_corrected after update of state,imported,needs_answer on messages
  for each row when (new.direction in ('incoming','outgoing') and (has_left(old.state)<>has_left(new.state)
    or old.imported<>new.imported or old.needs_answer<>new.needs_answer)) execute function sync_inbox_escalation();

-- The clock used to stop as soon as a reply was written. One that is still leaving may fail, and its customer waits on.
alter table conversations no force row level security;
alter table messages no force row level security;
alter table inbox_escalations no force row level security;
insert into inbox_escalations (workspace_id,conversation_id,waiting_since,due_at)
  select c.workspace_id,c.id,since,since from conversations c
    cross join unanswered_from(c.workspace_id,c.id,c.resolved_arrival) since
    where c.last_message_at>now()-interval '1 day' and since is not null
  on conflict do nothing;
alter table conversations force row level security;
alter table messages force row level security;
alter table inbox_escalations force row level security;

-- A warning is about one wait. It goes when that wait ends, however it ended.
create function settle_reply_notices() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  update public.notifications set read_at=now() where (workspace_id,conversation_id)=(old.workspace_id,old.conversation_id)
    and kind in ('reply-due','reply-overdue') and read_at is null;
  return null;
end $$;
create trigger reply_notices_settled after delete on inbox_escalations
  for each row execute function settle_reply_notices();
create trigger reply_notices_renewed after update of waiting_since on inbox_escalations
  for each row when (old.waiting_since<>new.waiting_since) execute function settle_reply_notices();
create unique index notifications_reply on notifications(workspace_id,user_id,kind,conversation_id)
  where read_at is null and kind in ('reply-due','reply-overdue');
create index notifications_of_chat on notifications(workspace_id,conversation_id) where read_at is null;

-- 'overdue' is a chat that went to somebody else because its reply was late.
alter table conversation_transfers drop constraint conversation_transfers_cause_check;
alter table conversation_transfers add constraint conversation_transfers_cause_check check (cause in
  ('taken','replied','taken_over','assigned','handed_over','returned','routed','overdue','staff_left','topic','team','carried_over'));

select let_eraser_in();
