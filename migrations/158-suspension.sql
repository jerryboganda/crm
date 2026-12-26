-- A business that the operator of the service has stopped for a while. Each stop keeps its row, so the history stays.
create table workspace_suspensions (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  -- The staff of the business read this.
  reason text not null check (char_length(reason) between 3 and 300),
  suspended_by text not null,
  suspended_at timestamptz not null default now(),
  restored_by text,
  restored_at timestamptz,
  primary key (workspace_id,id),
  check ((restored_by is null)=(restored_at is null)),
  check (restored_at>=suspended_at)
);
create unique index workspace_suspensions_open on workspace_suspensions(workspace_id) where restored_at is null;
alter table workspace_suspensions enable row level security;
alter table workspace_suspensions force row level security;
create policy workspace_scope on workspace_suspensions for select to crm_runtime
  using (workspace_id::text=current_setting('crm.workspace',true));
-- Nobody in the business can stop it or lift a stop, whatever the app does.
create policy operator_adds on workspace_suspensions for insert to crm_runtime
  with check (workspace_id::text=current_setting('crm.workspace',true) and acting_operator());
create policy operator_lifts on workspace_suspensions for update to crm_runtime
  using (workspace_id::text=current_setting('crm.workspace',true) and acting_operator());
grant select,insert on workspace_suspensions to crm_runtime;
grant update (restored_by,restored_at) on workspace_suspensions to crm_runtime;
do $$ declare role text; begin
  foreach role in array array['crm_schedule_reader','crm_operator_reader','crm_directory_reader'] loop
    execute format('grant select on workspace_suspensions to %I',role);
    execute format('create policy %I on workspace_suspensions for select to %I using (true)',role||'_read',role);
  end loop;
end $$;

-- Every open screen of the business hears at once that its access changed.
create function announce_suspension() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  perform pg_notify('crm_live',json_build_object('w',new.workspace_id,'k','access','u',m.user_id)::text)
    from public.memberships m where m.workspace_id=new.workspace_id and m.revoked_at is null;
  return null;
end $$;
create trigger live_suspension after insert on workspace_suspensions for each row execute function announce_suspension();

-- The businesses of the person who asks that are stopped now.
create function my_suspensions() returns table (workspace_id uuid,reason text,suspended_at timestamptz)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select s.workspace_id,s.reason,s.suspended_at from public.workspace_suspensions s
      join public.memberships m on m.workspace_id=s.workspace_id
    where s.restored_at is null and m.revoked_at is null and m.user_id=current_setting('crm.actor',true)
  $$;
alter function my_suspensions() owner to crm_directory_reader;
revoke execute on function my_suspensions() from public;
grant execute on function my_suspensions() to crm_runtime;

-- While a business is stopped nothing new may leave it. What reaches it from outside is stored as always, and so is
-- a message that staff sent from their own phone.
create function running_business_only() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  if exists (select 1 from workspace_suspensions where workspace_id=new.workspace_id and restored_at is null) then
    raise exception 'This business is suspended' using errcode='CRM02';
  end if;
  return new;
end $$;
do $$ declare item text; begin
  foreach item in array array['api_keys','webhook_endpoints','invitations','ai_services'] loop
    execute format('create trigger running_only before insert on %I for each row execute function running_business_only()',item);
  end loop;
end $$;
create trigger running_only before insert on messages
  for each row when (new.direction='outgoing' and new.external_id is null and not new.imported)
  execute function running_business_only();
create trigger running_only before insert on outreach for each row when (new.state='scheduled')
  execute function running_business_only();
create trigger running_only before update of approved_at on broadcasts for each row when (new.approved_at is not null)
  execute function running_business_only();

-- Work that only takes in, looks something up or keeps the account in order. Everything else waits for the end of a stop.
create function runs_suspended(kind text) returns boolean language sql immutable set search_path=pg_catalog as $$
  select kind=any(array['inbox.catch-up','file.fetch','message.check','history.request','history.finish','order.check',
    'sales.reconcile','meta.check','address.check','chatwoot.provision','channel.remove','export.build','export.expire','day.save',
    'customer.forget','workspace.close','workspace.erase','billing.sync','billing.measure','billing.tell'])
$$;
grant execute on function runs_suspended(text) to crm_schedule_reader,crm_operator_reader,crm_runtime;

create or replace function due_jobs(kinds text[],batch integer,engaged uuid[],most integer) returns table (workspace_id uuid,id uuid)
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    select j.workspace_id,j.id from (
      select r.workspace_id,r.id,r.run_at,
        row_number() over (partition by r.workspace_id order by r.run_at,r.id) lane_position
      from public.jobs r where r.run_at<=now() and r.failed_at is null and r.kind=any(kinds)
        and r.workspace_id<>all(engaged)
        and not exists (select 1 from public.service_pauses p where p.workspace_id=r.workspace_id and p.target=public.pause_target(r.kind))
        and (public.runs_suspended(r.kind) or not exists (select 1 from public.workspace_suspensions s
          where s.workspace_id=r.workspace_id and s.restored_at is null))
        and (r.kind=any(array['export.build','export.expire','billing.sync','workspace.close','workspace.erase','customer.forget'])
          or not exists (select 1 from public.workspace_closures c where c.workspace_id=r.workspace_id))
    ) j where j.lane_position<=most order by j.lane_position,j.run_at,j.workspace_id,j.id limit least(batch,64)
  $$;

