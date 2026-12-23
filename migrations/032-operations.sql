-- The worker and the backup each report here under their own name, so one cannot hide that the other stopped.
drop function operator_health();
create function operator_health() returns table (
    checked_at timestamptz,worker_at timestamptz,overdue_jobs integer,oldest_overdue timestamptz,backup_at timestamptz)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select now(),(select beat_at from public.worker_beats where name='main'),count(*)::int,min(run_at),
      (select beat_at from public.worker_beats where name='backup')
    from public.jobs where failed_at is null and run_at<now()-interval '1 minute'
    having public.acting_operator()
  $$;

-- What an outside monitor may ask without signing in: only which part has stopped, for the service as a whole.
create function service_health() returns table (problem text)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select 'worker' where not exists (
      select 1 from public.worker_beats where name='main' and beat_at>now()-interval '2 minutes')
    union all select 'queue' where exists (
      select 1 from public.jobs j where j.failed_at is null and j.run_at<now()-interval '15 minutes'
        and not exists (select 1 from public.service_pauses p
          where p.workspace_id=j.workspace_id and p.target=public.pause_target(j.kind)))
    union all select 'backup' where not exists (
      select 1 from public.worker_beats where name='backup' and beat_at>now()-interval '26 hours')
  $$;
grant execute on function pause_target(text) to crm_operator_reader;

do $$ declare signature text; begin
  foreach signature in array array['operator_health()','service_health()'] loop
    execute format('alter function %s owner to crm_operator_reader',signature);
    execute format('revoke execute on function %s from public',signature);
    execute format('grant execute on function %s to crm_runtime',signature);
  end loop;
end $$;
