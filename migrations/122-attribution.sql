-- Everything an arrival says about the advert or link behind it. `campaign_ref` keeps the one id that a platform or a
-- link gave as the campaign, and these say what kind of id it is.
alter table touches
  add column ad_id text check (char_length(ad_id) between 1 and 200),
  add column adset_id text check (char_length(adset_id) between 1 and 200),
  add column ad_campaign_id text check (char_length(ad_campaign_id) between 1 and 200),
  add column utm_term text check (char_length(utm_term) between 1 and 200),
  add column utm_content text check (char_length(utm_content) between 1 and 200),
  add column headline text check (char_length(headline) between 1 and 200),
  -- Where the advert or post stands, without the query, which can name a person.
  add column source_url text check (char_length(source_url) between 1 and 500),
  add column click_kind text check (click_kind in ('ctwa_clid','fbclid','gclid','gbraid','wbraid','ttclid','msclkid'));

alter table touches no force row level security;
update touches set ad_id=case when medium='ad' then campaign_ref end,
  click_kind=case when click_id is not null then 'ctwa_clid' end
where evidence='platform' and (medium='ad' or click_id is not null);
alter table touches force row level security;

-- A link that names only Facebook, Instagram, TikTok or Google does not say whether somebody paid for it, so it proves
-- nothing. Without an advert means that a platform named a post, or that the link itself said so.
create or replace function touch_kind(source text,medium text,evidence text) returns text language sql immutable as $$
  select case
    when evidence='told' then 'told'
    when source='direct' then 'direct'
    when medium in ('organic','referral') or (medium='post' and evidence='platform') then 'organic'
    when medium is null and source in ('facebook','fb','instagram','ig','meta','tiktok','google','adwords') then 'unknown'
    when source in ('facebook','fb') then 'facebook'
    when source in ('instagram','ig') then 'instagram'
    when source='tiktok' then 'tiktok'
    when source='meta' then 'meta'
    when source in ('google','adwords') then 'google'
    else 'campaign' end
$$;

-- For how many days before a payment a paid click can still get the credit.
alter table workspaces add column attribution_days integer not null default 30 check (attribution_days between 1 and 90);
grant update (attribution_days) on workspaces to crm_runtime;

-- The deal a sign-in link was made for, so a registration belongs to one deal and not only to a person.
alter table account_requests
  add column opportunity_id uuid,
  add foreign key (workspace_id,opportunity_id) references opportunities(workspace_id,id);
create index account_requests_of_deal on account_requests(workspace_id,opportunity_id) where opportunity_id is not null;

-- What a person decided about the source of one order. Nothing here changes: the newest row counts, and the ones
-- before it show how it came to that.
create table order_sources (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  ref text not null,
  -- `automatic` takes the decision back and lets the recorded visits speak again.
  choice text not null check (choice in ('campaign','organic','unknown','automatic')),
  campaign_id uuid,
  -- Written by staff about a customer, so it goes when the customer is erased.
  reason text not null check (char_length(reason) between 1 and 400),
  decided_by text not null,
  decided_at timestamptz not null default clock_timestamp(),
  primary key (workspace_id,id),
  check ((choice='campaign')=(campaign_id is not null)),
  foreign key (workspace_id,ref) references orders(workspace_id,ref),
  foreign key (workspace_id,campaign_id) references campaigns(workspace_id,id),
  foreign key (workspace_id,decided_by) references memberships(workspace_id,user_id)
);
create index order_sources_newest on order_sources(workspace_id,ref,decided_at desc,id);
alter table order_sources enable row level security;
alter table order_sources force row level security;
create policy workspace_scope on order_sources to crm_runtime
  using (workspace_id::text=current_setting('crm.workspace',true));
grant select,insert on order_sources to crm_runtime;

create function forget_order_sources() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  update public.order_sources s set reason='[erased]' from public.orders o,public.quotes q,public.opportunities p,public.conversations c
    where s.workspace_id=new.workspace_id and (o.workspace_id,o.ref)=(s.workspace_id,s.ref)
      and (q.workspace_id,q.id)=(o.workspace_id,o.quote_id) and (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
      and (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id) and c.contact_id=new.id;
  update public.touches t set utm_term=null,utm_content=null,source_url=null,click_kind=null from public.conversations c
    where t.workspace_id=new.workspace_id and (c.workspace_id,c.id)=(t.workspace_id,t.conversation_id) and c.contact_id=new.id;
  return null;
end $$;
create trigger forget_order_sources after update of erased_at on contacts for each row
  when (new.erased_at is not null) execute function forget_order_sources();
-- A restore runs with triggers off and then forgets everybody again who was erased since the backup.
alter table contacts enable always trigger forget_order_sources;

create trigger live_order_source after insert on order_sources
  for each row execute function announce_change('sale');

-- What the advert platform says it achieved, kept beside what it cost and never mixed with what this app counts.
alter table ad_spend
  add column conversations integer check (conversations between 0 and 1000000000),
  add column purchases numeric(14,2) check (purchases>=0),
  add column purchase_value bigint check (purchase_value between 0 and 1000000000000);
grant update (conversations,purchases,purchase_value) on ad_spend to crm_runtime;

select let_eraser_in();
