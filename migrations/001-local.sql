create table if not exists "user" (
  id text primary key, name text not null, email text not null unique, "emailVerified" boolean not null default false,
  image text, "createdAt" timestamptz not null, "updatedAt" timestamptz not null
);
create table if not exists session (
  id text primary key, token text not null unique, "userId" text not null references "user" on delete cascade,
  "expiresAt" timestamptz not null, "createdAt" timestamptz not null, "updatedAt" timestamptz not null,
  "ipAddress" text, "userAgent" text
);
create table if not exists account (
  id text primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" on delete cascade,
  "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz, scope text, password text, "createdAt" timestamptz not null, "updatedAt" timestamptz not null
);
create table if not exists verification (
  id text primary key, identifier text not null, value text not null, "expiresAt" timestamptz not null,
  "createdAt" timestamptz not null, "updatedAt" timestamptz not null
);

create table if not exists workspaces (
  id uuid primary key, name text not null, locale text not null, currency char(3) not null,
  created_at timestamptz not null default now()
);
create table if not exists memberships (
  workspace_id uuid references workspaces, user_id text references "user",
  role text not null check (role in ('owner', 'manager', 'agent', 'finance')), name text not null,
  revoked_at timestamptz,
  primary key (workspace_id, user_id)
);
create index if not exists memberships_user on memberships(user_id);
create table if not exists invitations (
  workspace_id uuid references workspaces, digest text not null, email text not null,
  role text not null check (role in ('manager','agent','finance')), issuer text not null,
  expires_at timestamptz not null default now()+interval '48 hours', used_at timestamptz,
  primary key (workspace_id,digest), foreign key (workspace_id,issuer) references memberships(workspace_id,user_id)
);
create table if not exists conversations (
  workspace_id uuid references workspaces, id uuid not null, channel text not null, name text not null,
  phone text, assignee text not null, created_at timestamptz not null default now(), primary key (workspace_id, id),
  foreign key (workspace_id, assignee) references memberships(workspace_id, user_id)
);
create table if not exists messages (
  workspace_id uuid not null, id uuid not null, conversation_id uuid not null,
  direction text not null check (direction in ('incoming', 'outgoing', 'note')), actor text,
  text text not null, created_at timestamptz not null default now(), request_id uuid,
  primary key (workspace_id, id), unique (workspace_id, request_id),
  foreign key (workspace_id, conversation_id) references conversations(workspace_id, id)
);
create index if not exists messages_timeline on messages(workspace_id, conversation_id, created_at, id);
create table if not exists opportunities (
  workspace_id uuid not null, id uuid not null, conversation_id uuid not null,
  name text not null, stage text not null default 'New', lost_reason text, sales_owner text,
  created_at timestamptz not null default now(), primary key (workspace_id, id),
  foreign key (workspace_id, conversation_id) references conversations(workspace_id, id),
  foreign key (workspace_id, sales_owner) references memberships(workspace_id, user_id),
  check (stage in ('New', 'Interested', 'Offer sent', 'Awaiting payment', 'Paid', 'Fulfilled', 'Lost'))
);
create table if not exists products (
  workspace_id uuid references workspaces, id uuid not null, sku text not null, name text not null,
  amount integer not null check (amount > 0), currency char(3) not null, active boolean not null default true,
  updated_at timestamptz not null default now(), primary key (workspace_id, id), unique(workspace_id, sku)
);
create table if not exists quotes (
  workspace_id uuid not null, id uuid not null, opportunity_id uuid not null, product_id uuid not null,
  name text not null, amount integer not null check (amount > 0), currency char(3) not null,
  created_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '24 hours',
  primary key (workspace_id, id),
  foreign key (workspace_id, opportunity_id) references opportunities(workspace_id, id),
  foreign key (workspace_id, product_id) references products(workspace_id, id)
);
create table if not exists tasks (
  workspace_id uuid not null, id uuid not null, opportunity_id uuid not null, owner_id text not null,
  due_at timestamptz not null, note text not null, status text not null default 'scheduled', reason text,
  primary key (workspace_id, id),
  foreign key (workspace_id, opportunity_id) references opportunities(workspace_id, id),
  foreign key (workspace_id, owner_id) references memberships(workspace_id, user_id),
  check (status in ('scheduled', 'done', 'cancelled'))
);
create index if not exists tasks_due on tasks(workspace_id, status, due_at);
create table if not exists merchant_events (
  workspace_id uuid references workspaces, event_id text not null, payload jsonb not null,
  received_at timestamptz not null default now(), disposition text not null default 'pending',
  primary key (workspace_id, event_id)
);
create table if not exists orders (
  workspace_id uuid not null, ref text not null, quote_id uuid not null, status text not null default 'awaiting',
  provider_ref text, unique (workspace_id, provider_ref),
  sent_at timestamptz, settled_at timestamptz, fulfilled_at timestamptz, refunded integer not null default 0 check (refunded >= 0),
  primary key (workspace_id, ref), unique (workspace_id, quote_id),
  check (status in ('awaiting', 'paid', 'fulfilled')),
  foreign key (workspace_id, quote_id) references quotes(workspace_id, id)
);
create table if not exists refunds (
  workspace_id uuid not null, ref text not null, refund_id text not null, amount integer not null check (amount > 0),
  primary key (workspace_id, ref, refund_id), foreign key (workspace_id, ref) references orders(workspace_id, ref)
);
create table if not exists tenant_audit (
  workspace_id uuid references workspaces, id uuid not null, actor text not null, action text not null,
  subject text not null, occurred_at timestamptz not null default now(), primary key (workspace_id, id)
);

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'crm_runtime') then
    create role crm_runtime nologin noinherit nobypassrls;
  end if;
end $$;

alter table memberships enable row level security;
alter table memberships force row level security;
create policy membership_scope on memberships using (
  user_id = current_setting('crm.actor', true) or workspace_id::text = current_setting('crm.workspace', true)
) with check (workspace_id::text = current_setting('crm.workspace', true));
grant select, insert, update on memberships to crm_runtime;

alter table workspaces enable row level security;
alter table workspaces force row level security;
create policy workspace_scope on workspaces using (
  id::text = current_setting('crm.workspace', true) or exists (
    select 1 from memberships where workspace_id = workspaces.id and user_id = current_setting('crm.actor', true) and revoked_at is null
  )
) with check (id::text = current_setting('crm.workspace', true));
grant select, insert on workspaces to crm_runtime;

do $$ declare relation text; begin
  foreach relation in array array['conversations', 'messages', 'opportunities', 'products', 'quotes', 'tasks', 'orders', 'refunds', 'merchant_events', 'tenant_audit', 'invitations'] loop
    execute format('alter table %I enable row level security', relation);
    execute format('alter table %I force row level security', relation);
    execute format('create policy workspace_scope on %I using (workspace_id::text = current_setting(''crm.workspace'', true))', relation);
    execute format('grant select, insert on %I to crm_runtime', relation);
  end loop;
end $$;
grant update on conversations, opportunities, products, tasks, orders, merchant_events, invitations to crm_runtime;
