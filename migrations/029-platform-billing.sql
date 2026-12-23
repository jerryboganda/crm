-- What a business pays for this service. A business's own sales never touch these tables, nor these its sales.
create table platform_plans (
  id uuid primary key default gen_random_uuid(),
  price_id text not null unique check (char_length(price_id) between 5 and 255),
  name text not null check (char_length(name) between 1 and 200),
  currency char(3) not null,
  seat_minor integer not null check (seat_minor >= 0),
  every text not null check (every in ('month','year')),
  live boolean not null,
  -- An empty allowance has no limit.
  channels integer check (channels > 0),
  messages integer check (messages > 0),
  ai_calls integer check (ai_calls >= 0),
  storage_mb integer check (storage_mb > 0),
  -- What use beyond an allowance costs, by measure: the metered price, its event name and the amount for one unit.
  extras jsonb not null default '{}',
  offered boolean not null default true,
  saved_by text not null,
  saved_at timestamptz not null default now()
);
grant select on platform_plans to crm_runtime,crm_operator_reader;
grant insert,update on platform_plans to crm_operator_reader;

create table subscriptions (
  workspace_id uuid primary key references workspaces(id),
  customer_id text not null unique,
  subscription_id text unique,
  price_id text,
  status text not null default 'none' check (status in
    ('none','incomplete','incomplete_expired','trialing','active','past_due','unpaid','canceled','paused')),
  seats integer check (seats > 0),
  period_start timestamptz,
  period_end timestamptz,
  cancel_at timestamptz,
  late_since timestamptz,
  live boolean not null,
  extras text[] not null default '{}' check (extras <@ array['messages','ai']),
  extra_cap integer check (extra_cap > 0),
  synced_at timestamptz,
  check ((status='past_due') = (late_since is not null))
);

create table platform_invoices (
  workspace_id uuid not null references workspaces(id),
  id text not null,
  number text,
  status text not null,
  currency char(3) not null,
  total integer not null,
  paid integer not null default 0,
  refunded integer not null default 0,
  created_at timestamptz not null,
  primary key (workspace_id,id)
);

