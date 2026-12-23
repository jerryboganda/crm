alter table integrations
  add column endpoint text check (char_length(endpoint) between 8 and 500),
  add column payment_link text check (char_length(payment_link) between 8 and 500),
  add column sync_cursor text check (char_length(sync_cursor) between 1 and 500),
  add column synced_at timestamptz,
  add column sync_failure text check (char_length(sync_failure) <= 60);

alter table workspaces add column fulfil_minutes integer not null default 60 check (fulfil_minutes between 5 and 43200);

alter table tenant_audit add column detail jsonb;

alter table products
  add column stock integer check (stock >= 0),
  add column needs_dispatch boolean not null default false,
  add column price_until timestamptz,
  add column inclusions text[] not null default '{}' check (cardinality(inclusions) <= 20),
  -- Set when the business's own site owns this item. Its price and stock then change there, not here.
  add column source_id uuid,
  add foreign key (workspace_id,source_id) references integrations(workspace_id,id);

alter table quotes
  add column kind text not null default 'initial' check (kind in ('initial','renewal','top_up')),
  add column delivery_amount integer not null default 0 check (delivery_amount >= 0),
  add column deliver_to text check (char_length(deliver_to) between 1 and 500),
  add column regular_amount integer check (regular_amount > 0),
  add column region text check (char_length(region) between 1 and 60),
  add column inclusions text[] not null default '{}',
  add column checked_at timestamptz not null default now(),
  add column source_id uuid,
  add column checkout_url text check (char_length(checkout_url) between 8 and 2000),
  add foreign key (workspace_id,source_id) references integrations(workspace_id,id);

create table quote_lines (
  workspace_id uuid not null,
  quote_id uuid not null,
  position smallint not null check (position between 1 and 20),
  product_id uuid,
  sku text,
  name text not null,
  -- Unknown when a website reports one total for several items.
  unit_amount integer check (unit_amount > 0),
  quantity integer not null check (quantity between 1 and 1000),
  needs_dispatch boolean not null default false,
  primary key (workspace_id,quote_id,position),
  foreign key (workspace_id,quote_id) references quotes(workspace_id,id),
  foreign key (workspace_id,product_id) references products(workspace_id,id)
);
create index quote_lines_by_product on quote_lines(workspace_id,product_id);

alter table quotes no force row level security;
alter table products no force row level security;
insert into quote_lines (workspace_id,quote_id,position,product_id,sku,name,unit_amount,quantity)
  select q.workspace_id,q.id,1,q.product_id,p.sku,q.name,q.amount,1 from quotes q
    join products p on (p.workspace_id,p.id)=(q.workspace_id,q.product_id);
alter table quotes force row level security;
alter table products force row level security;
alter table quotes drop column product_id;

create table touches (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  conversation_id uuid not null,
  source text not null check (char_length(source) between 1 and 60),
  medium text check (char_length(medium) between 1 and 60),
  campaign text check (char_length(campaign) between 1 and 200),
  campaign_ref text check (char_length(campaign_ref) between 1 and 200),
  click_id text check (char_length(click_id) between 1 and 500),
  landing text check (char_length(landing) between 1 and 500),
  -- How sure this is: a platform said so, a link tag said so, or a person was told.
  evidence text not null check (evidence in ('platform','link','told')),
  recorded_by text,
  occurred_at timestamptz not null,
  primary key (workspace_id,id),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id),
  foreign key (workspace_id,recorded_by) references memberships(workspace_id,user_id)
);
create index touches_by_conversation on touches(workspace_id,conversation_id,occurred_at,id);

alter table orders
  add column origin text not null default 'checkout' check (origin in ('checkout','merchant','manual')),
  add column parent_ref text,
  add column touch_id uuid,
  add column opened_at timestamptz,
  add column access_due_at timestamptz,
  add column access_until timestamptz,
  add column access_ended_at timestamptz,
  add column dispatched_at timestamptz,
  add column carrier text check (char_length(carrier) between 1 and 80),
  add column tracking text check (char_length(tracking) between 1 and 200),
  add foreign key (workspace_id,parent_ref) references orders(workspace_id,ref),
  add foreign key (workspace_id,touch_id) references touches(workspace_id,id);
create index orders_by_ref on orders(ref);
create index orders_settled on orders(workspace_id,settled_at);

alter table refunds add column refunded_at timestamptz not null default now();

create table stock_moves (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  product_id uuid not null,
  change integer not null check (change <> 0),
  reason text not null check (reason in ('counted','sold','returned')),
  ref text,
  actor text,
  moved_at timestamptz not null default now(),
  primary key (workspace_id,id),
  foreign key (workspace_id,product_id) references products(workspace_id,id),
  foreign key (workspace_id,ref) references orders(workspace_id,ref)
);
create index stock_moves_by_product on stock_moves(workspace_id,product_id,moved_at desc);

create table customer_accounts (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  integration_id uuid not null,
  contact_id uuid not null,
  external_id text not null check (char_length(external_id) between 1 and 120),
  hint text check (char_length(hint) between 1 and 120),
  method text not null check (method in ('sign-in','email')),
  linked_by text,
  linked_at timestamptz not null default now(),
  unlinked_at timestamptz,
  primary key (workspace_id,id),
  foreign key (workspace_id,integration_id) references integrations(workspace_id,id),
  foreign key (workspace_id,contact_id) references contacts(workspace_id,id)
);
create unique index customer_accounts_active on customer_accounts(workspace_id,integration_id,external_id)
  where unlinked_at is null;
