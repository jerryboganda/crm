-- Which language words are written in. A name in Latin letters inside an Arabic text makes it both.
create function written_in(words text) returns text language sql immutable set search_path=pg_catalog,public,pg_temp as $$
  select case when words !~ '[ء-ي]' then 'en' when words ~ '[A-Za-z]' then 'both' else 'ar' end
$$;

alter table approved_answers
  -- Where it comes from, such as a handbook. Null when the person who approved it wrote it.
  add column source text check (char_length(source) between 1 and 200),
  add column language text not null default 'both' check (language in ('en','ar','both')),
  add column valid_from timestamptz,
  -- Other words customers use for it, in either language.
  add column keywords text[] not null default '{}' check (cardinality(keywords) <= 20),
  add column product_id uuid,
  add foreign key (workspace_id,product_id) references products(workspace_id,id);
alter table approved_answers no force row level security;
update approved_answers set valid_from=approved_at,language=written_in(title||' '||body);
alter table approved_answers force row level security;
alter table approved_answers alter column valid_from set not null, alter column valid_from set default clock_timestamp();

-- `seen_at` is when a version of a product began. `price_until` or the next version ends it.
alter table product_versions
  add column version integer check (version > 0),
  -- The business's own list here, its website, or a program with a key.
  add column source text check (source in ('staff','site','api')),
  add column language text check (language in ('en','ar','both')),
  -- Null for what no person approved here, and for versions from before this was kept.
  add column approved_by text,
  add foreign key (workspace_id,approved_by) references memberships(workspace_id,user_id);
alter table product_versions no force row level security;
alter table products no force row level security;
update product_versions v set version=n.version,language=written_in(concat_ws(' ',v.name,array_to_string(v.inclusions,' '))),
    source=case when p.source_id is null then 'staff' else 'site' end
  from (select workspace_id,product_id,seen_at,row_number() over (partition by workspace_id,product_id order by seen_at)::int version
      from product_versions) n, products p
  where (n.workspace_id,n.product_id,n.seen_at)=(v.workspace_id,v.product_id,v.seen_at)
    and (p.workspace_id,p.id)=(v.workspace_id,v.product_id);
alter table products force row level security;
alter table product_versions force row level security;
alter table product_versions
  alter column version set not null, alter column source set not null, alter column language set not null,
  add unique (workspace_id,product_id,version);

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
          (select m.user_id from public.memberships m where (m.workspace_id,m.user_id)=(new.workspace_id,who)) end
      from public.product_versions v where (v.workspace_id,v.product_id)=(new.workspace_id,new.id);
  end if;
  return null;
end $$;
