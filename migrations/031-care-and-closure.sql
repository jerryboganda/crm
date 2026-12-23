-- Lets support hold one kind of background work for one business. The work waits in the queue and goes on afterwards.
create table service_pauses (
  workspace_id uuid not null references workspaces(id),
  target text not null check (target in ('followups','ai','updates')),
  reason text not null check (char_length(reason) between 3 and 300),
  paused_by text not null,
  paused_at timestamptz not null default now(),
  primary key (workspace_id,target)
);

create table health_alerts (
  workspace_id uuid not null references workspaces(id),
  code text not null check (code in ('work','channel','website','updates','sending','ai')),
  opened_at timestamptz not null default now(),
  cleared_at timestamptz,
  told_at timestamptz,
  primary key (workspace_id,code)
);

create table workspace_closures (
  workspace_id uuid primary key references workspaces(id),
  requested_by text not null,
  requested_at timestamptz not null default now(),
  erase_at timestamptz not null,
  check (erase_at > requested_at)
);

create table retention_rules (
  workspace_id uuid primary key references workspaces(id),
  files_months integer check (files_months between 1 and 120),
  people_months integer check (people_months between 6 and 120),
  updated_by text not null,
  updated_at timestamptz not null default now()
);

alter table contacts add column erased_at timestamptz;
alter table conversations add column erased_at timestamptz;
alter table memberships add column digest boolean not null default false;
alter table workspaces add column digested_on date;
grant update (digest) on memberships to crm_runtime;
grant update (digested_on) on workspaces to crm_runtime;
alter table exports add column part integer not null default 1 check (part > 0),
  add column after_file uuid;

do $$ declare item text; begin
  foreach item in array array['service_pauses','health_alerts','workspace_closures','retention_rules'] loop
    execute format('alter table %I enable row level security',item);
    execute format('alter table %I force row level security',item);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',item);
    execute format('grant select,insert,update on %I to crm_runtime',item);
    execute format('create policy operator_read on %I for select to crm_operator_reader using (true)',item);
    execute format('grant select on %I to crm_operator_reader',item);
  end loop;
end $$;
grant delete on service_pauses,workspace_closures to crm_runtime;
grant select on service_pauses,workspace_closures to crm_schedule_reader;
create policy schedule_read on service_pauses for select to crm_schedule_reader using (true);
create policy schedule_read on workspace_closures for select to crm_schedule_reader using (true);

-- While a business is closing, nothing may leave it or connect to it. Every way in ends at one of these tables.
create function open_business_only() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  if exists (select 1 from workspace_closures where workspace_id=new.workspace_id) then
    raise exception 'This business is closing' using errcode='CRM01';
  end if;
  return new;
end $$;
do $$ declare item text; begin
  foreach item in array array['api_keys','webhook_endpoints','invitations','ai_services','history_imports'] loop
    execute format('create trigger open_only before insert on %I for each row execute function open_business_only()',item);
  end loop;
end $$;
create trigger open_only before insert or update of status on integrations for each row when (new.status='active')
  execute function open_business_only();
create trigger open_only before insert or update of archived_at on channels for each row when (new.archived_at is null)
  execute function open_business_only();
create trigger open_only before insert on messages for each row when (new.direction='outgoing')
  execute function open_business_only();
create trigger open_only before insert on outreach for each row when (new.state='scheduled')
  execute function open_business_only();

create function pause_target(kind text) returns text language sql immutable set search_path=pg_catalog as $$
  select case when kind in ('outreach.send','away.reply') then 'followups'
    when kind in ('voice.transcribe','reply.check','ai.calibrate') then 'ai'
    when kind='webhook.send' then 'updates' end
