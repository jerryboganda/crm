-- What the service says about itself on its public pages. There is one service, so there is one row.
create table service_pages (
  one boolean primary key default true check (one),
  details jsonb not null check (jsonb_typeof(details)='object' and octet_length(details::text)<=120000),
  shown boolean not null default false,
  changed_at timestamptz not null default now(),
  changed_by text not null
);
grant select,insert,update on service_pages to crm_operator_reader;

-- The app checks again that nothing is missing. A draft never leaves this function.
create function public_pages() returns table (details jsonb,changed_at timestamptz)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select details,changed_at from public.service_pages where shown
  $$;
create function operator_pages() returns table (details jsonb,shown boolean,changed_at timestamptz)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select details,shown,changed_at from public.service_pages where public.acting_operator()
  $$;
create function save_pages(told jsonb,visible boolean) returns timestamptz
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    insert into public.service_pages (details,shown,changed_by)
      select told,visible,current_setting('crm.actor',true) where public.acting_operator()
      on conflict (one) do update set details=excluded.details,shown=excluded.shown,changed_by=excluded.changed_by,
        changed_at=case when service_pages.details=excluded.details then service_pages.changed_at else now() end
      returning changed_at
  $$;

-- What Meta asked for. It holds no name and no Meta number. The digest only tells a repeat from a new request.
create table meta_requests (
  code text primary key check (code ~ '^[a-f0-9]{20}$'),
  kind text not null check (kind in ('permission','deletion')),
  digest text not null unique check (digest ~ '^[a-f0-9]{64}$'),
  received_at timestamptz not null default now()
);
grant select,insert on meta_requests to crm_runtime;
grant select on meta_requests to crm_operator_reader;

-- Who let this service into which account at Meta. Meta names only a person or an account when that ends.
create table meta_grants (
  workspace_id uuid not null,
  channel_id uuid not null,
  account text not null check (account ~ '^\d{5,30}$'),
  person text check (person ~ '^\d{3,40}$'),
  -- The channel's present key is from this moment. News from before it is about an older key.
  opened_at timestamptz not null,
  checked_at timestamptz,
  ended_at timestamptz,
  ended_how text check (ended_how in ('owner','permission','deletion','account')),
  request text references meta_requests(code),
  -- When the message server had let go of the account and its key.
  cleared_at timestamptz,
  primary key (workspace_id,channel_id),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id),
  check ((ended_at is null)=(ended_how is null)),
  check (cleared_at is null or (ended_at is not null and person is null))
);
create index meta_grants_person on meta_grants(person) where person is not null;
create index meta_grants_account on meta_grants(account) where cleared_at is null;
create index meta_grants_request on meta_grants(request) where request is not null;
alter table meta_grants enable row level security;
alter table meta_grants force row level security;
create policy workspace_scope on meta_grants to crm_runtime using (workspace_id::text=current_setting('crm.workspace',true))
  with check (workspace_id::text=current_setting('crm.workspace',true));
grant select,insert,update on meta_grants to crm_runtime;

-- These lookups span businesses, so they answer with ids and counts only.
grant select on meta_requests to crm_directory_reader;
grant select (workspace_id,channel_id,account,person,opened_at,ended_at,request,cleared_at) on meta_grants to crm_directory_reader;
create policy directory_read on meta_grants for select to crm_directory_reader using (true);
create function meta_grants_of(who text,held text,made_before timestamptz) returns table (workspace_id uuid,channel_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select g.workspace_id,g.channel_id from public.meta_grants g
    where g.cleared_at is null and (g.person=who or g.account=held) and g.opened_at<=made_before
    order by g.workspace_id,g.channel_id
  $$;
create function meta_grants_open() returns table (workspace_id uuid,channel_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select g.workspace_id,g.channel_id from public.meta_grants g where g.ended_at is null
  $$;
create function meta_request_state(wanted text) returns table (kind text,received_at timestamptz,held integer,waiting integer,done_at timestamptz)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select r.kind,r.received_at,count(g.channel_id)::int,
      (count(g.channel_id) filter (where g.cleared_at is null))::int,max(g.cleared_at)
    from public.meta_requests r left join public.meta_grants g on g.request=r.code where r.code=wanted group by r.code
  $$;
do $$ declare signature text; begin
  foreach signature in array array['meta_grants_of(text,text,timestamptz)','meta_grants_open()','meta_request_state(text)'] loop
    execute format('alter function %s owner to crm_directory_reader',signature);
    execute format('revoke execute on function %s from public',signature);
    execute format('grant execute on function %s to crm_runtime',signature);
  end loop;
end $$;

create policy operator_read on meta_grants for select to crm_operator_reader using (true);
grant select (channel_id,request,cleared_at) on meta_grants to crm_operator_reader;
create function operator_meta_requests() returns table (code text,kind text,received_at timestamptz,held integer,waiting integer)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select r.code,r.kind,r.received_at,count(g.channel_id)::int,(count(g.channel_id) filter (where g.cleared_at is null))::int
    from public.meta_requests r left join public.meta_grants g on g.request=r.code
    where public.acting_operator() group by r.code order by r.received_at desc,r.code limit 20
  $$;
do $$ declare signature text; begin
  foreach signature in array array['public_pages()','operator_pages()','save_pages(jsonb,boolean)','operator_meta_requests()'] loop
    execute format('alter function %s owner to crm_operator_reader',signature);
    execute format('revoke execute on function %s from public',signature);
    execute format('grant execute on function %s to crm_runtime',signature);
  end loop;
end $$;

-- The link in an email is proof enough that its reader asked to be left alone.
alter table conversation_consent_events add column by_link boolean not null default false;
do $$ declare old text; begin
  select conname into strict old from pg_constraint where conrelid='conversation_consent_events'::regclass and contype='c'
    and pg_get_constraintdef(oid) like '%recorded_by IS NOT NULL%message_id IS NOT NULL%';
  execute format('alter table conversation_consent_events drop constraint %I',old);
end $$;
alter table conversation_consent_events add check (recorded_by is not null or message_id is not null or by_link);

select let_eraser_in();
