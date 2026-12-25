-- What a business says its WhatsApp provider charges, and how much it is ready to spend. The product brings no price.

create table message_prices (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  -- A country, one of the provider's groups of countries, or a star for every other country.
  market text not null check (market ~ '^([A-Z]{2}|[a-z]{4,20}|\*)$'),
  category text not null check (category in ('marketing','utility','authentication','service')),
  starts_on date not null,
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  -- Millionths of one whole unit of the currency, since a message can cost less than the smallest coin.
  price bigint not null check (price between 0 and 1000000000000),
  set_by text not null,
  set_at timestamptz not null default now(),
  primary key (workspace_id,id),
  unique (workspace_id,market,category,starts_on),
  foreign key (workspace_id,set_by) references memberships(workspace_id,user_id)
);

-- Replies the provider gives away on each number, each month, from the month named here.
create table message_allowances (
  workspace_id uuid not null references workspaces(id),
  starts_on date not null check (extract(day from starts_on)=1),
  free_replies integer not null check (free_replies between 0 and 100000000),
  set_by text not null,
  set_at timestamptz not null default now(),
  primary key (workspace_id,starts_on),
  foreign key (workspace_id,set_by) references memberships(workspace_id,user_id)
);

create table message_spending (
  workspace_id uuid primary key references workspaces(id),
  -- Follow-ups that cost money. Answers to customers never look at this.
  paid_followups boolean not null default true,
  -- The most one month may cost, in the smallest unit of the currency.
  cap bigint check (cap between 1 and 1000000000),
  currency char(3) check (currency ~ '^[A-Z]{3}$'),
  warn_share smallint not null default 80 check (warn_share between 1 and 99),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  check ((cap is null)=(currency is null)),
  foreign key (workspace_id,updated_by) references memberships(workspace_id,user_id)
);

-- What managers were already told about a month, so nobody is told twice.
create table message_months (
  workspace_id uuid not null references workspaces(id),
  month date not null check (extract(day from month)=1),
  -- 0 nothing yet, 1 near the limit, 2 at the limit.
  told smallint not null default 0 check (told between 0 and 2),
  invoice_asked_at timestamptz,
  primary key (workspace_id,month)
);

do $$ declare item text; begin
  foreach item in array array['message_prices','message_allowances','message_spending','message_months'] loop
    execute format('alter table %I enable row level security',item);
    execute format('alter table %I force row level security',item);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',item);
    execute format('grant select,insert,update on %I to crm_runtime',item);
  end loop;
end $$;
grant delete on message_prices,message_allowances to crm_runtime;
create policy operator_read on message_spending for select to crm_operator_reader using (true);
grant select (workspace_id,cap) on message_spending to crm_operator_reader;

-- Businesses whose spending is worth a look now: a limit to keep, or a month to compare with an invoice.
create function charged_workspaces() returns table (workspace_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select o.workspace_id from public.open_workspaces() o
      where exists (select 1 from public.message_spending s where s.workspace_id=o.workspace_id and s.cap is not null)
        or exists (select 1 from public.message_charges c where c.workspace_id=o.workspace_id and c.delivered_at>now()-interval '62 days')
  $$;
alter function charged_workspaces() owner to crm_operator_reader;
revoke execute on function charged_workspaces() from public;
grant execute on function charged_workspaces() to crm_runtime;

select let_eraser_in();
