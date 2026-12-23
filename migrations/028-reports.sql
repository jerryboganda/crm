-- One reading of where a customer came from, shared by every report that groups by it.
create function touch_kind(source text,medium text,evidence text) returns text language sql immutable as $$
  select case
    when evidence='told' then 'told'
    when source='direct' then 'direct'
    when medium in ('organic','referral') then 'organic'
    when source in ('facebook','fb') then 'facebook'
    when source in ('instagram','ig') then 'instagram'
    when source='tiktok' then 'tiktok'
    when source='meta' then 'meta'
    when source in ('google','adwords') then 'google'
    else 'campaign' end
$$;
-- Facebook and Instagram adverts are bought in one place, and a referral does not always say which of them showed it.
create function touch_family(source text) returns text language sql immutable as $$
  select case when source in ('facebook','fb','instagram','ig','meta') then 'meta' when source='adwords' then 'google' else source end
$$;
create function touch_paid(medium text) returns boolean language sql immutable as $$
  select coalesce(medium in ('ad','ads','cpc','ppc','cpm','cpv','paid','display','paidsocial','paid_social','paid-social','paidsearch','paid_search','paid-search'),false)
$$;

create table campaigns (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  family text not null check (char_length(family) between 1 and 60),
  name text not null check (char_length(name) between 1 and 200),
  created_at timestamptz not null default now(),
  primary key (workspace_id,id)
);
create unique index campaigns_name on campaigns(workspace_id,family,lower(name));

-- What a link or an advert may call the campaign. An id proves it, and a name only suggests it.
create table campaign_keys (
  workspace_id uuid not null,
  family text not null,
  key text not null check (char_length(key) between 1 and 200 and key=lower(key)),
  campaign_id uuid not null,
  proof text not null check (proof in ('id','name','person')),
  added_by text,
  primary key (workspace_id,family,key),
  foreign key (workspace_id,campaign_id) references campaigns(workspace_id,id),
  foreign key (workspace_id,added_by) references memberships(workspace_id,user_id)
);
create index campaign_keys_of on campaign_keys(workspace_id,campaign_id);

create table ad_spend (
  workspace_id uuid not null,
  campaign_id uuid not null,
  day date not null,
  currency char(3) not null,
  -- Zero is a fact worth keeping: the advert ran for nothing, or did not run.
  amount bigint not null check (amount between 0 and 1000000000000),
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (workspace_id,campaign_id,day,currency),
  foreign key (workspace_id,campaign_id) references campaigns(workspace_id,id),
  foreign key (workspace_id,updated_by) references memberships(workspace_id,user_id)
);
create index ad_spend_by_day on ad_spend(workspace_id,day);

-- How much of the business's own currency one unit of another was agreed to be worth from this day on.
create table fx_rates (
  workspace_id uuid not null references workspaces(id),
  currency char(3) not null,
  day date not null,
  rate numeric(20,10) not null check (rate>0),
  home char(3) not null,
  set_by text not null,
  set_at timestamptz not null default now(),
  primary key (workspace_id,home,currency,day),
  check (home<>currency),
  foreign key (workspace_id,set_by) references memberships(workspace_id,user_id)
);

create table exports (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  kind text not null check (kind in ('sales','customers','staff','business')),
  filters jsonb not null default '{}',
  full_contacts boolean not null default false,
  requested_by text not null,
  state text not null default 'waiting' check (state in ('waiting','ready','failed','gone')),
  rows integer,
  byte_count bigint,
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  expires_at timestamptz,
  primary key (workspace_id,id),
  check ((state='ready')<=(byte_count is not null and expires_at is not null)),
  foreign key (workspace_id,requested_by) references memberships(workspace_id,user_id)
);
create index exports_recent on exports(workspace_id,created_at desc);

create index opportunity_losses_recent on opportunity_losses(workspace_id,lost_at desc);
create index opportunities_opened on opportunities(workspace_id,created_at);

do $$ declare relation text; begin
  foreach relation in array array['campaigns','campaign_keys','ad_spend','fx_rates','exports'] loop
    execute format('alter table %I enable row level security', relation);
    execute format('alter table %I force row level security', relation);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text = current_setting(''crm.workspace'',true))', relation);
    execute format('grant select,insert on %I to crm_runtime', relation);
  end loop;
end $$;
grant update (campaign_id,proof,added_by) on campaign_keys to crm_runtime;
grant update (amount,updated_at,updated_by) on ad_spend to crm_runtime;
grant update (rate,set_by,set_at) on fx_rates to crm_runtime;
grant delete on fx_rates,campaign_keys to crm_runtime;
grant update (state,rows,byte_count,ready_at,expires_at) on exports to crm_runtime;

-- A page that waits for its file hears when the file is ready.
create trigger live_export after update of state on exports
  for each row execute function announce_change('sale','id');
