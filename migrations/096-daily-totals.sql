-- One saved total for each day of a business. Like the reports of shifts, it is only ever added.
create unique index report_snapshots_one_day on report_snapshots(workspace_id,local_day) where kind='day';

-- The days that are over on the clock of each business and have no saved total yet. After a pause of the worker it
-- fills in up to a month. A business that has none yet starts with yesterday.
create function report_days_due() returns table (workspace_id uuid,local_day date)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.id,d.at::date from public.workspaces w
      cross join lateral (select (now() at time zone w.time_zone)::date-1 yesterday) y
      cross join lateral (select max(s.local_day) last from public.report_snapshots s
        where s.workspace_id=w.id and s.kind='day') saved
      cross join lateral generate_series(greatest(coalesce(saved.last+1,y.yesterday),y.yesterday-30,
        (w.created_at at time zone w.time_zone)::date)::timestamp,y.yesterday::timestamp,interval '1 day') d(at)
    where not exists (select 1 from public.workspace_closures c where c.workspace_id=w.id) order by 1,2
  $$;
create policy operator_read on report_snapshots for select to crm_operator_reader using (true);
grant select (workspace_id,kind,local_day) on report_snapshots to crm_operator_reader;
alter function report_days_due() owner to crm_operator_reader;
revoke execute on function report_days_due() from public;
grant execute on function report_days_due() to crm_runtime;

-- The team report, the summary of one person and a saved day can be taken away as files.
alter table exports drop constraint exports_kind_check,
  add constraint exports_kind_check check (kind in ('sales','customers','staff','business','overview','campaigns',
    'stalled','losses','records','deals','targets','attendance','costs','results','summary','saved'));

select let_eraser_in();