$$;
-- Leaves out businesses that already have enough work under way, so one slow address holds up only its own business.
create function due_jobs(kinds text[],batch integer,engaged uuid[],most integer) returns table (workspace_id uuid,id uuid)
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    select j.workspace_id,j.id from (
      select r.workspace_id,r.id,r.run_at,
        row_number() over (partition by r.workspace_id order by r.run_at,r.id) lane_position
      from public.jobs r where r.run_at<=now() and r.failed_at is null and r.kind=any(kinds)
        and r.workspace_id<>all(engaged)
        and not exists (select 1 from public.service_pauses p where p.workspace_id=r.workspace_id and p.target=public.pause_target(r.kind))
        and (r.kind=any(array['export.build','export.expire','billing.sync','workspace.close','workspace.erase','customer.forget'])
          or not exists (select 1 from public.workspace_closures c where c.workspace_id=r.workspace_id))
    ) j where j.lane_position<=most order by j.lane_position,j.run_at,j.workspace_id,j.id limit least(batch,64)
  $$;
alter function due_jobs(text[],integer,uuid[],integer) owner to crm_schedule_reader;
revoke execute on function due_jobs(text[],integer,uuid[],integer) from public;
grant execute on function due_jobs(text[],integer,uuid[],integer) to crm_runtime;

create function open_workspaces() returns table (workspace_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select id from public.workspaces w where not exists (select 1 from public.workspace_closures c where c.workspace_id=w.id)
  $$;

-- The queue's own role looks for trouble. The console's role still cannot read a single column of a message.
grant select (workspace_id,state,archived_at,integration_id) on channels to crm_schedule_reader;
grant select (workspace_id,stopped_at,removed_at) on webhook_endpoints to crm_schedule_reader;
grant select (workspace_id,direction,state,created_at,attempted_at) on messages to crm_schedule_reader;
grant select (workspace_id,state,finished_at,operation) on ai_usage to crm_schedule_reader;
grant select (workspace_id,code,cleared_at) on health_alerts to crm_schedule_reader;
grant select (id,sync_failure,created_at) on integrations to crm_schedule_reader;
do $$ declare item text; begin
  foreach item in array array['channels','webhook_endpoints','messages','ai_usage','health_alerts'] loop
    execute format('create policy schedule_read on %I for select to crm_schedule_reader using (true)',item);
  end loop;
end $$;

-- Names businesses and problems only. What opened and what cleared since the last look.
create function health_changes() returns table (workspace_id uuid,code text,opened boolean)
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
    )
    select l.workspace_id,l.code,true from live l where not exists (select 1 from public.health_alerts a
      where a.workspace_id=l.workspace_id and a.code=l.code and a.cleared_at is null)
    union all
    select a.workspace_id,a.code,false from public.health_alerts a where a.cleared_at is null
      and not exists (select 1 from live l where l.workspace_id=a.workspace_id and l.code=a.code)
  $$;
create function operators_to_tell() returns table (user_id text)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select user_id from public.operators
  $$;
create function operator_alerts() returns table (workspace_id uuid,business text,code text,opened_at timestamptz)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select a.workspace_id,w.name,a.code,a.opened_at from public.health_alerts a join public.workspaces w on w.id=a.workspace_id
    where public.acting_operator() and a.cleared_at is null order by a.opened_at,a.workspace_id,a.code limit 200
  $$;
create function operator_pauses() returns table (workspace_id uuid,business text,target text,reason text,paused_at timestamptz)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select p.workspace_id,w.name,p.target,p.reason,p.paused_at from public.service_pauses p
      join public.workspaces w on w.id=p.workspace_id
    where public.acting_operator() order by p.paused_at desc,p.workspace_id,p.target limit 200
  $$;
create function operator_closures() returns table (workspace_id uuid,business text,requested_at timestamptz,erase_at timestamptz)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select c.workspace_id,w.name,c.requested_at,c.erase_at from public.workspace_closures c
      join public.workspaces w on w.id=c.workspace_id where public.acting_operator() order by c.erase_at limit 200
  $$;
