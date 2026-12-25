-- Who had a chat, and from when. Reports work out from it how long the customer waited in the shared queue and
-- with each person, so a line is never changed.
create table conversation_transfers (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  conversation_id uuid not null,
  -- The clock and not the start of the transaction. Two changes wait for one lock, and this keeps their order.
  at timestamptz not null default clock_timestamp(),
  -- Nobody means the shared queue.
  from_user text,
  to_user text,
  from_team uuid,
  to_team uuid,
  -- Empty for what the app decides by itself.
  by_user text,
  -- 'carried_over' is a chat from before this log. Nothing says who had it earlier than that.
  cause text not null check (cause in
    ('taken','replied','taken_over','assigned','handed_over','returned','routed','staff_left','topic','team','carried_over')),
  -- The reason in a person's own words. It is a private note in the chat, so it goes when the customer is forgotten.
  note_id uuid,
  primary key (workspace_id,id),
  unique (workspace_id,conversation_id,at),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id),
  foreign key (workspace_id,from_user) references memberships(workspace_id,user_id),
  foreign key (workspace_id,to_user) references memberships(workspace_id,user_id),
  foreign key (workspace_id,by_user) references memberships(workspace_id,user_id),
  foreign key (workspace_id,from_team) references teams(workspace_id,id),
  foreign key (workspace_id,to_team) references teams(workspace_id,id),
  foreign key (workspace_id,note_id) references messages(workspace_id,id),
  check (cause not in ('taken_over','handed_over','returned') or note_id is not null),
  check (cause='carried_over' or from_user is distinct from to_user or from_team is distinct from to_team)
);

-- A non-superuser owner is also subject to forced row security, which would hide every row from this.
alter table conversations no force row level security;
alter table tenant_audit no force row level security;
insert into conversation_transfers (workspace_id,conversation_id,to_user,to_team,cause,at)
  select c.workspace_id,c.id,c.assignee,c.team_id,'carried_over',
    case when c.assignee is not null then coalesce(c.assigned_at,a.occurred_at,c.created_at)
      -- The log says when it went back to the queue, or else only that somebody had it once.
      when a.detail->'after' ? 'assignee' and a.detail->'after'->>'assignee' is null then a.occurred_at
      else now() end
  from conversations c left join lateral (select l.occurred_at,l.detail from tenant_audit l
    where l.workspace_id=c.workspace_id and l.subject=c.id::text
      and l.action in ('conversation.taken','conversation.assigned','conversation.routed')
    order by l.occurred_at desc,l.id desc limit 1) a on true
  where c.assignee is not null or a.occurred_at is not null;
alter table conversations force row level security;
alter table tenant_audit force row level security;

alter table conversation_transfers enable row level security;
alter table conversation_transfers force row level security;
create policy workspace_scope on conversation_transfers to crm_runtime
  using (workspace_id::text=current_setting('crm.workspace',true))
  with check (workspace_id::text=current_setting('crm.workspace',true));
grant select,insert on conversation_transfers to crm_runtime;
select let_eraser_in();
