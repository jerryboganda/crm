-- The words, the order and the next step of a stage belong to the business. Its kind is what the app works with,
-- and that never changes.
create table sales_stages (
  workspace_id uuid not null references workspaces(id),
  id uuid not null,
  kind text not null
    check (kind in ('New','Interested','Offer sent','Awaiting payment','Paid','Active','Fulfilled','Lost')),
  name_en text not null check (char_length(name_en) between 1 and 60),
  name_ar text not null check (char_length(name_ar) between 1 and 60),
  position integer not null,
  next_action_en text check (char_length(next_action_en) between 1 and 200),
  next_action_ar text check (char_length(next_action_ar) between 1 and 200),
  hidden_at timestamptz,
  primary key (workspace_id,id),
  -- A deal points at a stage and its kind together, so the two cannot disagree.
  unique (workspace_id,id,kind),
  check (hidden_at is null or kind in ('New','Interested','Offer sent','Awaiting payment'))
);
-- Payments and deliveries decide these, and a closed deal is closed, so each exists once.
create unique index sales_stages_settled on sales_stages(workspace_id,kind)
  where kind in ('Paid','Active','Fulfilled','Lost');
alter table sales_stages enable row level security;
create policy workspace_scope on sales_stages to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select,insert on sales_stages to crm_runtime;
grant update (name_en,name_ar,position,next_action_en,next_action_ar,hidden_at) on sales_stages to crm_runtime;

-- The same id in a copy of the database that was upgraded on its own, so a restore finds the same stage.
create function add_usual_stages(home uuid) returns void language sql set search_path=pg_catalog,public,pg_temp as $$
  insert into public.sales_stages (workspace_id,id,kind,name_en,name_ar,position,next_action_en,next_action_ar)
  select home,overlay(overlay(md5(home::text||':'||kind) placing '3' from 13) placing '8' from 17)::uuid,
    kind,name_en,name_ar,place,next_en,next_ar from (values
    ('New','New enquiry','استفسار جديد',1,'Ask what the customer needs','اسأل العميل عمّا يحتاج إليه'),
    ('Interested','Interested','مهتم',2,null,null),
    ('Offer sent','Offer sent','تم إرسال العرض',3,'Check that the offer and its link are right','تأكّد من صحة العرض ورابطه'),
    ('Awaiting payment','Payment due','الدفع مستحق',4,'Check the order and follow up','راجع الطلب وتابع مع العميل'),
    ('Paid','Sale confirmed','تم تأكيد البيع',101,null,null),
    ('Active','Active','مفعّل',102,null,null),
    ('Fulfilled','Fulfilled','تم التسليم',103,null,null),
    ('Lost','Lost','مفقودة',104,null,null)
  ) usual(kind,name_en,name_ar,place,next_en,next_ar)
$$;
create function start_sales_stages() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  perform public.add_usual_stages(new.id);
  return null;
end $$;
create trigger start_sales_stages after insert on workspaces for each row execute function start_sales_stages();

alter table opportunities add column stage_id uuid;
-- A non-superuser owner is also subject to forced row security, which would hide every row from this.
alter table workspaces no force row level security;
alter table opportunities no force row level security;
select add_usual_stages(id) from workspaces;
-- Nothing moved, so no page and no program outside needs to hear about it.
alter table opportunities disable trigger live_deal;
alter table opportunities disable trigger hook_opportunity;
update opportunities p set stage_id=s.id from sales_stages s where (s.workspace_id,s.kind)=(p.workspace_id,p.stage);
alter table opportunities enable trigger live_deal;
alter table opportunities enable trigger hook_opportunity;
alter table workspaces force row level security;
alter table opportunities force row level security;
alter table sales_stages force row level security;
alter table opportunities
  alter column stage_id set not null,
  add foreign key (workspace_id,stage_id,stage) references sales_stages(workspace_id,id,kind);
create index opportunities_by_stage on opportunities(workspace_id,stage_id);

-- Payments, replies and programs name only the kind. The deal then lands in the first stage of that kind still in use.
create function place_deal() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  if tg_op='UPDATE' then
    if (new.stage,new.stage_id)=(old.stage,old.stage_id) then return new; end if;
    if new.stage_id=old.stage_id then new.stage_id:=null; end if;
  end if;
  -- The share lock makes a stage that is being hidden wait for this deal, or this deal for it.
  if new.stage_id is not null then
    perform 1 from public.sales_stages where workspace_id=new.workspace_id and id=new.stage_id and kind=new.stage
      and hidden_at is null for share;
    if found then return new; end if;
  end if;
  -- A stage hidden while this waited gives no row, and the next look finds the one after it.
  for look in 1..3 loop
    select id into new.stage_id from public.sales_stages where workspace_id=new.workspace_id and kind=new.stage
      and hidden_at is null order by position,id limit 1 for share;
    if found then return new; end if;
  end loop;
  select id into new.stage_id from public.sales_stages where workspace_id=new.workspace_id and kind=new.stage
    order by position,id limit 1;
  return new;
end $$;
create trigger place_deal before insert or update of stage,stage_id on opportunities
  for each row execute function place_deal();
create trigger live_stage after insert or update on sales_stages
  for each row execute function announce_change('sale');

select let_eraser_in();
