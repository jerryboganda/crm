-- A task may hang on a chat or on a customer, and nobody has to own it.
alter table tasks
  alter column opportunity_id drop not null,
  alter column owner_id drop not null,
  add column conversation_id uuid,
  add column contact_id uuid,
  add column outcome text check (outcome in ('reached','no_reply','handled','other')),
  add column outcome_note text check (char_length(outcome_note) between 1 and 400),
  add column closed_at timestamptz,
  -- The person who finished or cancelled it. The app closes some by itself.
  add column closed_by text,
  add foreign key (workspace_id,conversation_id) references conversations(workspace_id,id),
  add foreign key (workspace_id,contact_id) references contacts(workspace_id,id),
  add foreign key (workspace_id,closed_by) references memberships(workspace_id,user_id),
  add constraint tasks_belongs_somewhere check (num_nonnulls(opportunity_id,conversation_id,contact_id)=1),
  add constraint tasks_outcome_done check (outcome is null or status='done');
create index tasks_by_opportunity on tasks(workspace_id,opportunity_id);
create index tasks_by_conversation on tasks(workspace_id,conversation_id) where conversation_id is not null;
create index tasks_by_contact on tasks(workspace_id,contact_id) where contact_id is not null;

-- Every other date and owner a task had, who changed it and why.
create table task_changes (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  task_id uuid not null,
  -- Empty for what the app decides by itself.
  actor text,
  changed_at timestamptz not null default now(),
  old_due_at timestamptz not null,
  new_due_at timestamptz not null,
  old_owner text,
  new_owner text,
  -- Null when a person who left had it, and once the customer is erased.
  reason text check (char_length(reason) between 1 and 400),
  primary key (workspace_id,id),
  foreign key (workspace_id,task_id) references tasks(workspace_id,id),
  foreign key (workspace_id,actor) references memberships(workspace_id,user_id),
  foreign key (workspace_id,old_owner) references memberships(workspace_id,user_id),
  foreign key (workspace_id,new_owner) references memberships(workspace_id,user_id),
  check ((old_due_at,old_owner) is distinct from (new_due_at,new_owner))
);
create index task_changes_by_task on task_changes(workspace_id,task_id,changed_at);
alter table task_changes enable row level security;
alter table task_changes force row level security;
create policy workspace_scope on task_changes to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select,insert on task_changes to crm_runtime;

-- The log knows who finished the older ones and when.
alter table tasks no force row level security;
alter table tenant_audit no force row level security;
alter table memberships no force row level security;
update tasks t set closed_at=done.at,closed_by=done.actor from (
  select distinct on (a.workspace_id,a.subject) a.workspace_id,a.subject,a.occurred_at at,m.user_id actor from tenant_audit a
    left join memberships m on (m.workspace_id,m.user_id)=(a.workspace_id,a.actor)
  where a.action='task.completed' order by a.workspace_id,a.subject,a.occurred_at desc
) done where t.workspace_id=done.workspace_id and t.id::text=done.subject and t.status='done';
alter table tasks force row level security;
alter table tenant_audit force row level security;
alter table memberships force row level security;

-- `forget_customer` empties the tasks of deals. This empties the rest, and what staff wrote when they closed or moved one.
create function forget_tasks() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare theirs uuid[];
begin
  select coalesce(array_agg(t.id),'{}') into theirs from public.tasks t
    left join public.opportunities p on (p.workspace_id,p.id)=(t.workspace_id,t.opportunity_id)
    left join public.conversations c on (c.workspace_id,c.id)=(t.workspace_id,coalesce(p.conversation_id,t.conversation_id))
  where t.workspace_id=new.workspace_id and coalesce(c.contact_id,t.contact_id)=new.id;
  update public.tasks set status=case when status='scheduled' then 'cancelled' else status end,note='',outcome_note=null,
      reason=case when closed_by is null then reason end
    where workspace_id=new.workspace_id and id=any(theirs);
  update public.task_changes set reason=null
    where workspace_id=new.workspace_id and task_id=any(theirs) and reason is not null;
  return null;
end $$;
create trigger forget_tasks after update of erased_at on contacts for each row
  when (new.erased_at is not null) execute function forget_tasks();
-- A restore runs with triggers off and then forgets everybody again who was erased since the backup.
alter table contacts enable always trigger forget_tasks;

create trigger live_task after insert or update of status,owner_id,due_at on tasks
  for each row execute function announce_change('sale','conversation_id');

select let_eraser_in();
