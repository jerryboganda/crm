-- What a business wants to know about its customers, in its own words.
create table custom_fields (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  -- What files and programs call it. It stays when the name changes, so a new name breaks nothing outside.
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label_en text not null check (char_length(label_en) between 1 and 60),
  label_ar text not null check (char_length(label_ar) between 1 and 60),
  type text not null check (type in ('text','number','date','choice')),
  -- For a choice: {value, en, ar}, and retired once it is no longer offered but somebody still has it.
  options jsonb not null default '[]' check (jsonb_typeof(options)='array'),
  required boolean not null default false,
  position integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  primary key (workspace_id,id),
  unique (workspace_id,key),
  check ((type='choice') = (jsonb_array_length(options)>0))
);

-- A row without a value says that somebody emptied the box, so an old backup does not fill it again.
create table contact_field_values (
  workspace_id uuid not null,
  contact_id uuid not null,
  field_id uuid not null,
  text_value text check (char_length(text_value) between 1 and 500),
  number_value numeric(15,4),
  -- A plain day, such as a birthday. It is the same day in every time zone.
  date_value date,
  updated_at timestamptz not null default now(),
  primary key (workspace_id,contact_id,field_id),
  foreign key (workspace_id,contact_id) references contacts(workspace_id,id),
  foreign key (workspace_id,field_id) references custom_fields(workspace_id,id),
  check (num_nonnulls(text_value,number_value,date_value)<=1)
);
create index contact_field_dates on contact_field_values(workspace_id,field_id,date_value) where date_value is not null;

-- The zone this customer lives in, as an IANA name. Empty means that nobody has said.
alter table contacts add column time_zone text check (time_zone ~ '^[A-Za-z][A-Za-z0-9_+/-]{0,63}$');

-- Until now every business had one fixed box for a profession. It becomes a field of the businesses that used it.
-- A non-superuser owner is also subject to forced row security, which would hide every row from this.
alter table contacts no force row level security;
alter table broadcasts no force row level security;
alter table workspaces no force row level security;
-- The id comes from the business, so a backup that runs this script later agrees with the live records.
-- Its two fixed digits make it a valid name-based UUID, which every screen and action asks for.
insert into custom_fields (workspace_id,id,key,label_en,label_ar,type,position,created_at,updated_at)
  select w.id,overlay(overlay(md5(w.id::text||':profession') placing '3' from 13) placing '8' from 17)::uuid,'profession','Profession','المهنة','text',1,w.created_at,w.created_at
  from workspaces w where exists (select 1 from contacts c where c.workspace_id=w.id and c.profession is not null)
    -- A saved audience that named a profession nobody has must go on reaching nobody.
    or exists (select 1 from broadcasts b where b.workspace_id=w.id and jsonb_array_length(coalesce(b.audience->'professions','[]'))>0);
insert into contact_field_values (workspace_id,contact_id,field_id,text_value,updated_at)
  select workspace_id,id,overlay(overlay(md5(workspace_id::text||':profession') placing '3' from 13) placing '8' from 17)::uuid,profession,updated_at from contacts where profession is not null;
update broadcasts set audience=(audience-'professions')||jsonb_build_object('fields',
  case when jsonb_array_length(audience->'professions')>0 then jsonb_build_array(jsonb_build_object(
    'field',overlay(overlay(md5(workspace_id::text||':profession') placing '3' from 13) placing '8' from 17)::uuid,'values',audience->'professions','from',null,'to',null))
  else '[]'::jsonb end) where audience ? 'professions';
alter table contacts drop column profession;
alter table contacts force row level security;
alter table broadcasts force row level security;
alter table workspaces force row level security;

do $$ declare item text; begin
  foreach item in array array['custom_fields','contact_field_values'] loop
    execute format('alter table %I enable row level security',item);
    execute format('alter table %I force row level security',item);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',item);
    execute format('grant select,insert on %I to crm_runtime',item);
  end loop;
end $$;
grant update (label_en,label_ar,options,required,position,updated_at,archived_at) on custom_fields to crm_runtime;
grant update (text_value,number_value,date_value,updated_at) on contact_field_values to crm_runtime;
select let_eraser_in();

create or replace function forget_customer(who uuid) returns void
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
  delete from public.contact_field_values where workspace_id=home and contact_id=who;
  delete from public.contact_identities where workspace_id=home and contact_id=who;
  update public.contacts set erased_at=now(),updated_at=now(),time_zone=null,country=null,language=null,interests='{}',labels='{}',
    name=(select case locale when 'ar' then 'عميل محذوف' else 'Removed customer' end from public.workspaces where id=home)
    where workspace_id=home and id=who;
end $$;
