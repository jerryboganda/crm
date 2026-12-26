-- Who looked at what, once for each person, record and quarter of an hour. It holds ids and no words, so it stays
-- small and nothing has to be blanked in it when a customer is erased.
create table record_views (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  -- A person, or `key:` and the id of the key that a client's program used.
  viewer text not null check (length(viewer) between 1 and 200),
  kind text not null check (kind in ('customer','conversation','file','export','list')),
  -- The id of the record, or the name of the list.
  subject text not null check (length(subject) between 1 and 60),
  viewed_at timestamptz not null default now(),
  quarter timestamptz not null default date_bin('15 minutes',now(),timestamptz '2000-01-01 00:00:00+00'),
  primary key (workspace_id,id),
  unique (workspace_id,viewer,kind,subject,quarter)
);
create index record_views_newest on record_views(workspace_id,viewed_at desc,id desc);
create index record_views_subject on record_views(workspace_id,subject,viewed_at desc);
alter table record_views enable row level security;
alter table record_views force row level security;
create policy workspace_scope on record_views to crm_runtime using (workspace_id::text=current_setting('crm.workspace',true))
  with check (workspace_id::text=current_setting('crm.workspace',true));
-- Nothing changes a line. Only the end of its time removes one.
grant select,insert,delete on record_views to crm_runtime;

-- This one always has an end, because the list says where staff have been.
alter table retention_rules add column views_months integer not null default 6 check (views_months between 1 and 24);

select let_eraser_in();
