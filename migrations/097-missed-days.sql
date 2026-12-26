-- Each missing day is named by itself, so that one which could not be counted is tried again and does not stay a gap
-- once a later day has been saved. It still reaches back a month, and no further than the first saved day.
create or replace function report_days_due() returns table (workspace_id uuid,local_day date)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.id,d.at::date from public.workspaces w
      cross join lateral (select (now() at time zone w.time_zone)::date-1 yesterday) y
      cross join lateral (select min(s.local_day) first from public.report_snapshots s
        where s.workspace_id=w.id and s.kind='day') saved
      cross join lateral generate_series(greatest(coalesce(saved.first,y.yesterday),y.yesterday-30,
        (w.created_at at time zone w.time_zone)::date)::timestamp,y.yesterday::timestamp,interval '1 day') d(at)
    where not exists (select 1 from public.report_snapshots s
        where s.workspace_id=w.id and s.kind='day' and s.local_day=d.at::date)
      and not exists (select 1 from public.workspace_closures c where c.workspace_id=w.id) order by 1,2
  $$;
