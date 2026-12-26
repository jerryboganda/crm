-- The advert accounts a business reads its costs from, with its own key for each.
create table ad_accounts (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  account text not null check (account ~ '^\d{5,30}$'),
  name text not null check (char_length(name) between 1 and 200),
  -- Both are the account's own, and Meta never changes them.
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  time_zone text not null check (char_length(time_zone) between 1 and 64),
  -- The key to the account, sealed. It goes when the import stops, and the costs stay.
  secret text,
  -- The first day of this business whose costs are wanted.
  from_day date not null,
  ended_at timestamptz,
  -- When the job last started, and when it last brought everything it wanted.
  tried_at timestamptz,
  synced_at timestamptz,
  failure text check (failure in ('token','permission','gone','refused','busy')),
  changed_by text not null,
  changed_at timestamptz not null default now(),
  primary key (workspace_id,id),
  unique (workspace_id,account),
  check ((secret is null)=(ended_at is not null)),
  foreign key (workspace_id,changed_by) references memberships(workspace_id,user_id)
);

-- The ad sets and adverts inside a campaign. `ref` is the platform's id, and without it only the name is known.
create table ad_units (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  campaign_id uuid not null,
  level text not null check (level in ('set','ad')),
  parent_id uuid,
  family text not null check (char_length(family) between 1 and 60),
  ref text check (char_length(ref) between 1 and 200 and ref=lower(ref)),
  name text not null check (char_length(name) between 1 and 200),
  primary key (workspace_id,id),
  unique (workspace_id,family,level,ref),
  check (level='ad' or parent_id is null),
  foreign key (workspace_id,campaign_id) references campaigns(workspace_id,id),
  foreign key (workspace_id,parent_id) references ad_units(workspace_id,id)
);
create index ad_units_of on ad_units(workspace_id,campaign_id);

-- Which days are known, whatever they cost. A day that is not here is missing, and a day without an advert cost nothing.
create table ad_spend_days (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  family text not null check (char_length(family) between 1 and 60),
  day date not null,
  -- Empty for a file.
  account_id uuid,
  -- The zone in which the day begins and ends. After the business moves to another one, an account is read again.
  time_zone text not null check (char_length(time_zone) between 1 and 64),
  read_at timestamptz not null default now(),
  read_by text,
  primary key (workspace_id,id),
  unique nulls not distinct (workspace_id,family,day,account_id),
  foreign key (workspace_id,account_id) references ad_accounts(workspace_id,id),
  foreign key (workspace_id,read_by) references memberships(workspace_id,user_id)
);

do $$ declare item text; begin
  foreach item in array array['ad_accounts','ad_units','ad_spend_days'] loop
    execute format('alter table %I enable row level security',item);
    execute format('alter table %I force row level security',item);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',item);
    execute format('grant select,insert,update on %I to crm_runtime',item);
  end loop;
end $$;
grant delete on ad_spend_days to crm_runtime;
create trigger open_only before insert on ad_accounts for each row execute function open_business_only();
create trigger live_ad_account after insert or update of synced_at,failure,ended_at on ad_accounts for each row
  execute function announce_change('sale');

-- One line of costs can now be for a campaign, an ad set or an advert, and come from a file or an account.
alter table ad_spend no force row level security;
alter table ad_spend_days no force row level security;
alter table campaigns no force row level security;
alter table workspaces no force row level security;
alter table ad_spend
  add column id uuid not null default gen_random_uuid(),
  add column account_id uuid,
  add column adset_id uuid,
  add column ad_id uuid;
-- The same id wherever this runs, so a backup from before still finds its rows.
update ad_spend set id=overlay(overlay(md5(concat_ws(' ',workspace_id,campaign_id,day,currency)) placing '3' from 13) placing '8' from 17)::uuid;
alter table ad_spend drop constraint ad_spend_pkey;
alter table ad_spend
  add primary key (workspace_id,id),
  add constraint ad_spend_once unique nulls not distinct (workspace_id,campaign_id,day,currency,account_id,adset_id,ad_id),
  add foreign key (workspace_id,account_id) references ad_accounts(workspace_id,id),
  add foreign key (workspace_id,adset_id) references ad_units(workspace_id,id),
  add foreign key (workspace_id,ad_id) references ad_units(workspace_id,id);
create index ad_spend_of_account on ad_spend(workspace_id,account_id,day) where account_id is not null;
grant delete on ad_spend to crm_runtime;
-- An advert account keeps its campaigns for years, and people rename them.
grant update (name) on campaigns to crm_runtime;

-- Rows that were written at one moment came in one file, and a file speaks for every day from its first to its last.
insert into ad_spend_days (workspace_id,id,family,day,time_zone,read_at,read_by)
select f.workspace_id,overlay(overlay(md5(concat_ws(' ',f.workspace_id,f.family,d.day::date)) placing '3' from 13) placing '8' from 17)::uuid,f.family,d.day::date,w.time_zone,max(f.at),
  (array_agg(f.by order by f.at desc))[1]
from (
  select a.workspace_id,g.family,a.updated_at at,a.updated_by "by",min(a.day) first_day,max(a.day) last_day
  from ad_spend a join campaigns g on (g.workspace_id,g.id)=(a.workspace_id,a.campaign_id) group by 1,2,3,4
) f join workspaces w on w.id=f.workspace_id
  cross join lateral generate_series(f.first_day::timestamp,f.last_day::timestamp,interval '1 day') d(day)
group by f.workspace_id,f.family,d.day,w.time_zone;
alter table ad_spend force row level security;
alter table ad_spend_days force row level security;
alter table campaigns force row level security;
alter table workspaces force row level security;

-- Accounts whose costs are due. One that Meta refuses is asked again once a day, because access can be given back there.
create policy operator_read on ad_accounts for select to crm_operator_reader using (true);
grant select (workspace_id,id,ended_at,tried_at,failure) on ad_accounts to crm_operator_reader;
create function due_ad_accounts() returns table (workspace_id uuid,id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select a.workspace_id,a.id from public.ad_accounts a join public.open_workspaces() o on o.workspace_id=a.workspace_id
    where a.ended_at is null and (a.tried_at is null or a.tried_at<now()-
      case when a.failure in ('token','permission','gone','refused') then interval '1 day' else interval '6 hours' end)
    order by a.tried_at nulls first limit 200
  $$;
alter function due_ad_accounts() owner to crm_operator_reader;
revoke execute on function due_ad_accounts() from public;
grant execute on function due_ad_accounts() to crm_runtime;

select let_eraser_in();
