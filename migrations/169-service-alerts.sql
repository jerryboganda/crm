-- One of the people who run the service can take all alerts. Nobody chosen means that everyone hears.
alter table operators add column takes_alerts boolean not null default false;
create unique index operators_alerts on operators(takes_alerts) where takes_alerts;
grant update (takes_alerts) on operators to crm_operator_reader;

create or replace function operators_to_tell() returns table (user_id text)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select o.user_id from public.operators o
    where o.takes_alerts or not exists (select 1 from public.operators where takes_alerts)
  $$;
create function operator_people() returns table (user_id text,takes_alerts boolean)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select o.user_id,o.takes_alerts from public.operators o where public.acting_operator() order by o.added_at,o.user_id
  $$;
create function name_alert_operator(person text) returns boolean
  language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if not public.acting_operator() then return false; end if;
  if person is not null and not exists (select 1 from public.operators where user_id=person) then return false; end if;
  -- Two people who choose at the same moment go one after the other.
  perform pg_advisory_xact_lock(hashtextextended('alert operator',0));
  update public.operators set takes_alerts=false where takes_alerts and user_id is distinct from person;
  update public.operators set takes_alerts=true where user_id=person and not takes_alerts;
  return true;
end $$;

-- Trouble with the service itself. Only the keeper writes here, because it still runs when the worker does not.
create table service_alerts (
  code text primary key check (code ~ '^[a-z][a-z-]{1,40}$'),
  opened_at timestamptz not null default now(),
  cleared_at timestamptz,
  told_to text,
  detail text check (char_length(detail)<=1000)
);
grant select on service_alerts to crm_operator_reader;
create function operator_service_alerts() returns table (code text,opened_at timestamptz,told_to text,detail text)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select a.code,a.opened_at,a.told_to,a.detail from public.service_alerts a
    where public.acting_operator() and a.cleared_at is null order by a.opened_at,a.code
  $$;
-- When a copy last arrived outside the server and on it, was last found there whole, and last came back in a rehearsal.
create function operator_copies() returns table (
    outside_at timestamptz,here_at timestamptz,seen_at timestamptz,restored_at timestamptz)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select max(beat_at) filter (where name='backup'),max(beat_at) filter (where name='backup-here'),
      max(beat_at) filter (where name='backup-seen'),max(beat_at) filter (where name='restore')
    from public.worker_beats having public.acting_operator()
  $$;

do $$ declare signature text; begin
  foreach signature in array array['operator_people()','name_alert_operator(text)','operator_service_alerts()',
    'operator_copies()'] loop
    execute format('alter function %s owner to crm_operator_reader',signature);
    execute format('revoke execute on function %s from public',signature);
    execute format('grant execute on function %s to crm_runtime',signature);
  end loop;
end $$;
