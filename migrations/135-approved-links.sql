-- Beside the address of a topic, the only ones a suggested reply may carry. Every version stays, as with approved answers.
create table approved_links (
  workspace_id uuid not null references workspaces(id),
  id uuid not null,
  link_id uuid not null,
  version integer not null check (version > 0),
  -- A test that finds the right level, the place to open an account, or anything else.
  purpose text not null check (purpose in ('level','account','other')),
  title text not null check (char_length(title) between 1 and 200),
  url text not null check (char_length(url) <= 500 and url like 'https://%'),
  language text not null check (language in ('en','ar','both')),
  -- What the customer needs before it works.
  needs text check (char_length(needs) between 1 and 1000),
  product_id uuid,
  source text check (char_length(source) between 1 and 200),
  valid_from timestamptz not null,
  valid_until timestamptz,
  approved_by text not null,
  approved_at timestamptz not null,
  retired_at timestamptz,
  primary key (workspace_id,id),
  unique (workspace_id,link_id,version),
  foreign key (workspace_id,product_id) references products(workspace_id,id),
  foreign key (workspace_id,approved_by) references memberships(workspace_id,user_id)
);
create unique index approved_links_current on approved_links(workspace_id,link_id) where retired_at is null;

alter table approved_links enable row level security;
alter table approved_links force row level security;
create policy workspace_scope on approved_links to crm_runtime
  using (workspace_id::text=current_setting('crm.workspace',true))
  with check (workspace_id::text=current_setting('crm.workspace',true));
grant select,insert on approved_links to crm_runtime;
grant update (retired_at) on approved_links to crm_runtime;

select let_eraser_in();
