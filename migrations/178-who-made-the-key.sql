-- An item that a program writes was approved by whoever made the key that it writes with, as an item of a website was by
-- whoever chose that website. `crm.key` holds the key for one transaction.
create or replace function keep_product_version() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare who text := nullif(current_setting('crm.actor',true),''); program text := nullif(current_setting('crm.key',true),'');
begin
  if tg_op='INSERT' or (old.name,old.amount,old.currency,old.active,old.price_until,old.inclusions,
      old.attributes,old.valid_for,old.link_en,old.link_ar,old.source_id is null)
      is distinct from (new.name,new.amount,new.currency,new.active,new.price_until,new.inclusions,
      new.attributes,new.valid_for,new.link_en,new.link_ar,new.source_id is null) then
    insert into public.product_versions (workspace_id,product_id,name,amount,currency,active,price_until,inclusions,
        attributes,valid_for,link_en,link_ar,version,source,language,approved_by)
      select new.workspace_id,new.id,new.name,new.amount,new.currency,new.active,new.price_until,new.inclusions,
        new.attributes,new.valid_for,new.link_en,new.link_ar,coalesce(max(v.version),0)+1,
        case when new.source_id is not null then 'site' when who is null then 'api' else 'staff' end,
        public.written_in(concat_ws(' ',new.name,array_to_string(new.inclusions,' '))),
        case when new.source_id is not null then (select i.confirmed_by from public.integrations i
            where (i.workspace_id,i.id)=(new.workspace_id,new.source_id))
          when who is null then (select k.created_by from public.api_keys k
            where k.workspace_id=new.workspace_id and k.id::text=program)
          else (select m.user_id from public.memberships m where (m.workspace_id,m.user_id)=(new.workspace_id,who)) end
      from public.product_versions v where (v.workspace_id,v.product_id)=(new.workspace_id,new.id);
  end if;
  return null;
end $$;

-- The log holds the key of each earlier change, written in the same moment as its version.
alter table product_versions no force row level security;
alter table tenant_audit no force row level security;
alter table api_keys no force row level security;
update product_versions v set approved_by=(select k.created_by from tenant_audit a
    join api_keys k on k.workspace_id=a.workspace_id and a.actor='key:'||k.id
    where a.workspace_id=v.workspace_id and a.action='product' and a.subject=v.product_id::text
      and a.occurred_at between v.seen_at-interval '5 seconds' and v.seen_at+interval '5 seconds'
    order by abs(extract(epoch from a.occurred_at-v.seen_at)) limit 1)
  where v.source='api' and v.approved_by is null;
alter table api_keys force row level security;
alter table tenant_audit force row level security;
alter table product_versions force row level security;