create index customer_accounts_by_contact on customer_accounts(workspace_id,contact_id) where unlinked_at is null;

create table account_requests (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  integration_id uuid not null,
  contact_id uuid not null,
  digest text not null check (digest ~ '^[a-f0-9]{64}$'),
  expected_id text check (char_length(expected_id) between 1 and 120),
  requested_by text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now()+interval '24 hours',
  used_at timestamptz,
  primary key (workspace_id,id),
  unique (workspace_id,digest),
  foreign key (workspace_id,integration_id) references integrations(workspace_id,id),
  foreign key (workspace_id,contact_id) references contacts(workspace_id,id),
  foreign key (workspace_id,requested_by) references memberships(workspace_id,user_id)
);

create table manual_payments (
  workspace_id uuid not null,
  id uuid not null,
  ref text not null,
  method text not null check (method in ('bank','cash','card','wallet','other')),
  reference text not null check (char_length(reference) between 3 and 120),
  paid_at timestamptz not null,
  note text check (char_length(note) between 1 and 1000),
  recorded_by text not null,
  recorded_at timestamptz not null default now(),
  state text not null default 'waiting' check (state in ('waiting','approved','rejected')),
  reviewed_by text,
  reviewed_at timestamptz,
  reason text check (char_length(reason) between 1 and 500),
  primary key (workspace_id,id),
  check ((state='waiting') = (reviewed_by is null) and (state='waiting') = (reviewed_at is null)),
  foreign key (workspace_id,ref) references orders(workspace_id,ref),
  foreign key (workspace_id,recorded_by) references memberships(workspace_id,user_id),
  foreign key (workspace_id,reviewed_by) references memberships(workspace_id,user_id)
);
create unique index manual_payments_reference on manual_payments(workspace_id,lower(reference)) where state<>'rejected';
create unique index manual_payments_order on manual_payments(workspace_id,ref) where state<>'rejected';

create table sales_issues (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  kind text not null check (kind in ('payment','refund','duplicate','access','stock','account','missing','connection')),
  -- What the issue is about. One open issue per kind and subject, however often the same event arrives.
  subject text not null check (char_length(subject) between 1 and 200),
  code text not null check (char_length(code) between 1 and 60),
  ref text,
  event_id text,
  owner_id text,
  opened_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by text,
  resolution text check (char_length(resolution) between 1 and 500),
  primary key (workspace_id,id),
  foreign key (workspace_id,ref) references orders(workspace_id,ref),
  foreign key (workspace_id,event_id) references merchant_events(workspace_id,event_id),
  foreign key (workspace_id,owner_id) references memberships(workspace_id,user_id)
);
create unique index sales_issues_open on sales_issues(workspace_id,kind,subject) where resolved_at is null;
create index sales_issues_queue on sales_issues(workspace_id,opened_at) where resolved_at is null;

alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('mention','assigned','unassigned','failed','paid','access'));

do $$ declare relation text; begin
  foreach relation in array array['quote_lines','touches','stock_moves','customer_accounts','account_requests','manual_payments','sales_issues'] loop
    execute format('alter table %I enable row level security', relation);
    execute format('alter table %I force row level security', relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text = current_setting(''crm.workspace'',true))', relation);
    execute format('grant select,insert on %I to crm_runtime', relation);
  end loop;
end $$;
grant update (endpoint,payment_link,sync_cursor,synced_at,sync_failure) on integrations to crm_runtime;
grant update (fulfil_minutes) on workspaces to crm_runtime;
grant update (used_at) on account_requests to crm_runtime;
grant update (unlinked_at) on customer_accounts to crm_runtime;
grant update (state,reviewed_by,reviewed_at,reason) on manual_payments to crm_runtime;
grant update (owner_id,resolved_at,resolved_by,resolution) on sales_issues to crm_runtime;
grant delete on opportunity_losses to crm_runtime;

-- A buyer opens a payment page with nothing but its reference, so this lookup spans workspaces and returns an id only.
grant select (workspace_id,ref) on orders to crm_directory_reader;
create policy directory_read on orders for select to crm_directory_reader using (true);
create function checkout_workspace(wanted text) returns uuid
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select o.workspace_id from public.orders o where o.ref=wanted limit 1
  $$;
alter function checkout_workspace(text) owner to crm_directory_reader;
revoke execute on function checkout_workspace(text) from public;
grant execute on function checkout_workspace(text) to crm_runtime;

grant select (endpoint,synced_at) on integrations to crm_schedule_reader;
create function due_reconciliations() returns table (workspace_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select i.workspace_id from public.integrations i where i.kind='commerce' and i.status='active'
      and (i.synced_at is null or i.synced_at<now()-interval '1 day') limit 200
  $$;
alter function due_reconciliations() owner to crm_schedule_reader;
revoke execute on function due_reconciliations() from public;
grant execute on function due_reconciliations() to crm_runtime;

create trigger live_order after insert or update of status,refunded,sent_at,dispatched_at,access_ended_at on orders
  for each row execute function announce_change('sale','conversation_id');
create trigger live_issue after insert or update of resolved_at on sales_issues
  for each row execute function announce_change('sale','conversation_id');
create trigger live_payment after insert or update of state on manual_payments
  for each row execute function announce_change('sale','conversation_id');
create trigger live_account after insert or update of unlinked_at on customer_accounts
  for each row execute function announce_change('sale','conversation_id');
create trigger live_deal after insert or update of stage on opportunities
  for each row execute function announce_change('sale','conversation_id');
