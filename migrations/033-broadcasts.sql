create table broadcasts (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 140),
  -- Empty for practice chats, which send nothing outside.
  channel_id uuid,
  audience jsonb not null,
  text_en text check (char_length(text_en) between 1 and 1000),
  text_ar text check (char_length(text_ar) between 1 and 1000),
  templates jsonb not null default '{}',
  -- Empty means as soon as an owner agrees.
  due_at timestamptz,
  per_minute integer not null check (per_minute between 1 and 60),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  asked_by text,
  approved_by text,
  approved_at timestamptz,
  started_at timestamptz,
  -- Set once everyone it reaches has a message planned.
  planned_at timestamptz,
  stopped_by text,
  stopped_at timestamptz,
  primary key (workspace_id,id),
  check ((approved_by is null) = (approved_at is null)),
  check (started_at is null or approved_at is not null),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id),
  foreign key (workspace_id,created_by) references memberships(workspace_id,user_id),
  foreign key (workspace_id,asked_by) references memberships(workspace_id,user_id),
  foreign key (workspace_id,approved_by) references memberships(workspace_id,user_id),
  foreign key (workspace_id,stopped_by) references memberships(workspace_id,user_id)
);
create index broadcasts_recent on broadcasts(workspace_id,created_at desc,id);
alter table broadcasts enable row level security;
alter table broadcasts force row level security;
create policy workspace_scope on broadcasts to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select,insert,delete on broadcasts to crm_runtime;
grant update (name,channel_id,audience,text_en,text_ar,templates,due_at,per_minute,updated_at,asked_by,approved_by,
  approved_at,started_at,planned_at,stopped_by,stopped_at) on broadcasts to crm_runtime;
create trigger open_only before update of approved_at on broadcasts for each row when (new.approved_at is not null)
  execute function open_business_only();

alter table outreach
  add column broadcast_id uuid,
  -- Sent to one chosen person before the rest, and left out of the figures.
  add column test boolean not null default false,
  drop constraint outreach_workflow_check,
  add constraint outreach_workflow_check check (workflow in
    ('unanswered','interested','offer-sent','awaiting-payment','abandoned-checkout','survey','manual','broadcast')),
  add constraint outreach_broadcast_check check ((workflow='broadcast') = (broadcast_id is not null)),
  add foreign key (workspace_id,broadcast_id) references broadcasts(workspace_id,id);
create index outreach_by_broadcast on outreach(workspace_id,broadcast_id) where broadcast_id is not null;

create or replace function pause_target(kind text) returns text language sql immutable set search_path=pg_catalog as $$
  select case when kind in ('outreach.send','away.reply','broadcast.start') then 'followups'
    when kind in ('voice.transcribe','reply.check','ai.calibrate') then 'ai'
    when kind='webhook.send' then 'updates' end
$$;

grant select (workspace_id,approved_at,planned_at,stopped_at,due_at) on broadcasts to crm_schedule_reader;
create policy dispatch_read on broadcasts for select to crm_schedule_reader using (true);
create or replace function outreach_workspaces() returns table (workspace_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.workspace_id from public.outreach_workflows w where w.enabled_at is not null and w.kind<>'survey'
    union select o.workspace_id from public.outreach o where o.state='scheduled' and o.due_at<now()-interval '10 minutes'
    union select b.workspace_id from public.broadcasts b where b.approved_at is not null and b.planned_at is null
      and b.stopped_at is null and greatest(b.due_at,b.approved_at)<now()-interval '10 minutes'
  $$;

select let_eraser_in();
