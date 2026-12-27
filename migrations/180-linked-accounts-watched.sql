-- Which model wrote a suggestion. Staff may get them from another one than the agent uses, and only what the agent's own
-- model wrote is an example of the agent.
alter table ai_drafts add column made_with text check (char_length(made_with) <= 1000);
alter table ai_drafts no force row level security;
alter table ai_services no force row level security;
update ai_drafts d set made_with=concat_ws(' ',s.provider,s.endpoint,s.model) from ai_services s
  where (s.workspace_id,s.id)=(d.workspace_id,d.service_id);
alter table ai_drafts force row level security;
alter table ai_services force row level security;

grant select (workspace_id,provider,status) on linked_accounts to crm_schedule_reader;
create policy schedule_read on linked_accounts for select to crm_schedule_reader using (true);
grant select (workspace_id,feature,state,finished_at) on linked_usage to crm_schedule_reader;
create policy schedule_read on linked_usage for select to crm_schedule_reader using (true);
grant select (workspace_id,feature,source,enabled) on ai_feature_settings to crm_schedule_reader;
create policy schedule_read on ai_feature_settings for select to crm_schedule_reader using (true);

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
      -- A linked account is watched the same way. Once its sign-in has ended nothing is tried, so nothing would fail either.
      union select u.workspace_id,'ai' from public.linked_usage u where u.finished_at>now()-interval '1 hour'
        and u.feature not in ('agent_test','calibration','profile_trial')
        group by 1 having count(*) filter (where u.state='failed')>=5 and count(*) filter (where u.state='done')=0
      union select a.workspace_id,'ai' from public.linked_accounts a where a.status='needs_reconnect' and exists (
        select 1 from public.ai_feature_settings f where f.workspace_id=a.workspace_id and f.source=a.provider and f.enabled)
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
          or exists (select 1 from public.linked_usage u where u.workspace_id=a.workspace_id
            and u.feature not in ('agent_test','calibration','profile_trial') and u.state='failed'
            and u.finished_at>now()-interval '1 day')
          and not exists (select 1 from public.linked_usage u where u.workspace_id=a.workspace_id and u.state='done'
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
