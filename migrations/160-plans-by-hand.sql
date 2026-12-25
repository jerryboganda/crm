-- A plan that the operator agreed with a business and is paid for outside the card service. It uses the same table as a
-- plan paid by card, so every limit and every stop reads one place.
alter table subscriptions
  add column source text not null default 'stripe' check (source in ('stripe','manual')),
  -- How far the warnings before the end have come: 1 is the early one, 2 the late one and 3 says that it is over.
  add column reminded smallint not null default 0 check (reminded between 0 and 3),
  add constraint subscriptions_by_hand check (source='stripe' or (price_id is not null and seats is not null
    and period_start is not null and period_end>period_start and status in ('active','canceled')));

-- Every period that was agreed, with what it costs and how it was paid. Rows are never deleted, so this is the history.
create table subscription_terms (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  plan_id uuid not null references platform_plans(id),
  -- As it was called then.
  plan_name text not null,
  seats integer not null check (seats>0),
  months integer not null check (months between 1 and 36),
  -- For the whole period, in the smallest unit of the currency.
  amount integer not null check (amount>=0),
  currency char(3) not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  -- Set when another plan took its place or the plan was ended early.
  ended_at timestamptz,
  paid_on date,
  method text check (method in ('bank','cash','card','online','other')),
  reference text check (char_length(reference) between 1 and 120),
  recorded_by text not null,
  recorded_at timestamptz not null default now(),
  primary key (workspace_id,id),
  check (ends_at>starts_at),
  check ((paid_on is null)=(method is null)),
  check (reference is null or paid_on is not null)
);
create index subscription_terms_recent on subscription_terms(workspace_id,starts_at desc);
alter table subscription_terms enable row level security;
alter table subscription_terms force row level security;
create policy workspace_scope on subscription_terms for select to crm_runtime
  using (workspace_id::text=current_setting('crm.workspace',true));
create policy operator_adds on subscription_terms for insert to crm_runtime
  with check (workspace_id::text=current_setting('crm.workspace',true) and acting_operator());
create policy operator_changes on subscription_terms for update to crm_runtime
  using (workspace_id::text=current_setting('crm.workspace',true) and acting_operator());
create policy operator_read on subscription_terms for select to crm_operator_reader using (true);
grant select,insert on subscription_terms to crm_runtime;
grant update (ended_at,paid_on,method,reference) on subscription_terms to crm_runtime;
grant select on subscription_terms to crm_operator_reader;

alter table platform_invoices add column source text not null default 'stripe' check (source in ('stripe','manual'));

-- Only the operator may change what was agreed by hand. The app itself may note a warning, and may hand an ended plan
-- over to the card service.
create function keep_agreement() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  if acting_operator() or current_user<>'crm_runtime' then return new; end if;
  if tg_op='INSERT' then
    if new.source='manual' then raise exception 'Only the operator agrees a plan by hand'; end if;
  elsif new.source='manual' and (new.price_id,new.status,new.seats,new.period_start,new.period_end,new.cancel_at,old.source)
      is distinct from (old.price_id,old.status,old.seats,old.period_start,old.period_end,old.cancel_at,'manual')
    or old.source='manual' and new.source='stripe' and workspace_standing(old.workspace_id) in ('active','grace') then
    raise exception 'Only the operator changes a plan agreed by hand';
  end if;
  return new;
end $$;
create trigger keep_agreement before insert or update on subscriptions for each row execute function keep_agreement();

-- A plan by hand ends on its date. Seven days of grace follow, as after a failed card payment, unless it was meant to end.
create or replace function workspace_standing(workspace uuid) returns text
  language sql stable set search_path=pg_catalog,public,pg_temp as $$
    select case
      when s.source='manual' and s.status='active' then case when s.period_end>now() then 'active'
        when s.cancel_at is null and s.period_end>now()-interval '7 days' then 'grace' else 'restricted' end
      when s.status in ('active','trialing') then 'active'
      when s.status='past_due' and s.late_since>now()-interval '7 days' then 'grace'
      when b.trial_ends_at>now() then 'trial'
      -- Whoever once had an agreed plan needs a new one, even where nothing is sold by card.
      when exists (select 1 from public.subscription_terms t where t.workspace_id=workspace) then 'restricted'
      when b.workspace_id is null and coalesce(s.status,'none')='none' then 'open'
      when exists (select 1 from public.platform_plans where offered) then 'restricted'
      else 'open' end
    from (select workspace id) w
      left join public.workspace_billing b on b.workspace_id=w.id
      left join public.subscriptions s on s.workspace_id=w.id
  $$;

