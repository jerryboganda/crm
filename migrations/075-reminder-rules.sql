-- A business says when to write to its customers: some days before or after a date it keeps about them, the end of what
-- they paid for, or an offer that is still unpaid. One rule has one or more steps.
create table reminder_rules (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  trigger text not null check (trigger in ('date','access-end','unpaid')),
  field_id uuid,
  -- Whether a payment since the date was written down makes the reminder pointless. The other two always end with one.
  until_paid boolean not null default true,
  channels uuid[] not null default '{}',
  -- Only moments after this one count, so switching on never writes about something that has passed.
  enabled_at timestamptz,
  updated_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- What it planned still points at it.
  removed_at timestamptz,
  primary key (workspace_id,id),
  foreign key (workspace_id,field_id) references custom_fields(workspace_id,id),
  foreign key (workspace_id,updated_by) references memberships(workspace_id,user_id),
  check ((trigger='date')=(field_id is not null)),
  check (removed_at is null or enabled_at is null)
);
create index reminder_rules_by_field on reminder_rules(workspace_id,field_id) where field_id is not null;

create table reminder_steps (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  rule_id uuid not null,
  -- Days from the date. Below zero is before it.
  days integer not null check (days between -365 and 365),
  -- On the clock of the customer.
  at time not null,
  acts text not null check (acts in ('send','task')),
  -- What the customer reads, or what the task tells staff to do.
  text_en text not null check (char_length(text_en) between 1 and 1000),
  text_ar text not null check (char_length(text_ar) between 1 and 1000),
  templates jsonb not null default '{}',
  removed_at timestamptz,
  primary key (workspace_id,id),
  foreign key (workspace_id,rule_id) references reminder_rules(workspace_id,id)
);
create index reminder_steps_by_rule on reminder_steps(workspace_id,rule_id);

do $$ declare item text; begin
  foreach item in array array['reminder_rules','reminder_steps'] loop
    execute format('alter table %I enable row level security',item);
    execute format('alter table %I force row level security',item);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',item);
    execute format('grant select,insert on %I to crm_runtime',item);
  end loop;
end $$;
grant update (name,field_id,until_paid,channels,enabled_at,updated_by,updated_at,removed_at) on reminder_rules to crm_runtime;
grant update (days,at,acts,text_en,text_ar,templates,removed_at) on reminder_steps to crm_runtime;

alter table outreach
  -- The step of a rule that planned this. `send_key` names the step, the customer and the date it was planned for.
  add column step_id uuid,
  -- What the customer agreed to be written about, in the words of staff, and the message in which they did.
  add column purpose text check (char_length(purpose) between 1 and 200),
  add column agreed_message_id uuid,
  -- The clock that the time was chosen on.
  add column time_zone text check (time_zone ~ '^[A-Za-z][A-Za-z0-9_+/-]{0,63}$'),
  add foreign key (workspace_id,step_id) references reminder_steps(workspace_id,id),
  add foreign key (workspace_id,agreed_message_id) references messages(workspace_id,id),
  drop constraint outreach_workflow_check,
  add constraint outreach_workflow_check check (workflow in
    ('unanswered','interested','offer-sent','awaiting-payment','abandoned-checkout','survey','manual','broadcast','rule','agreed')),
  add constraint outreach_rule_check check ((workflow='rule')=(step_id is not null)),
  add constraint outreach_agreed_check check ((workflow='agreed')=(agreed_message_id is not null) and (workflow='agreed')=(purpose is not null)
    and (workflow<>'agreed' or (text is not null and created_by is not null)));
create index outreach_by_step on outreach(workspace_id,step_id) where step_id is not null;
-- One chat never holds two. For a customer with several chats the app looks at all of them, one request at a time.
create unique index outreach_agreed_once on outreach(workspace_id,conversation_id) where workflow='agreed' and state='scheduled';
-- A reminder that comes back after a date was changed back is read in the chat that is newest then.
grant update (conversation_id,opportunity_id,time_zone) on outreach to crm_runtime;

grant select (workspace_id,enabled_at) on reminder_rules to crm_schedule_reader;
create policy dispatch_read on reminder_rules for select to crm_schedule_reader using (true);
create or replace function outreach_workspaces() returns table (workspace_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.workspace_id from public.outreach_workflows w where w.enabled_at is not null and w.kind<>'survey'
    union select r.workspace_id from public.reminder_rules r where r.enabled_at is not null
    union select o.workspace_id from public.outreach o where o.state='scheduled' and o.due_at<now()-interval '10 minutes'
    union select b.workspace_id from public.broadcasts b where b.approved_at is not null and b.planned_at is null
      and b.stopped_at is null and greatest(b.due_at,b.approved_at)<now()-interval '10 minutes'
  $$;

-- `forget_customer` empties the words. The purpose and the date in the name of a reminder say something about a person too.
create function forget_reminders() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  update public.outreach o set purpose=case when o.purpose is not null then '[erased]' end,time_zone=null,
      send_key=case when o.workflow='rule' then 'erased:'||o.id else o.send_key end
    from public.conversations c where o.workspace_id=new.workspace_id and o.workflow in ('rule','agreed')
      and (c.workspace_id,c.id)=(o.workspace_id,o.conversation_id) and c.contact_id=new.id;
  return null;
end $$;
create trigger forget_reminders after update of erased_at on contacts for each row
  when (new.erased_at is not null) execute function forget_reminders();
-- A restore runs with triggers off and then forgets everybody again who was erased since the backup.
alter table contacts enable always trigger forget_reminders;

select let_eraser_in();
