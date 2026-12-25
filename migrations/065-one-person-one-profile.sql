-- Two profiles of one person become one. The one that was merged stays as an empty record that points at the other, so
-- an old link still leads somewhere and undoing it finds everything where it was.
alter table contacts add column merged_into uuid check (merged_into<>id),
  add foreign key (workspace_id,merged_into) references contacts(workspace_id,id);
create index contacts_merged on contacts(workspace_id,merged_into) where merged_into is not null;

-- What two spellings of one number or address have in common. `same_number` decides about phones.
alter table contact_identities add column match text not null generated always as
  (case kind when 'phone' then right(regexp_replace(value,'\D','','g'),8) else lower(value) end) stored;
create index contact_identities_match on contact_identities(workspace_id,kind,match);

-- The person on the message server who started the chat. Undoing a merge gives chats that came later back by it.
alter table conversations add column source_person bigint;
alter table conversations no force row level security;
alter table channels no force row level security;
alter table contact_sources no force row level security;
update conversations c set source_person=s.person from channels h,
  (select workspace_id,contact_id,integration_id,min(external_id) person from contact_sources
    group by 1,2,3 having count(*)=1) s
  where (h.workspace_id,h.id)=(c.workspace_id,c.channel_id) and c.external_id is not null
    and (s.workspace_id,s.contact_id,s.integration_id)=(c.workspace_id,c.contact_id,h.integration_id);
alter table conversations force row level security;
alter table channels force row level security;
alter table contact_sources force row level security;

create table contact_merges (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  kept_id uuid not null,
  merged_id uuid not null,
  -- Why the two were suggested, without the number or address itself.
  reasons text[] not null check (cardinality(reasons)>0 and reasons<@array['phone','email','account']),
  -- The id of every record that moved, and what the kept profile held before and after.
  moved jsonb not null,
  merged_by text not null,
  merged_at timestamptz not null default now(),
  undone_by text,
  undone_at timestamptz,
  primary key (workspace_id,id),
  foreign key (workspace_id,kept_id) references contacts(workspace_id,id),
  foreign key (workspace_id,merged_id) references contacts(workspace_id,id),
  foreign key (workspace_id,merged_by) references memberships(workspace_id,user_id),
  foreign key (workspace_id,undone_by) references memberships(workspace_id,user_id),
  check (kept_id<>merged_id),
  check ((undone_at is null)=(undone_by is null))
);
create unique index contact_merges_standing on contact_merges(workspace_id,merged_id) where undone_at is null;
create index contact_merges_kept on contact_merges(workspace_id,kept_id);

-- What is known about two profiles together: that the website named an account of the other, or that somebody looked
-- and said they are two people.
create table contact_pairs (
  workspace_id uuid not null,
  one_id uuid not null,
  two_id uuid not null,
  account_id uuid,
  claimed_at timestamptz,
  kept_apart_by text,
  kept_apart_at timestamptz,
  primary key (workspace_id,one_id,two_id),
  foreign key (workspace_id,one_id) references contacts(workspace_id,id),
  foreign key (workspace_id,two_id) references contacts(workspace_id,id),
  foreign key (workspace_id,account_id) references customer_accounts(workspace_id,id),
  foreign key (workspace_id,kept_apart_by) references memberships(workspace_id,user_id),
  check (one_id<two_id),
  check ((account_id is null)=(claimed_at is null)),
  check ((kept_apart_at is null)=(kept_apart_by is null))
);
create index contact_pairs_two on contact_pairs(workspace_id,two_id);

do $$ declare item text; begin
  foreach item in array array['contact_merges','contact_pairs'] loop
    execute format('alter table %I enable row level security',item);
    execute format('alter table %I force row level security',item);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))',item);
    execute format('grant select,insert on %I to crm_runtime',item);
  end loop;
end $$;
grant update (undone_by,undone_at) on contact_merges to crm_runtime;
grant update (account_id,claimed_at,kept_apart_by,kept_apart_at) on contact_pairs to crm_runtime;
grant update (contact_id) on contact_sources, customer_accounts, account_requests to crm_runtime;
-- Undoing a merge takes back the values and labels that it added.
grant delete on contact_field_values, contact_labels to crm_runtime;

