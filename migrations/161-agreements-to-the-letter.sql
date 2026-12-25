-- What was given back of a payment that came outside the card service.
alter table subscription_terms add column refunded integer not null default 0,
  add constraint subscription_terms_refunded check (refunded between 0 and amount and (refunded=0 or paid_on is not null));
grant update (refunded) on subscription_terms to crm_runtime;

-- As in 160, except that an agreed plan which is over does not fall back on what was left of a trial.
create or replace function workspace_standing(workspace uuid) returns text
  language sql stable set search_path=pg_catalog,public,pg_temp as $$
    select case
      when s.source='manual' and s.status='active' then case when s.period_end>now() then 'active'
        when s.cancel_at is null and s.period_end>now()-interval '7 days' then 'grace' else 'restricted' end
      when s.status in ('active','trialing') then 'active'
      when s.status='past_due' and s.late_since>now()-interval '7 days' then 'grace'
      when exists (select 1 from public.subscription_terms t where t.workspace_id=workspace) then 'restricted'
      when b.trial_ends_at>now() then 'trial'
      when b.workspace_id is null and coalesce(s.status,'none')='none' then 'open'
      when exists (select 1 from public.platform_plans where offered) then 'restricted'
      else 'open' end
    from (select workspace id) w
      left join public.workspace_billing b on b.workspace_id=w.id
      left join public.subscriptions s on s.workspace_id=w.id
  $$;

-- The latest periods of every business. One limit for all of them together would hide the plans of whoever renews rarely.
-- The dates are days in the business's own time zone, so that comes along.
drop function operator_terms();
create function operator_terms() returns table (
    workspace_id uuid,id uuid,plan_name text,seats integer,months integer,amount integer,currency char(3),starts_at timestamptz,
    ends_at timestamptz,ended_at timestamptz,paid_on date,method text,reference text,refunded integer,recorded_at timestamptz,
    time_zone text)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select t.workspace_id,t.id,t.plan_name,t.seats,t.months,t.amount,t.currency,t.starts_at,t.ends_at,t.ended_at,t.paid_on,
      t.method,t.reference,t.refunded,t.recorded_at,w.time_zone
    from public.workspaces w cross join lateral (select * from public.subscription_terms x where x.workspace_id=w.id
      order by x.starts_at desc,x.recorded_at desc limit 24) t
    where public.acting_operator()
  $$;

-- A list of 500 cannot hold every business, so the search looks at all of them.
drop function operator_businesses();
create function operator_businesses(find text) returns table (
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
    where public.acting_operator() and (find='' or position(lower(find) in lower(w.name))>0)
    order by x.suspended_at desc nulls last,w.created_at desc,w.id limit 500
  $$;
do $$ declare signature text; begin
  foreach signature in array array['operator_businesses(text)','operator_terms()'] loop
    execute format('alter function %s owner to crm_operator_reader',signature);
    execute format('revoke execute on function %s from public',signature);
    execute format('grant execute on function %s to crm_runtime',signature);
  end loop;
end $$;