grant select (workspace_id,seat_limit) on workspace_billing to crm_operator_reader;
-- The one place that says how many people, channels and WhatsApp numbers a business may have. Empty means no limit.
-- The operator's figure for seats caps what was bought. For channels it replaces the figure of the plan.
create function workspace_allowance(workspace uuid) returns table (seats integer,channels integer,numbers integer)
  language sql stable set search_path=pg_catalog,public,pg_temp as $$
    select case when o.pays then least(s.seats,l.seats) else coalesce(l.seats,b.seat_limit) end,
      coalesce(l.channels,(select p.channels from public.platform_plans p
        where case when o.pays then p.price_id=s.price_id else p.offered and o.standing in ('trial','restricted') end
        order by p.every='month' desc,p.seat_minor,p.id limit 1)),
      l.numbers
    from (select public.workspace_standing(workspace) standing) w
      left join public.workspace_limits l on l.workspace_id=workspace
      left join public.workspace_billing b on b.workspace_id=workspace
      left join public.subscriptions s on s.workspace_id=workspace
      cross join lateral (select w.standing,w.standing in ('active','grace') and s.period_start is not null pays) o
  $$;
grant execute on function workspace_allowance(uuid) to crm_runtime,crm_operator_reader;

drop function operator_subscriptions();
create function operator_subscriptions() returns table (
    workspace_id uuid,name text,standing text,trial_ends_at timestamptz,status text,price_id text,seats integer,
    period_end timestamptz,cancel_at timestamptz,late_since timestamptz,live boolean,source text,
    -- The agreed period that runs now, for a plan by hand.
    amount integer,currency text,months integer)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.id,w.name,public.workspace_standing(w.id),b.trial_ends_at,s.status,s.price_id,s.seats,s.period_end,s.cancel_at,
      case when s.source='manual' and s.status='active' and s.period_end<now() and s.cancel_at is null then s.period_end
        else s.late_since end,s.live,s.source,t.amount,t.currency::text,t.months
    from public.workspaces w left join public.workspace_billing b on b.workspace_id=w.id
      left join public.subscriptions s on s.workspace_id=w.id
      left join lateral (select x.amount,x.currency,x.months from public.subscription_terms x
        where s.source='manual' and x.workspace_id=w.id and x.ended_at is null
        order by x.starts_at<=now() desc,x.starts_at desc limit 1) t on true
    where public.acting_operator() and (b.workspace_id is not null or s.workspace_id is not null)
    order by 10 nulls last,w.created_at desc,w.id limit 500
  $$;
drop function operator_income();
create function operator_income() returns table (
    month date,workspace_id uuid,currency text,live boolean,manual boolean,paid bigint,refunded bigint)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select date_trunc('month',i.created_at at time zone 'UTC')::date,i.workspace_id,i.currency::text,
      s.live or i.source='manual',i.source='manual',sum(i.paid)::bigint,sum(i.refunded)::bigint
    from public.platform_invoices i join public.subscriptions s on s.workspace_id=i.workspace_id
    where public.acting_operator() and i.created_at>now()-interval '12 months'
    group by 1,2,3,4,5
    union all
    select e.month,null::uuid,e.currency::text,e.live,false,e.paid,e.refunded from public.erased_income e
    where public.acting_operator() and e.month>now()-interval '13 months'
    order by 1 desc,2,3
  $$;

-- What a business that is erased paid by hand stays in the totals as real income, whatever mode the card service is in.
create or replace function erase_workspace(target uuid) returns void
  language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare everything text;
begin
  if not exists (select 1 from public.workspace_closures where workspace_id=target and erase_at<=now()) then
    raise exception 'This business is not due to be erased';
  end if;
  insert into public.erased_workspaces (id,closed_at)
    select target,requested_at from public.workspace_closures where workspace_id=target;
  insert into public.erased_income (month,currency,live,paid,refunded)
    select date_trunc('month',i.created_at at time zone 'UTC')::date,i.currency,s.live or i.source='manual',sum(i.paid),sum(i.refunded)
    from public.platform_invoices i join public.subscriptions s on s.workspace_id=i.workspace_id
    where i.workspace_id=target group by 1,2,3
    on conflict (month,currency,live) do update set paid=erased_income.paid+excluded.paid,
      refunded=erased_income.refunded+excluded.refunded;
  select 'with '||string_agg(format('d%s as (delete from public.%I where %I=$1)',row_number,relname,attname),',')||' select 1'
    into everything from (
      select c.relname,a.attname,row_number() over (order by c.relname) from pg_class c join pg_attribute a on a.attrelid=c.oid
      where c.relnamespace='public'::regnamespace and c.relkind='r' and not a.attisdropped
        and a.attname=case when c.relname='workspaces' then 'id' else 'workspace_id' end) t;
  execute everything using target;