-- Whether two ways of writing a phone number reach one phone. A number without its country code fits one with it,
-- unless the profile is known to belong to another country.
create function same_number(one text,one_country text,two text,two_country text) returns boolean
  language plpgsql immutable set search_path=pg_catalog,public,pg_temp as $$
declare
  a text := regexp_replace(regexp_replace(one,'\D','','g'),'^00','');
  b text := regexp_replace(regexp_replace(two,'\D','','g'),'^00','');
  short text; long text; code text; home text; there text;
begin
  if a=b then return true; end if;
  if length(a)=length(b) then return false; end if;
  if length(a)<length(b) then short := a; long := b; home := one_country;
  else short := b; long := a; home := two_country; end if;
  -- Written with its plus or its 00, the shorter one is already whole.
  if (case when short=a then one else two end) ~ '^\s*(\+|00)' then return false; end if;
  short := regexp_replace(short,'^0','');
  if length(short)<8 or right(long,length(short))<>short then return false; end if;
  code := left(long,length(long)-length(short));
  if code='0' then return true; end if;
  -- What stands before it has to be a whole calling code, which gives one country whatever follows it.
  there := public.phone_country(rpad(code,9,'0'));
  return length(code)<=3 and coalesce(there,'-')=coalesce(public.phone_country(rpad(code,9,'4')),'')
    and (home is null or home in (there,coalesce(public.phone_country(long),there)));
end $$;

-- A message, a sign-in or a task may arrive while two profiles are being merged. It goes where the person went.
create function follow_merge() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare target uuid;
begin
  if new.contact_id is null then return new; end if;
  select merged_into into target from public.contacts
    where workspace_id=new.workspace_id and id=new.contact_id for key share;
  if target is not null then new.contact_id := target; end if;
  return new;
end $$;
create trigger follow_merge before insert on conversations for each row execute function follow_merge();
create trigger follow_merge before insert on contact_sources for each row execute function follow_merge();
create trigger follow_merge before insert on customer_accounts for each row execute function follow_merge();
create trigger follow_merge before insert on account_requests for each row execute function follow_merge();
create trigger follow_merge before insert on tasks for each row execute function follow_merge();

-- As 051 left it, and now for every profile of the person.
create or replace function forget_customer(who uuid) returns void
  language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare home uuid := current_setting('crm.workspace')::uuid; people uuid[]; chats uuid[]; deals uuid[]; refs text[];
begin
  -- Merged profiles are one person, so any of them stands for all.
  select coalesce(array_agg(p.id),'{}') into people from public.contacts p
    join public.contacts asked on asked.workspace_id=home and asked.id=who
    where p.workspace_id=home and coalesce(p.merged_into,p.id)=coalesce(asked.merged_into,asked.id);
  select coalesce(array_agg(id),'{}') into chats from public.conversations where workspace_id=home and contact_id=any(people);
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
    or payload->'account'->>'id' in (select external_id from public.customer_accounts where workspace_id=home and contact_id=any(people)));
  update public.conversations set erased_at=now(),person_key=null,source_person=null,priority_reason=null,external_id=null,waiting_since=null,
    resolved_at=coalesce(resolved_at,now()) where workspace_id=home and id=any(chats);
  delete from public.contact_pairs where workspace_id=home and (one_id=any(people) or two_id=any(people));
  delete from public.contact_merges where workspace_id=home and (kept_id=any(people) or merged_id=any(people));
  delete from public.account_requests where workspace_id=home and contact_id=any(people);
  delete from public.customer_accounts where workspace_id=home and contact_id=any(people);
  delete from public.contact_sources where workspace_id=home and contact_id=any(people);
  delete from public.contact_field_values where workspace_id=home and contact_id=any(people);
  delete from public.contact_labels where workspace_id=home and contact_id=any(people);
  delete from public.contact_identities where workspace_id=home and contact_id=any(people);
  update public.contacts set erased_at=now(),updated_at=now(),time_zone=null,country=null,language=null,interests='{}',
    name=(select case locale when 'ar' then 'عميل محذوف' else 'Removed customer' end from public.workspaces where id=home)
    where workspace_id=home and id=any(people);
end $$;

select let_eraser_in();