-- Businesses where it is eight in the morning or later and today's summary has not gone out.
create function digests_due() returns table (workspace_id uuid,today date)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.id,(now() at time zone w.time_zone)::date from public.workspaces w
    where extract(hour from now() at time zone w.time_zone) between 8 and 11
      and w.digested_on is distinct from (now() at time zone w.time_zone)::date
      and exists (select 1 from public.memberships m where m.workspace_id=w.id and m.digest and m.revoked_at is null)
      and not exists (select 1 from public.workspace_closures c where c.workspace_id=w.id)
  $$;
grant select (digest,revoked_at,workspace_id) on memberships to crm_operator_reader;
grant select (time_zone,digested_on) on workspaces to crm_operator_reader;

-- What stays behind when a business is erased: that it existed, and what it paid for this service.
create table erased_workspaces (
  id uuid primary key,
  closed_at timestamptz not null,
  erased_at timestamptz not null default now()
);
create table erased_income (
  month date not null,
  currency char(3) not null,
  live boolean not null,
  paid bigint not null,
  refunded bigint not null,
  primary key (month,currency,live)
);
grant select on erased_workspaces,erased_income to crm_operator_reader;

create or replace function operator_income() returns table (
    month date,workspace_id uuid,currency text,live boolean,paid bigint,refunded bigint)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select date_trunc('month',i.created_at at time zone 'UTC')::date,i.workspace_id,i.currency::text,s.live,
      sum(i.paid)::bigint,sum(i.refunded)::bigint
    from public.platform_invoices i join public.subscriptions s on s.workspace_id=i.workspace_id
    where public.acting_operator() and i.created_at>now()-interval '12 months'
    group by 1,2,3,4
    union all
    select e.month,null::uuid,e.currency::text,e.live,e.paid,e.refunded from public.erased_income e
    where public.acting_operator() and e.month>now()-interval '13 months'
    order by 1 desc,2,3
  $$;

do $$ begin
  if not exists (select 1 from pg_roles where rolname='crm_eraser') then
    create role crm_eraser nologin noinherit nobypassrls;
  end if;
end $$;
grant usage on schema public to crm_eraser;
grant insert on erased_workspaces to crm_eraser;
-- A changed contact still tells the business's own systems.
grant insert on jobs,webhook_deliveries to crm_eraser;
grant select,insert,update on erased_income to crm_eraser;
-- The eraser sees one business at a time, like everyone else.
create function let_eraser_in() returns void language plpgsql set search_path=public,pg_temp as $$
declare item text; begin
  for item in select c.relname from pg_class c join pg_attribute a on a.attrelid=c.oid
    where c.relnamespace='public'::regnamespace and c.relkind='r'
      and a.attname=case when c.relname='workspaces' then 'id' else 'workspace_id' end and not a.attisdropped
      and not exists (select 1 from pg_policy p where p.polrelid=c.oid and p.polname='erase_scope') loop
    execute format('create policy erase_scope on %I to crm_eraser using (%I::text=current_setting(''crm.workspace'',true))',
      item,case when item='workspaces' then 'id' else 'workspace_id' end);
    execute format('grant select,update,delete on %I to crm_eraser',item);
  end loop;
end $$;
revoke execute on function let_eraser_in() from public;
select let_eraser_in();

create function forget_customer(who uuid) returns void
  language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare home uuid := current_setting('crm.workspace')::uuid; chats uuid[]; deals uuid[]; refs text[];
