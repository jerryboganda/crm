-- What a business wants to say about the things it sells, in its own words. The same shape as its customer fields.
create table product_attributes (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label_en text not null check (char_length(label_en) between 1 and 60),
  label_ar text not null check (char_length(label_ar) between 1 and 60),
  type text not null check (type in ('text','number','date','choice')),
  options jsonb not null default '[]' check (jsonb_typeof(options)='array'),
  -- Whether an item may be ruled out because of it, or it only describes the item.
  matters boolean not null default false,
  -- The customer field that says what this customer needs, and how the two compare.
  field_id uuid,
  rule text not null default 'same' check (rule in ('same','at_least','at_most')),
  position integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  primary key (workspace_id,id),
  unique (workspace_id,key),
  foreign key (workspace_id,field_id) references custom_fields(workspace_id,id),
  check ((type='choice') = (jsonb_array_length(options)>0)),
  check (rule='same' or (type in ('number','date') and field_id is not null))
);
alter table product_attributes enable row level security;
alter table product_attributes force row level security;
create policy workspace_scope on product_attributes to crm_runtime
  using (workspace_id::text=current_setting('crm.workspace',true))
  with check (workspace_id::text=current_setting('crm.workspace',true));
grant select,insert on product_attributes to crm_runtime;
grant update (label_en,label_ar,options,matters,field_id,rule,position,updated_at,archived_at) on product_attributes to crm_runtime;
select let_eraser_in();

-- The one customer date that what they buy has to last until.
alter table custom_fields add column must_cover boolean not null default false check (not must_cover or type='date');
create unique index custom_fields_cover on custom_fields(workspace_id) where must_cover;
grant update (must_cover) on custom_fields to crm_runtime;

alter table products
  -- By the id of the attribute. A choice is a list, because one item can suit several.
  add column attributes jsonb not null default '{}' check (jsonb_typeof(attributes)='object'),
  -- How long it lasts once bought, such as P3M.
  add column valid_for text check (valid_for='unlimited' or valid_for ~ '^P[1-9][0-9]{0,3}[DWMY]$'),
  add column link_en text check (link_en ~ '^https://' and char_length(link_en)<=500),
  add column link_ar text check (link_ar ~ '^https://' and char_length(link_ar)<=500),
  -- Which of these the business's website filled in, so nobody changes them here.
  add column site_sets text[] not null default '{}';
alter table product_versions
  add column attributes jsonb not null default '{}',
  add column valid_for text,
  add column link_en text,
  add column link_ar text;

create or replace function keep_product_version() returns trigger
  language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  if tg_op='INSERT' or (old.name,old.amount,old.currency,old.active,old.price_until,old.inclusions,
      old.attributes,old.valid_for,old.link_en,old.link_ar) is distinct from (new.name,new.amount,new.currency,new.active,
      new.price_until,new.inclusions,new.attributes,new.valid_for,new.link_en,new.link_ar) then
    insert into public.product_versions (workspace_id,product_id,name,amount,currency,active,price_until,inclusions,
        attributes,valid_for,link_en,link_ar)
      values (new.workspace_id,new.id,new.name,new.amount,new.currency,new.active,new.price_until,new.inclusions,
        new.attributes,new.valid_for,new.link_en,new.link_ar);
  end if;
  return null;
end $$;