end $$;

-- Everything the console shows about each business: states and counts, and no word that a customer or a colleague wrote.
grant select (workspace_id,kind,archived_at) on channels to crm_operator_reader;
create policy operator_read on channels for select to crm_operator_reader using (true);
grant select (seen_at) on memberships to crm_operator_reader;
grant select (workspace_id,id,email,operator_id,expires_at,sent_at,used_at,revoked_at) on invitations to crm_operator_reader;
create policy operator_read on invitations for select to crm_operator_reader using (operator_id is not null);
create function operator_businesses() returns table (
    id uuid,name text,created_at timestamptz,time_zone text,standing text,closing boolean,
    suspended_at timestamptz,suspended_for text,
    seats_used integer,seats integer,channels_used integer,channels integer,numbers_used integer,numbers integer,
    own_seats integer,own_channels integer,own_numbers integer,
    at_work integer,most_at_once integer,most_on date,
    messages integer,messages_allowed integer,ai integer,ai_allowed integer,stored_bytes float8,
    admin_email text,admin_until timestamptz,admin_sent timestamptz)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.id,w.name,w.created_at,w.time_zone,public.workspace_standing(w.id),
      exists (select 1 from public.workspace_closures c where c.workspace_id=w.id),
      x.suspended_at,x.reason,m.used,a.seats,h.used,a.channels,h.numbers,a.numbers,l.seats,l.channels,l.numbers,
      m.present,most.people,most.day,texts.used,texts.allowance,ai.used,ai.allowance,
      (select u.stored_bytes::float8 from public.use_days u where u.workspace_id=w.id and u.stored_bytes is not null
        order by u.day desc limit 1),
      i.email,i.expires_at,i.sent_at
    from public.workspaces w
      left join public.workspace_suspensions x on x.workspace_id=w.id and x.restored_at is null
      left join public.workspace_limits l on l.workspace_id=w.id
      cross join lateral public.workspace_allowance(w.id) a
      cross join lateral (select count(*)::int used,
          count(*) filter (where seen_at>now()-interval '15 minutes')::int present
        from public.memberships where workspace_id=w.id and revoked_at is null) m
      cross join lateral (select count(*)::int used,count(*) filter (where kind='whatsapp')::int numbers
        from public.channels where workspace_id=w.id and archived_at is null and kind<>'test') h
      left join lateral (select u.people,u.day from public.use_days u where u.workspace_id=w.id and u.people>0
        and u.day>current_date-30 order by u.people desc,u.day desc limit 1) most on true
      left join public.usage_periods texts on texts.workspace_id=w.id and texts.measure='messages'
        and now()>=texts.starts_at and now()<texts.ends_at
        and not exists (select 1 from public.usage_periods n where n.workspace_id=w.id and n.measure='messages'
          and n.starts_at>texts.starts_at and now()>=n.starts_at and now()<n.ends_at)
      left join public.usage_periods ai on ai.workspace_id=w.id and ai.measure='ai'
        and now()>=ai.starts_at and now()<ai.ends_at
        and not exists (select 1 from public.usage_periods n where n.workspace_id=w.id and n.measure='ai'
          and n.starts_at>ai.starts_at and now()>=n.starts_at and now()<n.ends_at)
      left join lateral (select o.email,o.expires_at,o.sent_at from public.invitations o where o.workspace_id=w.id
        and o.operator_id is not null and o.used_at is null and o.revoked_at is null and m.used=0
        order by o.expires_at desc limit 1) i on true
    where public.acting_operator() order by x.suspended_at desc nulls last,w.created_at desc,w.id limit 500
  $$;
create function operator_terms() returns setof subscription_terms
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select * from public.subscription_terms where public.acting_operator() order by starts_at desc,recorded_at desc limit 2000
  $$;
do $$ declare signature text; begin
  foreach signature in array array['operator_subscriptions()','operator_income()','operator_businesses()','operator_terms()'] loop
    execute format('alter function %s owner to crm_operator_reader',signature);
    execute format('revoke execute on function %s from public',signature);
    execute format('grant execute on function %s to crm_runtime',signature);
  end loop;
end $$;

select let_eraser_in();
