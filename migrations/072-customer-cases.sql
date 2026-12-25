-- What a case is about, in the words of the business. The app knows six kinds, and the rest are the business's own.
create table case_categories (
  workspace_id uuid not null references workspaces(id),
  id uuid not null,
  kind text check (kind in ('payment','sign-in','activation','refund','complaint','other')),
  name_en text not null check (char_length(name_en) between 1 and 60),
  name_ar text not null check (char_length(name_ar) between 1 and 60),
  position integer not null,
  hidden_at timestamptz,
  primary key (workspace_id,id)
);
create unique index case_categories_kind on case_categories(workspace_id,kind) where kind is not null;

-- Something wrong that a customer waits for. While one is open, the customer gets no sales messages.
create table customer_cases (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  category_id uuid not null,
  -- The chat says who the customer is.
  conversation_id uuid not null,
  ref text,
  status text not null default 'open' check (status in ('open','waiting','closed')),
  owner_id text,
  due_at timestamptz not null,
  -- Why the app opened it by itself. Null when a person did.
  cause text check (cause ~ '^[a-z][a-z-]{1,30}$'),
  opened_by text,
  opened_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  primary key (workspace_id,id),
  check ((cause is null)=(opened_by is not null)),
  check ((status='closed')=(closed_at is not null)),
  foreign key (workspace_id,category_id) references case_categories(workspace_id,id),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id),
  foreign key (workspace_id,ref) references orders(workspace_id,ref),
  foreign key (workspace_id,owner_id) references memberships(workspace_id,user_id),
  foreign key (workspace_id,opened_by) references memberships(workspace_id,user_id)
);
-- The app reports one trouble with one order once, however often it looks.
create unique index customer_cases_cause on customer_cases(workspace_id,ref,cause) where cause is not null and status<>'closed';
create index customer_cases_queue on customer_cases(workspace_id,due_at,id) where status<>'closed';
create index customer_cases_closed on customer_cases(workspace_id,closed_at desc,id) where status='closed';
create index customer_cases_by_chat on customer_cases(workspace_id,conversation_id);
create index customer_cases_by_order on customer_cases(workspace_id,ref) where ref is not null;
create index customer_cases_by_category on customer_cases(workspace_id,category_id);

-- What was written and what changed, in one line of history.
create table case_entries (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  case_id uuid not null,
  -- Null when the app did it.
  actor text,
  at timestamptz not null default clock_timestamp(),
  note text check (char_length(note) between 1 and 4000),
  -- Before and after, as {"status":["open","closed"]}. Never the customer's words.
  changes jsonb not null default '{}' check (jsonb_typeof(changes)='object'),
  primary key (workspace_id,id),
  foreign key (workspace_id,case_id) references customer_cases(workspace_id,id),
  foreign key (workspace_id,actor) references memberships(workspace_id,user_id)
);
create index case_entries_by_case on case_entries(workspace_id,case_id,at);

do $$ declare relation text; begin
  foreach relation in array array['case_categories','customer_cases','case_entries'] loop
    execute format('alter table %I enable row level security', relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text = current_setting(''crm.workspace'',true))', relation);
    execute format('grant select,insert on %I to crm_runtime', relation);
  end loop;
end $$;
grant update (name_en,name_ar,position,hidden_at) on case_categories to crm_runtime;
grant update (category_id,status,owner_id,due_at,updated_at,closed_at) on customer_cases to crm_runtime;

-- The same id in a copy of the database that was upgraded on its own, so a restore finds the same category.
create function add_usual_case_categories(home uuid) returns void language sql set search_path=pg_catalog,public,pg_temp as $$
  insert into public.case_categories (workspace_id,id,kind,name_en,name_ar,position)
  select home,overlay(overlay(md5(home::text||':case:'||kind) placing '3' from 13) placing '8' from 17)::uuid,kind,name_en,name_ar,place
  from (values
    ('payment','Payment','الدفع',1),
    ('sign-in','Sign-in','تسجيل الدخول',2),
    ('activation','Delivery or access','التسليم أو التفعيل',3),
    ('refund','Refund','استرداد المبلغ',4),
    ('complaint','Complaint','شكوى',5),
    ('other','Something else','موضوع آخر',6)
  ) usual(kind,name_en,name_ar,place)
$$;
create function start_case_categories() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  perform public.add_usual_case_categories(new.id);
  return null;
end $$;
create trigger start_case_categories after insert on workspaces for each row execute function start_case_categories();

-- Late access and late deliveries were reports about money. They are cases now, and the open ones move over.
-- A non-superuser owner is also subject to forced row security, which would hide every row from this.
alter table workspaces no force row level security;
alter table sales_issues no force row level security;
alter table orders no force row level security;
alter table quotes no force row level security;
alter table opportunities no force row level security;
select add_usual_case_categories(id) from workspaces;
insert into customer_cases (workspace_id,id,category_id,conversation_id,ref,owner_id,due_at,cause,opened_at,updated_at)
  select i.workspace_id,i.id,g.id,p.conversation_id,o.ref,i.owner_id,coalesce(o.access_due_at,i.opened_at),'late',i.opened_at,i.opened_at
  from sales_issues i join orders o on (o.workspace_id,o.ref)=(i.workspace_id,i.subject)
    join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
    join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
    join case_categories g on g.workspace_id=i.workspace_id and g.kind='activation'
  where i.kind='access' and i.resolved_at is null;
alter table sales_issues disable trigger user;
update sales_issues set resolved_at=now(),resolution='Moved to cases' where kind='access' and resolved_at is null;
alter table sales_issues enable trigger user;
alter table workspaces force row level security;
alter table sales_issues force row level security;
alter table orders force row level security;
alter table quotes force row level security;
alter table opportunities force row level security;
alter table case_categories force row level security;
alter table customer_cases force row level security;
alter table case_entries force row level security;

create function forget_cases() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare theirs uuid[];
begin
  select coalesce(array_agg(k.id),'{}') into theirs from public.customer_cases k
    join public.conversations c on (c.workspace_id,c.id)=(k.workspace_id,k.conversation_id)
  where k.workspace_id=new.workspace_id and c.contact_id=new.id;
  update public.customer_cases set status='closed',closed_at=now(),updated_at=now()
    where workspace_id=new.workspace_id and id=any(theirs) and status<>'closed';
  update public.case_entries set note=null where workspace_id=new.workspace_id and case_id=any(theirs) and note is not null;
  return null;
end $$;
create trigger forget_cases after update of erased_at on contacts for each row
  when (new.erased_at is not null) execute function forget_cases();
-- A restore runs with triggers off and then forgets everybody again who was erased since the backup.
alter table contacts enable always trigger forget_cases;

create trigger live_case after insert or update on customer_cases
  for each row execute function announce_change('sale','conversation_id');
create trigger live_case_category after insert or update on case_categories
  for each row execute function announce_change('sale');

select let_eraser_in();
