-- The person in each business who hears about every problem. Empty means the owners.
alter table workspaces add column alert_contact text,
  -- How many follow-ups may be more than a day late before somebody is told. Empty turns this off.
  add column late_followups integer default 20 check (late_followups between 1 and 1000);
grant update (alert_contact,late_followups) on workspaces to crm_runtime;

create function alert_people(business uuid) returns table (user_id text,name text)
  language sql stable set search_path=pg_catalog,public,pg_temp as $$
    with team as (
      select m.user_id,m.name,m.role,m.user_id=w.alert_contact named from public.memberships m
        join public.workspaces w on w.id=m.workspace_id
      where m.workspace_id=business and m.revoked_at is null and m.role in ('owner','manager')
    )
    -- Somebody who left or changed roles is nobody to rely on, so the owners take over by themselves.
    select t.user_id,t.name from team t where t.named or (t.role='owner' and not exists (select 1 from team where named))
    order by t.name,t.user_id
  $$;
revoke execute on function alert_people(uuid) from public;
grant execute on function alert_people(uuid) to crm_runtime;

-- `told_to` holds who heard of the problem that is open now. The three below say the same for whoever runs the service.
-- `rung_at` and `mailed` say how far the telling came, so a second try repeats nothing.
alter table health_alerts add column told_to text[],
  add column rung_at timestamptz,
  add column mailed text[] not null default '{}',
  add column platform_state text check (platform_state in ('told','over')),
  add column platform_lead uuid,
  add column platform_at timestamptz,
  drop constraint health_alerts_code_check,
  add constraint health_alerts_code_check
    check (code in ('work','channel','website','updates','sending','ai','late','notices'));

create index tasks_scheduled on tasks(due_at,workspace_id) where status='scheduled';
grant select (workspace_id,status,due_at) on tasks to crm_schedule_reader;
create policy schedule_read on tasks for select to crm_schedule_reader using (true);
grant select (workspace_id,event_name,message_type,received_at) on chatwoot_events to crm_schedule_reader;
create policy schedule_read on chatwoot_events for select to crm_schedule_reader using (true);
grant select (id,late_followups) on workspaces to crm_schedule_reader;
create policy schedule_read on workspaces for select to crm_schedule_reader using (true);
grant select (opened_at,told_at) on health_alerts to crm_schedule_reader;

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
      union select late.workspace_id,'late' from (
          select t.workspace_id,count(*) waiting from public.tasks t
          where t.status='scheduled' and t.due_at<now()-interval '1 day' group by 1) late
        join public.workspaces w on w.id=late.workspace_id where late.waiting>=w.late_followups
      -- Messages keep being found by reading the chats again and none came by itself. One reading that catches up after
      -- a pause is no sign of that, so they must have been found over a quarter of an hour or more.
      union select e.workspace_id,'notices' from public.chatwoot_events e where e.message_type='incoming'
        and e.event_name in ('message_created','message_recovered') and e.received_at>now()-interval '1 hour'
        group by 1 having count(*) filter (where e.event_name='message_created')=0 and count(*)>=3
          and max(e.received_at)-min(e.received_at)>=interval '15 minutes'
      -- These three show only while somebody writes. Silence repairs nothing, so for a day only a success ends them.
      union select a.workspace_id,a.code from public.health_alerts a where a.cleared_at is null and case a.code
        when 'sending' then exists (select 1 from public.messages m where m.workspace_id=a.workspace_id
            and m.direction='outgoing' and m.state in ('failed','unsure') and coalesce(m.attempted_at,m.created_at)>now()-interval '1 day')
          and not exists (select 1 from public.messages m where m.workspace_id=a.workspace_id and m.direction='outgoing'
            and m.state in ('sent','delivered','read') and m.created_at>now()-interval '7 days'
            and coalesce(m.attempted_at,m.created_at)>a.opened_at)
        when 'ai' then exists (select 1 from public.ai_usage u where u.workspace_id=a.workspace_id and u.operation<>'test'
            and u.state='failed' and u.finished_at>now()-interval '1 day')
          and not exists (select 1 from public.ai_usage u where u.workspace_id=a.workspace_id and u.state='done'
            and u.finished_at>a.opened_at)
        when 'notices' then exists (select 1 from public.chatwoot_events e where e.workspace_id=a.workspace_id
            and e.message_type='incoming' and e.event_name='message_recovered' and e.received_at>now()-interval '1 day')
          and not exists (select 1 from public.chatwoot_events e where e.workspace_id=a.workspace_id
            and e.message_type='incoming' and e.event_name='message_created' and e.received_at>a.opened_at)
        else false end
    ), live as (
      select w.* from wrong w where not exists (select 1 from public.workspace_closures c where c.workspace_id=w.workspace_id)
        and not exists (select 1 from public.workspace_suspensions s where s.workspace_id=w.workspace_id and s.restored_at is null)
    )
    -- One that came back within a day stays quiet at first. Once it lasts an hour somebody has to hear of it after all.
    select l.workspace_id,l.code,true from live l where not exists (select 1 from public.health_alerts a
      where a.workspace_id=l.workspace_id and a.code=l.code and a.cleared_at is null
        and (a.told_at>=a.opened_at or (a.told_at>=now()-interval '1 day' and a.opened_at>now()-interval '1 hour')))
    union all
    select a.workspace_id,a.code,false from public.health_alerts a where a.cleared_at is null
      and not exists (select 1 from live l where l.workspace_id=a.workspace_id and l.code=a.code)
  $$;

-- One fault at a provider can reach every business at once. Whoever runs the service then gets one message that names
-- them all, and not one for each. The worker asks for one business and gets what that message has to name.
grant update (platform_state,platform_lead,platform_at) on health_alerts to crm_operator_reader;
create policy operator_tell on health_alerts for update to crm_operator_reader using (true) with check (true);
create function claim_trouble(kind text,ended boolean) returns table (business text,mine boolean)
  language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
  here uuid := nullif(current_setting('crm.workspace',true),'')::uuid;
begin
  -- Names of other businesses are for the worker, which acts for nobody.
  if here is null or coalesce(current_setting('crm.actor',true),'')<>'' then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('trouble '||kind,0));
  with waiting as (
    select a.workspace_id from public.health_alerts a where a.code=kind and case when ended
      then a.platform_state='told' and a.cleared_at is not null
      else a.platform_state is distinct from 'told' and a.cleared_at is null and a.told_at>=a.opened_at end
  )
  update public.health_alerts a set platform_state=case when ended then 'over' else 'told' end,platform_lead=here,platform_at=now()
    from waiting w where a.code=kind and a.workspace_id=w.workspace_id
      and exists (select 1 from waiting where waiting.workspace_id=here)
      and (w.workspace_id=here or (select count(*) from waiting)>3);
  return query select w.name,a.workspace_id=here from public.health_alerts a join public.workspaces w on w.id=a.workspace_id
    where a.code=kind and a.platform_lead=here and a.platform_state=case when ended then 'over' else 'told' end
      and (a.cleared_at is not null)=ended and a.platform_at>now()-interval '1 hour'
    order by 2 desc,1;
end $$;
alter function claim_trouble(text,boolean) owner to crm_operator_reader;
revoke execute on function claim_trouble(text,boolean) from public;
grant execute on function claim_trouble(text,boolean) to crm_runtime;
