-- Comments and the timed looks at shifts and waiting chats came beside the suspension, so they join it here.
create trigger running_only before insert on comment_actions for each row execute function running_business_only();

create or replace function attendance_due() returns table (workspace_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select distinct s.workspace_id from public.shifts s join public.workspaces w on w.id=s.workspace_id
    where s.ended_at is null and s.flagged_at is null
      and (s.started_at<=now()-make_interval(hours=>(w.attendance_policy->>'longestHours')::int)
        or (s.disconnected_since is null
          and s.connected_until<now()-make_interval(mins=>(w.attendance_policy->>'silenceMinutes')::int)))
      and not exists (select 1 from public.workspace_suspensions x where x.workspace_id=w.id and x.restored_at is null)
  $$;
create or replace function sharing_due() returns table (workspace_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.id from public.workspaces w where exists (select 1 from public.conversations c
      where c.workspace_id=w.id and c.waiting_since is not null and case when c.assignee is null then w.auto_assign
        else c.waiting_since<=now()-make_interval(mins=>w.away_minutes) end)
      and not exists (select 1 from public.workspace_suspensions x where x.workspace_id=w.id and x.restored_at is null)
  $$;
