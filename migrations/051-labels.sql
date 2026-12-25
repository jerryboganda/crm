-- Labels a business defines once, each with a colour of its own, and everyone puts on customers.
create table labels (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  -- New ones stop at 60 letters. A saved audience could name a longer one.
  name text not null check (char_length(name) between 1 and 140),
  colour text not null check (colour ~ '^#[0-9a-f]{6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  primary key (workspace_id,id)
);

-- A label that was taken off keeps its row, so an old backup does not put it back.
create table contact_labels (
  workspace_id uuid not null,
  contact_id uuid not null,
  label_id uuid not null,
  applied_at timestamptz not null default now(),
  removed_at timestamptz,
  primary key (workspace_id,contact_id,label_id),
  foreign key (workspace_id,contact_id) references contacts(workspace_id,id),
  foreign key (workspace_id,label_id) references labels(workspace_id,id)
);
create index contact_labels_label on contact_labels(workspace_id,label_id) where removed_at is null;

-- Until now people typed labels by hand. Those that differ only in capitals or spaces become one label.
create function tidy_label(typed text) returns text language sql immutable as
  $$ select btrim(regexp_replace(typed,'[\s\u00a0\u2000-\u200a\u202f\u205f\u3000]+',' ','g')) $$;
-- The id comes from the name, so a backup that runs this script later agrees with the live records.
-- Its two fixed digits make it a valid name-based UUID, which every screen and action asks for.
create function typed_label(workspace uuid,name text) returns uuid language sql immutable as
  $$ select overlay(overlay(md5(workspace::text||':label:'||lower(name)) placing '3' from 13) placing '8' from 17)::uuid $$;
-- A non-superuser owner is also subject to forced row security, which would hide every row from this.
alter table contacts no force row level security;
alter table broadcasts no force row level security;
alter table workspaces no force row level security;
insert into labels (workspace_id,id,name,colour)
  select workspace_id,typed_label(workspace_id,lower(name)),mode() within group (order by name),
    (array['#1f6f8b','#b5651d','#6a4c93','#2e7d32','#c2185b','#33691e','#5d4037','#3949ab'])[
      1+(row_number() over (partition by workspace_id order by count(*) desc,lower(name))-1)%8]
  from (select c.workspace_id,tidy_label(x.typed) name from contacts c cross join unnest(c.labels) x(typed)
    -- A saved audience that named a label nobody has must go on reaching nobody.
    union all select b.workspace_id,tidy_label(x.typed) from broadcasts b
      cross join jsonb_array_elements_text(coalesce(b.audience->'labels','[]')) x(typed)) typed
  where name<>'' group by workspace_id,lower(name);
insert into contact_labels (workspace_id,contact_id,label_id,applied_at)
  select distinct c.workspace_id,c.id,typed_label(c.workspace_id,tidy_label(x.typed)),c.updated_at
  from contacts c cross join unnest(c.labels) x(typed) where tidy_label(x.typed)<>'';
-- An owner agreed to one spelling. Where joining the others adds people, somebody has to agree again.
update broadcasts b set approved_by=null,approved_at=null,started_at=null,asked_by=coalesce(asked_by,approved_by)
  where approved_at is not null and planned_at is null and stopped_at is null and exists (
    select 1 from contacts c cross join unnest(c.labels) had(typed)
      cross join jsonb_array_elements_text(coalesce(b.audience->'labels','[]')) x(typed)
    where c.workspace_id=b.workspace_id and lower(tidy_label(had.typed))=lower(tidy_label(x.typed))
      and not b.audience->'labels' ? had.typed);
update broadcasts b set audience=jsonb_set(audience,'{labels}',(
    select jsonb_agg(distinct typed_label(b.workspace_id,tidy_label(x.typed)))
    from jsonb_array_elements_text(b.audience->'labels') x(typed)))
  where jsonb_array_length(coalesce(audience->'labels','[]'))>0;
alter table contacts drop column labels;
alter table contacts force row level security;
alter table broadcasts force row level security;
alter table workspaces force row level security;
drop function typed_label(uuid,text);
drop function tidy_label(text);

do $$ declare item text; begin
  foreach item in array array['labels','contact_labels'] loop
    execute format('alter table %I enable row level security',item);
    execute format('alter table %I force row level security',item);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',item);
    execute format('grant select,insert on %I to crm_runtime',item);
  end loop;
end $$;
grant update (name,colour,updated_at,archived_at) on labels to crm_runtime;
grant update (applied_at,removed_at) on contact_labels to crm_runtime;
select let_eraser_in();
create trigger hook_contact_label after insert or update on contact_labels
  for each row execute function tell_webhooks('contact.changed','contact_id');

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
  delete from public.contact_labels where workspace_id=home and contact_id=who;
  delete from public.contact_identities where workspace_id=home and contact_id=who;
  update public.contacts set erased_at=now(),updated_at=now(),time_zone=null,country=null,language=null,interests='{}',
    name=(select case locale when 'ar' then 'عميل محذوف' else 'Removed customer' end from public.workspaces where id=home)
    where workspace_id=home and id=who;
end $$;