begin
  select coalesce(array_agg(id),'{}') into chats from public.conversations where workspace_id=home and contact_id=who;
  select coalesce(array_agg(id),'{}') into deals from public.opportunities where workspace_id=home and conversation_id=any(chats);
  select coalesce(array_agg(o.ref),'{}') into refs from public.orders o join public.quotes q
    on q.workspace_id=o.workspace_id and q.id=o.quote_id where o.workspace_id=home and q.opportunity_id=any(deals);
  -- Judgements stay as figures. The words they quoted go.
  update public.review_decisions set reason='[erased]',correction=null where workspace_id=home
    and review_id in (select id from public.reviews where workspace_id=home and conversation_id=any(chats));
  update public.reviews set excerpt='[erased]',problem=null,correction=null,evidence='[]' where workspace_id=home and conversation_id=any(chats);
  delete from public.ai_drafts where workspace_id=home and conversation_id=any(chats);
  delete from public.transcripts where workspace_id=home and conversation_id=any(chats);
  delete from public.offer_readings where workspace_id=home and conversation_id=any(chats);
  delete from public.attachments where workspace_id=home and conversation_id=any(chats);
  update public.outreach set text=case when text is not null then '[erased]' end,template=null where workspace_id=home and conversation_id=any(chats);
  update public.messages set text='',template=null,source_id=null where workspace_id=home and conversation_id=any(chats);
  update public.outreach set state='stopped',reason='erased',settled_at=now() where workspace_id=home and conversation_id=any(chats) and state='scheduled';
  update public.tasks set status='cancelled' where workspace_id=home and opportunity_id=any(deals) and status='scheduled';
  delete from public.notifications where workspace_id=home and conversation_id=any(chats);
  delete from public.inbox_escalations where workspace_id=home and conversation_id=any(chats);
  update public.tasks set note='' where workspace_id=home and opportunity_id=any(deals);
  update public.quotes set deliver_to=null,checkout_url=null where workspace_id=home and opportunity_id=any(deals);
  update public.touches set click_id=null,landing=null where workspace_id=home and conversation_id=any(chats);
  update public.manual_payments set note=null,reference='[erased]' where workspace_id=home and ref=any(refs);
  update public.merchant_events set payload='{"erased":true}' where workspace_id=home and (payload->>'ref'=any(refs)
    or payload->'account'->>'id' in (select external_id from public.customer_accounts where workspace_id=home and contact_id=who));
  update public.conversations set erased_at=now(),person_key=null,priority_reason=null,external_id=null,waiting_since=null,
    resolved_at=coalesce(resolved_at,now()) where workspace_id=home and id=any(chats);
  delete from public.account_requests where workspace_id=home and contact_id=who;
  delete from public.customer_accounts where workspace_id=home and contact_id=who;
  delete from public.contact_sources where workspace_id=home and contact_id=who;
  delete from public.contact_identities where workspace_id=home and contact_id=who;
  update public.contacts set erased_at=now(),updated_at=now(),profession=null,country=null,language=null,interests='{}',labels='{}',
    name=(select case locale when 'ar' then 'عميل محذوف' else 'Removed customer' end from public.workspaces where id=home)
    where workspace_id=home and id=who;
end $$;

-- One statement removes every row, so records that point at each other can go together.
create function erase_workspace(target uuid) returns void
  language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare everything text;
begin
  if not exists (select 1 from public.workspace_closures where workspace_id=target and erase_at<=now()) then
    raise exception 'This business is not due to be erased';
  end if;
  insert into public.erased_workspaces (id,closed_at)
    select target,requested_at from public.workspace_closures where workspace_id=target;
  insert into public.erased_income (month,currency,live,paid,refunded)
    select date_trunc('month',i.created_at at time zone 'UTC')::date,i.currency,s.live,sum(i.paid),sum(i.refunded)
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

do $$ declare signature text; begin
  foreach signature in array array['open_workspaces()','operators_to_tell()','operator_alerts()',
    'operator_pauses()','operator_closures()','digests_due()'] loop
    execute format('alter function %s owner to crm_operator_reader',signature);
    execute format('revoke execute on function %s from public',signature);
    execute format('grant execute on function %s to crm_runtime',signature);
  end loop;
  alter function health_changes() owner to crm_schedule_reader;
  revoke execute on function health_changes() from public;
  grant execute on function health_changes() to crm_runtime;
  foreach signature in array array['forget_customer(uuid)','erase_workspace(uuid)'] loop
    execute format('alter function %s owner to crm_eraser',signature);
    execute format('revoke execute on function %s from public',signature);
    execute format('grant execute on function %s to crm_runtime',signature);
  end loop;
end $$;
