-- The provider's invoice for one month, beside what was counted here, with a reason for every difference.
create table message_invoices (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  month date not null check (extract(day from month)=1),
  -- Empty when one invoice covers every number.
  channel_id uuid,
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  reference text check (char_length(reference) between 1 and 120),
  added_by text not null,
  added_at timestamptz not null default now(),
  closed_by text,
  closed_at timestamptz,
  primary key (workspace_id,id),
  check ((closed_by is null)=(closed_at is null)),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id),
  foreign key (workspace_id,added_by) references memberships(workspace_id,user_id),
  foreign key (workspace_id,closed_by) references memberships(workspace_id,user_id)
);
create unique index message_invoices_once on message_invoices
  (workspace_id,month,currency,coalesce(channel_id,'00000000-0000-0000-0000-000000000000'::uuid));

create table message_invoice_lines (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  invoice_id uuid not null,
  market text not null check (market ~ '^([A-Z]{2}|[a-z]{4,20}|\*)$'),
  category text not null check (category in ('marketing','utility','authentication','service','unknown')),
  quantity integer not null check (quantity between 0 and 1000000000),
  -- Millionths of one whole unit of the currency, like the prices.
  amount bigint not null check (amount between 0 and 1000000000000000),
  note text check (char_length(note) between 1 and 500),
  noted_by text,
  noted_at timestamptz,
  -- What was counted here when the comparison was closed, so that it still reads the same later.
  counted integer,
  expected bigint,
  primary key (workspace_id,id),
  unique (workspace_id,invoice_id,market,category),
  check ((note is null)=(noted_at is null) and (note is null)=(noted_by is null)),
  foreign key (workspace_id,invoice_id) references message_invoices(workspace_id,id),
  foreign key (workspace_id,noted_by) references memberships(workspace_id,user_id)
);

do $$ declare item text; begin
  foreach item in array array['message_invoices','message_invoice_lines'] loop
    execute format('alter table %I enable row level security',item);
    execute format('alter table %I force row level security',item);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',item);
    execute format('grant select,insert,update,delete on %I to crm_runtime',item);
  end loop;
end $$;

select let_eraser_in();