-- The daily rounds leave a stopped business alone: no clearing of old records, no cost warnings, no morning email.
create or replace function open_workspaces() returns table (workspace_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select id from public.workspaces w where not exists (select 1 from public.workspace_closures c where c.workspace_id=w.id)
      and not exists (select 1 from public.workspace_suspensions s where s.workspace_id=w.id and s.restored_at is null)
  $$;
create or replace function digests_due() returns table (workspace_id uuid,today date)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.id,(now() at time zone w.time_zone)::date from public.workspaces w
    where extract(hour from now() at time zone w.time_zone) between 8 and 11
      and w.digested_on is distinct from (now() at time zone w.time_zone)::date
      and exists (select 1 from public.memberships m where m.workspace_id=w.id and m.digest and m.revoked_at is null)
      and not exists (select 1 from public.workspace_closures c where c.workspace_id=w.id)
      and not exists (select 1 from public.workspace_suspensions s where s.workspace_id=w.id and s.restored_at is null)
  $$;
create or replace function outreach_workspaces() returns table (workspace_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select x.workspace_id from (
      select w.workspace_id from public.outreach_workflows w where w.enabled_at is not null and w.kind<>'survey'
      union select r.workspace_id from public.reminder_rules r where r.enabled_at is not null
      union select o.workspace_id from public.outreach o where o.state='scheduled' and o.due_at<now()-interval '10 minutes'
      union select b.workspace_id from public.broadcasts b where b.approved_at is not null and b.planned_at is null
        and b.stopped_at is null and greatest(b.due_at,b.approved_at)<now()-interval '10 minutes') x
    where not exists (select 1 from public.workspace_suspensions s where s.workspace_id=x.workspace_id and s.restored_at is null)
  $$;

-- Held work of a stopped business is no sign of trouble, neither for the business nor for the service.
create or replace function health_changes() returns table (workspace_id uuid,code text,opened boolean)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    with wrong as (
      select j.workspace_id,'work' code from public.jobs j where (j.failed_at is not null or j.run_at<now()-interval '15 minutes')
        and not exists (select 1 from public.service_pauses p where p.workspace_id=j.workspace_id and p.target=public.pause_target(j.kind))
      union select c.workspace_id,'channel' from public.channels c join public.integrations i on i.workspace_id=c.workspace_id
        and i.id=c.integration_id where c.state='attention' and c.archived_at is null and i.status='active'
      union select i.workspace_id,'website' from public.integrations i where i.kind='commerce' and i.status='active'
        and i.endpoint is not null and i.sync_failure is not null and coalesce(i.synced_at,i.created_at)<now()-interval '1 day'
      union select e.workspace_id,'updates' from public.webhook_endpoints e where e.stopped_at is not null and e.removed_at is null
      union select m.workspace_id,'sending' from public.messages m where m.direction='outgoing' and m.state in ('failed','unsure')
        and coalesce(m.attempted_at,m.created_at)>now()-interval '1 hour' group by 1 having count(*)>=3
      union select u.workspace_id,'ai' from public.ai_usage u where u.finished_at>now()-interval '1 hour' and u.operation<>'test'
        group by 1 having count(*) filter (where u.state='failed')>=5 and count(*) filter (where u.state='done')=0
    ), live as (
      select w.* from wrong w where not exists (select 1 from public.workspace_closures c where c.workspace_id=w.workspace_id)
        and not exists (select 1 from public.workspace_suspensions s where s.workspace_id=w.workspace_id and s.restored_at is null)
    )
    select l.workspace_id,l.code,true from live l where not exists (select 1 from public.health_alerts a
      where a.workspace_id=l.workspace_id and a.code=l.code and a.cleared_at is null)
    union all
    select a.workspace_id,a.code,false from public.health_alerts a where a.cleared_at is null
      and not exists (select 1 from live l where l.workspace_id=a.workspace_id and l.code=a.code)
  $$;
create or replace function operator_health() returns table (
    checked_at timestamptz,worker_at timestamptz,overdue_jobs integer,oldest_overdue timestamptz,backup_at timestamptz)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select now(),(select beat_at from public.worker_beats where name='main'),count(*)::int,min(j.run_at),
      (select beat_at from public.worker_beats where name='backup')
    from public.jobs j where j.failed_at is null and j.run_at<now()-interval '1 minute'
      and (public.runs_suspended(j.kind) or not exists (select 1 from public.workspace_suspensions s
        where s.workspace_id=j.workspace_id and s.restored_at is null))
    having public.acting_operator()
  $$;
create or replace function service_health() returns table (problem text)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select 'worker' where not exists (
      select 1 from public.worker_beats where name='main' and beat_at>now()-interval '2 minutes')
    union all select 'queue' where exists (
      select 1 from public.jobs j where j.failed_at is null and j.run_at<now()-interval '15 minutes'
        and not exists (select 1 from public.service_pauses p
          where p.workspace_id=j.workspace_id and p.target=public.pause_target(j.kind))
        and (public.runs_suspended(j.kind) or not exists (select 1 from public.workspace_suspensions s
          where s.workspace_id=j.workspace_id and s.restored_at is null)))
    union all select 'backup' where not exists (
      select 1 from public.worker_beats where name='backup' and beat_at>now()-interval '26 hours')
  $$;

select let_eraser_in();
