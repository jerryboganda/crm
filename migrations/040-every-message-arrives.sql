-- How far each chat has been read at the message server. It starts empty, so every chat is read whole once more. That
-- also brings back what the earlier limit of 200 messages left out.
alter table conversations add column read_to bigint check (read_to>0);
grant update (read_to) on conversations to crm_runtime;

-- What only the bytes show, and some channels refuse: a moving WebP, or Ogg sound that is not Opus.
alter table attachments add column variant text check (variant in ('moving','not-opus'));

-- `message_recovered` marks a message no webhook brought. `seen_at` is when a customer's message first showed on a
-- screen that was already open and online.
alter table chatwoot_events
  drop constraint chatwoot_events_event_name_check,
  add check (event_name in ('message_created','message_updated','message_recovered')),
  add column seen_at timestamptz;
grant update (seen_at) on chatwoot_events to crm_runtime;
create index chatwoot_events_arrived on chatwoot_events(received_at)
  where message_type='incoming' and event_name in ('message_created','message_recovered');

grant select (workspace_id,event_name,message_type,source_created_at,received_at,seen_at) on chatwoot_events
  to crm_operator_reader;
create policy operator_read on chatwoot_events for select to crm_operator_reader using (true);

-- Seconds from this server's receipt to a screen, and apart from it the seconds a message took to get here.
create function operator_delays() returns table (
    hours integer,seen integer,quick integer,seen_half double precision,seen_most double precision,
    arrived integer,outside_half double precision,outside_most double precision,recovered integer)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    with events as (
      select received_at,event_name='message_recovered' found_late,
        extract(epoch from seen_at-received_at)::float8 shown,
        case when event_name='message_created'
          then greatest(0,extract(epoch from received_at-source_created_at))::float8 end outside
      from public.chatwoot_events where message_type='incoming'
        and event_name in ('message_created','message_recovered') and received_at>now()-interval '7 days')
    select span.hours,count(e.shown)::int,(count(*) filter (where e.shown<=2))::int,
      percentile_cont(0.5) within group (order by e.shown),percentile_cont(0.95) within group (order by e.shown),
      count(e.outside)::int,
      percentile_cont(0.5) within group (order by e.outside),percentile_cont(0.95) within group (order by e.outside),
      (count(*) filter (where e.found_late))::int
    from (values (24),(168)) span(hours)
      left join events e on e.received_at>now()-make_interval(hours=>span.hours)
    where public.acting_operator() group by span.hours order by span.hours
  $$;
alter function operator_delays() owner to crm_operator_reader;
revoke execute on function operator_delays() from public;
grant execute on function operator_delays() to crm_runtime;