-- One row for each allowance and billing period. It keeps the highest count, because deleting old messages later does
-- not undo their use.
create table usage_periods (
  workspace_id uuid not null references workspaces(id),
  measure text not null check (measure in ('messages','ai')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  used integer not null default 0 check (used >= 0),
  allowance integer,
  -- Units beyond the allowance: those nobody agreed to pay for, those charged, and the batch being sent now. A repeat
  -- sends the same batch again.
  waived integer not null default 0 check (waived >= 0),
  charged integer not null default 0 check (charged >= 0),
  sending integer not null default 0 check (sending >= 0),
  told smallint not null default 0 check (told in (0,80,100)),
  primary key (workspace_id,measure,starts_at),
  check (ends_at > starts_at)
);

alter table workspace_billing add column reminded_at timestamptz;
grant update (reminded_at) on workspace_billing to crm_runtime;

-- What running the service cost the operator, typed in from the suppliers' invoices.
create table platform_costs (
  id uuid primary key default gen_random_uuid(),
  month date not null check (extract(day from month)=1),
  supplier text not null check (char_length(supplier) between 1 and 120),
  amount integer not null check (amount >= 0),
  currency char(3) not null,
  saved_by text not null,
  saved_at timestamptz not null default now(),
  unique (month,supplier,currency)
);
grant select,insert,update,delete on platform_costs to crm_operator_reader;

do $$ declare relation text; begin
  foreach relation in array array['subscriptions','platform_invoices','usage_periods'] loop
    execute format('alter table %I enable row level security', relation);
    execute format('alter table %I force row level security', relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text = current_setting(''crm.workspace'',true))', relation);
    execute format('create policy operator_read on %I for select to crm_operator_reader using (true)', relation);
    execute format('grant select,insert,update on %I to crm_runtime', relation);
    execute format('grant select on %I to crm_operator_reader', relation);
  end loop;
end $$;

create index messages_sent on messages(workspace_id,created_at)
  where direction='outgoing' and not imported and sent_from is null;

-- `open` means nobody bills this business. `restricted` stops automatic work and growth, never reading or replying.
create function workspace_standing(workspace uuid) returns text
  language sql stable set search_path=pg_catalog,public,pg_temp as $$
    select case
      when s.status in ('active','trialing') then 'active'
      when s.status='past_due' and s.late_since>now()-interval '7 days' then 'grace'
      when b.workspace_id is null and coalesce(s.status,'none')='none' then 'open'
      when b.trial_ends_at>now() then 'trial'
      when exists (select 1 from public.platform_plans where offered) then 'restricted'
      else 'open' end
    from (select workspace id) w
      left join public.workspace_billing b on b.workspace_id=w.id
      left join public.subscriptions s on s.workspace_id=w.id
  $$;
grant execute on function workspace_standing(uuid) to crm_runtime,crm_operator_reader;

-- An event from the payment provider names its own customer, and this finds whose it is.
grant select (workspace_id,customer_id) on subscriptions to crm_directory_reader;
create policy directory_read on subscriptions for select to crm_directory_reader using (true);
create function billed_workspace(customer text) returns uuid
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select workspace_id from public.subscriptions where customer_id=customer
  $$;
alter function billed_workspace(text) owner to crm_directory_reader;
revoke execute on function billed_workspace(text) from public;
grant execute on function billed_workspace(text) to crm_runtime;

-- Which businesses are due an hourly look at their use and their subscription.
grant select (workspace_id) on workspace_billing,subscriptions to crm_schedule_reader;
create policy schedule_read on workspace_billing for select to crm_schedule_reader using (true);
create policy schedule_read on subscriptions for select to crm_schedule_reader using (true);
create function billed_workspaces() returns table (workspace_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select workspace_id from public.workspace_billing union select workspace_id from public.subscriptions
  $$;
alter function billed_workspaces() owner to crm_schedule_reader;
revoke execute on function billed_workspaces() from public;
grant execute on function billed_workspaces() to crm_runtime;

create function save_plan(plan jsonb) returns uuid
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    insert into public.platform_plans (price_id,name,currency,seat_minor,every,live,channels,messages,ai_calls,storage_mb,extras,offered,saved_by)
    select p.price_id,p.name,p.currency,p.seat_minor,p.every,p.live,p.channels,p.messages,p.ai_calls,p.storage_mb,p.extras,p.offered,
      current_setting('crm.actor',true)
    from jsonb_to_record(plan) p(price_id text,name text,currency text,seat_minor integer,every text,live boolean,channels integer,
      messages integer,ai_calls integer,storage_mb integer,extras jsonb,offered boolean)
    where public.acting_operator()
    on conflict (price_id) do update set name=excluded.name,currency=excluded.currency,seat_minor=excluded.seat_minor,
      every=excluded.every,live=excluded.live,channels=excluded.channels,messages=excluded.messages,ai_calls=excluded.ai_calls,
      storage_mb=excluded.storage_mb,extras=excluded.extras,offered=excluded.offered,saved_by=excluded.saved_by,saved_at=now()
    returning id
  $$;
create function save_cost(at_month date,who text,minor integer,money text) returns boolean
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    with gone as (delete from public.platform_costs where minor=0 and month=at_month and supplier=who and currency=money
        and public.acting_operator() returning 1),
      kept as (insert into public.platform_costs (month,supplier,amount,currency,saved_by)
        select at_month,who,minor,money,current_setting('crm.actor',true) where minor>0 and public.acting_operator()
        on conflict (month,supplier,currency) do update set amount=excluded.amount,saved_by=excluded.saved_by,saved_at=now()
        returning 1)
    select exists (select 1 from gone) or exists (select 1 from kept)
  $$;
create function operator_costs() returns setof platform_costs
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select * from public.platform_costs where public.acting_operator() order by month desc,supplier limit 500
  $$;
create function operator_subscriptions() returns table (
    workspace_id uuid,name text,standing text,trial_ends_at timestamptz,status text,price_id text,seats integer,
    period_end timestamptz,cancel_at timestamptz,late_since timestamptz,live boolean)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.id,w.name,public.workspace_standing(w.id),b.trial_ends_at,s.status,s.price_id,s.seats,s.period_end,s.cancel_at,
      s.late_since,s.live
    from public.workspaces w left join public.workspace_billing b on b.workspace_id=w.id
      left join public.subscriptions s on s.workspace_id=w.id
    where public.acting_operator() and (b.workspace_id is not null or s.workspace_id is not null)
    order by s.late_since nulls last,w.created_at desc,w.id limit 500
  $$;
create function operator_income() returns table (
    month date,workspace_id uuid,currency text,live boolean,paid bigint,refunded bigint)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select date_trunc('month',i.created_at at time zone 'UTC')::date,i.workspace_id,i.currency::text,s.live,
      sum(i.paid)::bigint,sum(i.refunded)::bigint
    from public.platform_invoices i join public.subscriptions s on s.workspace_id=i.workspace_id
    where public.acting_operator() and i.created_at>now()-interval '12 months'
    group by 1,2,3,4 order by 1 desc,2,3
  $$;
-- Subscriptions that ended in the last thirty days.
alter table subscriptions add column ended_at timestamptz;
create function operator_churn() returns integer
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select count(*)::int from public.subscriptions where public.acting_operator() and ended_at>now()-interval '30 days'
  $$;
do $$ declare signature text; begin
  foreach signature in array array['save_plan(jsonb)','save_cost(date,text,integer,text)','operator_costs()',
    'operator_subscriptions()','operator_income()',
    'operator_churn()'] loop
    execute format('alter function %s owner to crm_operator_reader',signature);
    execute format('revoke execute on function %s from public',signature);
    execute format('grant execute on function %s to crm_runtime',signature);
  end loop;
end $$;
