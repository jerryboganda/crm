-- Items that come from the website were approved by whoever chose that website as their source, or confirmed it last.
alter table integrations
  add column confirmed_by text,
  add column confirmed_at timestamptz,
  add check ((confirmed_by is null)=(confirmed_at is null)),
  add foreign key (workspace_id,confirmed_by) references memberships(workspace_id,user_id);
grant update (confirmed_by,confirmed_at) on integrations to crm_runtime;

-- The log knows who saved which website since then.
alter table integrations no force row level security;
alter table tenant_audit no force row level security;
alter table memberships no force row level security;
alter table product_versions no force row level security;
update integrations i set confirmed_by=a.actor,confirmed_at=a.occurred_at
  from (select distinct on (a.workspace_id,a.subject) a.workspace_id,a.subject,a.actor,a.occurred_at
      from tenant_audit a join memberships m on (m.workspace_id,m.user_id)=(a.workspace_id,a.actor)
      where a.action='integration.site_saved' and a.detail->'after'->>'website' is not null
      order by a.workspace_id,a.subject,a.occurred_at desc) a
  where i.kind='commerce' and i.endpoint is not null and (a.workspace_id,a.subject)=(i.workspace_id,i.id::text);
update product_versions v set approved_by=(select a.actor
    from tenant_audit a join memberships m on (m.workspace_id,m.user_id)=(a.workspace_id,a.actor)
      join integrations i on (i.workspace_id,i.id::text)=(a.workspace_id,a.subject)
    where a.workspace_id=v.workspace_id and a.action='integration.site_saved' and a.detail->'after'->>'website' is not null
      and i.kind='commerce' and a.occurred_at<=v.seen_at order by a.occurred_at desc limit 1)
  where v.source='site' and v.approved_by is null;
alter table product_versions force row level security;
alter table memberships force row level security;
alter table tenant_audit force row level security;
alter table integrations force row level security;

create or replace function keep_product_version() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare who text := nullif(current_setting('crm.actor',true),'');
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
        case when new.source_id is null then
            (select m.user_id from public.memberships m where (m.workspace_id,m.user_id)=(new.workspace_id,who))
          else (select i.confirmed_by from public.integrations i
            where (i.workspace_id,i.id)=(new.workspace_id,new.source_id)) end
      from public.product_versions v where (v.workspace_id,v.product_id)=(new.workspace_id,new.id);
  end if;
  return null;
end $$;
