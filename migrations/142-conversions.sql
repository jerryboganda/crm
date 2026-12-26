-- What a business reports to Meta about its sales, and who reports what.
create table conversion_settings (
  workspace_id uuid primary key references workspaces(id),
  dataset text not null check (dataset ~ '^\d{5,30}$'),
  -- The key of the dataset at Meta, sealed.
  secret text not null,
  -- Payments verified while this is empty are not reported.
  on_at timestamptz,
  -- Who reports what is paid on the website. Two senders without the same name and number count one sale twice.
  website text not null default 'website' check (website in ('crm','website')),
  chat boolean not null default true,
  needs_consent boolean not null default true,
  contact_details boolean not null default false,
  test_code text check (test_code ~ '^[A-Za-z0-9_-]{3,60}$'),
  -- Why Meta takes nothing at the moment.
  failure text check (failure in ('token','permission')),
  changed_by text not null,
  changed_at timestamptz not null default now(),
  foreign key (workspace_id,changed_by) references memberships(workspace_id,user_id)
);

-- One line for each sale and each full refund, written before Meta is asked. It names no customer.
create table conversion_events (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  ref text not null,
  name text not null check (name in ('Purchase','OrderReturned')),
  event_id text not null check (char_length(event_id) between 1 and 140),
  place text not null check (place in ('chat','website')),
  channel text check (channel in ('whatsapp','messenger','instagram')),
  state text not null default 'queued' check (state in ('queued','sending','sent','unsure','skipped','failed')),
  reason text check (char_length(reason)<=60),
  occurred_at timestamptz not null,
  amount bigint not null check (amount>0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  dataset text,
  test boolean not null default false,
  -- The names of what told Meta whose sale it was, never the values.
  matched text[] not null default '{}',
  -- Set while an earlier try may have arrived.
  attempted_at timestamptz,
  settled_at timestamptz,
  answer_code integer,
  trace text check (char_length(trace)<=100),
  settled_by text,
  created_at timestamptz not null default now(),
  primary key (workspace_id,id),
  unique (workspace_id,ref,name),
  unique (workspace_id,name,event_id),
  foreign key (workspace_id,ref) references orders(workspace_id,ref),
  foreign key (workspace_id,settled_by) references memberships(workspace_id,user_id)
);
create index conversion_events_newest on conversion_events(workspace_id,created_at desc,id desc);

do $$ declare item text; begin
  foreach item in array array['conversion_settings','conversion_events'] loop
    execute format('alter table %I enable row level security',item);
    execute format('alter table %I force row level security',item);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',item);
    execute format('grant select,insert,update on %I to crm_runtime',item);
  end loop;
end $$;
grant delete on conversion_settings to crm_runtime;
create trigger open_only before insert on conversion_settings for each row execute function open_business_only();
create trigger live_conversion after insert or update of state on conversion_events for each row
  execute function announce_change('sale');

-- Whether a person agreed that their purchase is reported to an advertising platform.
do $$ declare old text; begin
  select conname into strict old from pg_constraint where conrelid='conversation_consent_events'::regclass and contype='c'
    and pg_get_constraintdef(oid) like '%sales-followup%';
  execute format('alter table conversation_consent_events drop constraint %I',old);
end $$;
alter table conversation_consent_events add constraint conversation_consent_events_purpose_check
  check (purpose in ('marketing','sales-followup','ads'));

-- The website may say with a payment which browser paid. It goes with the customer as the visit does.
create or replace function forget_order_sources() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  update public.order_sources s set reason='[erased]' from public.orders o,public.quotes q,public.opportunities p,public.conversations c
    where s.workspace_id=new.workspace_id and (o.workspace_id,o.ref)=(s.workspace_id,s.ref)
      and (q.workspace_id,q.id)=(o.workspace_id,o.quote_id) and (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
      and (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id) and c.contact_id=new.id;
  update public.merchant_events e set payload=e.payload-'visit'-'browser' from public.orders o,public.quotes q,public.opportunities p,public.conversations c
    where e.workspace_id=new.workspace_id and e.payload ?| array['visit','browser'] and o.workspace_id=e.workspace_id
      and o.provider_ref in (e.payload->>'orderId',e.payload->>'parentOrderId')
      and (q.workspace_id,q.id)=(o.workspace_id,o.quote_id) and (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
      and (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id) and c.contact_id=new.id;
  update public.touches t set utm_term=null,utm_content=null,source_url=null,click_kind=null from public.conversations c
    where t.workspace_id=new.workspace_id and (c.workspace_id,c.id)=(t.workspace_id,t.conversation_id) and c.contact_id=new.id;
  return null;
end $$;

select let_eraser_in();
