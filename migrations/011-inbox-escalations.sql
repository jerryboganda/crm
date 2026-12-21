alter table workspaces add column escalation_policy jsonb not null default
  '{"hours":[{"day":1,"opens":"09:00","closes":"17:00"},{"day":2,"opens":"09:00","closes":"17:00"},{"day":3,"opens":"09:00","closes":"17:00"},{"day":4,"opens":"09:00","closes":"17:00"},{"day":5,"opens":"09:00","closes":"17:00"}],"holidays":[],"warningMinutes":5,"escalationMinutes":10}';
grant update (escalation_policy) on workspaces to crm_runtime;

create table inbox_escalations (
  workspace_id uuid not null,
  conversation_id uuid not null,
  waiting_since timestamptz not null,
  due_at timestamptz,
  warned_at timestamptz,
  escalated_at timestamptz,
  primary key (workspace_id,conversation_id),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id) on delete cascade
);
create index inbox_escalations_due on inbox_escalations(due_at,workspace_id,conversation_id)
  where due_at is not null;
alter table inbox_escalations enable row level security;
alter table inbox_escalations force row level security;
create policy workspace_scope on inbox_escalations to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select, insert, update, delete on inbox_escalations to crm_runtime;
grant select (workspace_id,conversation_id,due_at) on inbox_escalations to crm_schedule_reader;
create policy dispatch_read on inbox_escalations for select to crm_schedule_reader using (true);

create function due_inbox_escalations(as_of timestamptz) returns table (workspace_id uuid,conversation_id uuid)
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    select j.workspace_id,j.conversation_id from (
      select r.workspace_id,r.conversation_id,r.due_at,
        row_number() over (partition by r.workspace_id order by r.due_at,r.conversation_id) lane_position
      from public.inbox_escalations r where r.due_at <= as_of
    ) j order by j.lane_position,j.due_at,j.workspace_id,j.conversation_id limit 64
  $$;
alter function due_inbox_escalations(timestamptz) owner to crm_schedule_reader;
revoke execute on function due_inbox_escalations(timestamptz) from public;
grant execute on function due_inbox_escalations(timestamptz) to crm_runtime;

create function sync_inbox_escalation() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  -- Serialize inbound messages with replies without conflicting with foreign-key key-share locks.
  perform 1 from public.conversations
    where (workspace_id,id) = (new.workspace_id,new.conversation_id) for no key update;
  if new.direction = 'outgoing' then
    delete from public.inbox_escalations
      where (workspace_id,conversation_id) = (new.workspace_id,new.conversation_id)
        and waiting_since <= new.created_at;
  elsif not exists (
    select 1 from public.messages
      where (workspace_id,conversation_id) = (new.workspace_id,new.conversation_id)
        and direction = 'outgoing' and created_at > new.created_at
  ) then
    insert into public.inbox_escalations (workspace_id,conversation_id,waiting_since,due_at)
      values (new.workspace_id,new.conversation_id,new.created_at,new.created_at)
      on conflict (workspace_id,conversation_id) do nothing;
  end if;
  return null;
end $$;
create trigger inbox_escalation_changed after insert on messages
  for each row when (new.direction in ('incoming','outgoing')) execute function sync_inbox_escalation();
