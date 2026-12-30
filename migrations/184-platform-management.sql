-- Delegated access for assistants and other programs, with approval by a person. These are the operator's own records,
-- not a business's: a proposal may name a business that does not exist yet, so they carry `business`, not `workspace_id`.

-- What the operator may set. One row.
create table platform_settings (
  id boolean primary key default true check (id),
  -- Programs may read from the start. Writing is switched on as a release decision of its own.
  write_enabled boolean not null default false,
  stopped_at timestamptz,
  stopped_by text,
  stop_reason text check (char_length(stop_reason) between 3 and 300),
  approval_minutes integer not null default 60 check (approval_minutes between 5 and 1440),
  proposal_days integer not null default 14 check (proposal_days between 1 and 90),
  token_minutes integer not null default 15 check (token_minutes between 5 and 60),
  trial_days integer not null default 14 check (trial_days between 1 and 60),
  credit_days_max integer not null default 0 check (credit_days_max between 0 and 90),
  margin_floor_bps integer not null default 2000 check (margin_floor_bps between 0 and 10000),
  daily_operations integer not null default 50 check (daily_operations between 1 and 1000),
  -- For each currency, the most that may be approved in one month before the operator is warned.
  ceilings jsonb not null default '{}',
  -- The written commercial rules that a client accepts: trial, credit, grace, refund, renewal and reminder.
  rules jsonb not null default '{}',
  rules_version integer not null default 0,
  rules_confirmed_by text,
  rules_confirmed_at timestamptz,
  support_hours text check (char_length(support_hours) between 1 and 200),
  support_contact text check (char_length(support_contact) between 1 and 200),
  incident_lead text check (char_length(incident_lead) between 1 and 200),
  escalation text check (char_length(escalation) between 1 and 1000),
  updated_by text,
  updated_at timestamptz not null default now()
);
insert into platform_settings (id) values (true);

-- One program that may act for the operator. It never outlives the person who created it.
create table platform_identities (
  id uuid primary key default gen_random_uuid(),
  client_id text not null unique check (client_id ~ '^crmc_[0-9a-f]{32}$'),
  name text not null check (char_length(name) between 1 and 60),
  role text not null check (role in ('drafter','reviewer','executor')),
  -- `oauth` signs in through the operator's consent, `server` with its secret alone.
  connection text not null check (connection in ('oauth','server')),
  environment text not null check (environment in ('production','staging','development')),
  owner_id text not null,
  secret_digest text not null check (secret_digest ~ '^[0-9a-f]{64}$'),
  secret_rotated_at timestamptz not null default now(),
  redirect_uris text[] not null default '{}' check (cardinality(redirect_uris) <= 5),
  scopes text[] not null check (scopes <@ array['businesses.read','plans.read','quotes.preview','usage.read',
    'subscriptions.read','proposals.draft','proposals.read','operations.execute','operations.read','readiness.read',
    'audit.read']),
  actions text[] not null default '{}' check (actions <@ array['onboard','create','invite','trial','activate','renew',
    'changePlan','setLimits','cancel','suspend','restore']),
  -- Which businesses it may see. Empty means every one of them.
  companies uuid[],
  -- Two assistants use this login, so it may only read.
  shared boolean not null default false,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by text,
  stopped_at timestamptz,
  stopped_by text,
  stop_reason text check (char_length(stop_reason) between 3 and 300),
  last_used_at timestamptz,
  check (not ('operations.execute'=any(scopes)) or role='executor'),
  check (not ('proposals.draft'=any(scopes)) or role='drafter'),
  check (not shared or not (scopes && array['proposals.draft','operations.execute'])),
  check (role<>'reviewer' or cardinality(actions)=0)
);
-- Only one program holds the right to carry out what was approved.
create unique index platform_identities_executor on platform_identities(environment)
  where revoked_at is null and 'operations.execute'=any(scopes);

-- Codes, access tokens and refresh tokens. Only the digest is kept.
create table platform_tokens (
  digest text primary key check (digest ~ '^[0-9a-f]{64}$'),
  identity_id uuid not null references platform_identities(id),
  kind text not null check (kind in ('code','access','refresh')),
  family uuid not null,
  scopes text[] not null,
  resource text,
  redirect_uri text,
  challenge text,
  operator_id text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz
);
create index platform_tokens_identity on platform_tokens(identity_id) where revoked_at is null;

-- Who may own a business, as the operator checked it. Programs see only a masked address.
create table platform_contacts (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique check (ref ~ '^contact_[0-9a-f]{16}$'),
  business uuid,
  email text check (email=lower(email) and char_length(email)<=254),
  name text check (char_length(name) between 1 and 120),
  -- How the operator knew that this person may own the business.
  verification text not null check (char_length(verification) between 3 and 300),
  verified_by text not null,
  verified_at timestamptz not null default now(),
  removed_at timestamptz
);

-- A change that somebody would like. Every version stays as it was written.
create table platform_proposals (
  id text not null check (id ~ '^pr_[0-9a-f]{16}$'),
  version integer not null check (version>0),
  action text not null check (action in ('onboard','create','invite','trial','activate','renew','changePlan',
    'setLimits','cancel','suspend','restore')),
  business uuid not null,
  payload jsonb not null,
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  preview jsonb not null,
  preconditions jsonb not null,
  rules_version integer not null,
  environment text not null,
  created_by text not null,
  created_kind text not null check (created_kind in ('assistant','operator')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  superseded_at timestamptz,
  primary key (id,version)
);
create index platform_proposals_recent on platform_proposals(created_at desc);

-- The decision of a person on one version. It names who may carry it out, and is spent once.
create table platform_approvals (
  id text primary key check (id ~ '^ap_[0-9a-f]{24}$'),
  proposal_id text not null,
  version integer not null,
  digest text not null,
  decision text not null check (decision in ('approved','declined')),
  executor_id uuid references platform_identities(id),
  environment text not null,
  approver_id text not null,
  proof text not null check (proof in ('password','password+code')),
  note text check (char_length(note) between 1 and 500),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  operation_id text,
  revoked_at timestamptz,
  revoke_reason text,
  foreign key (proposal_id,version) references platform_proposals(id,version),
  check (decision='declined' or executor_id is not null)
);
create unique index platform_approvals_one on platform_approvals(proposal_id,version) where revoked_at is null;

-- What was approved for a business to pay. Payment and access are recorded apart from it.
create table platform_orders (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique check (ref ~ '^ord_[0-9a-f]{16}$'),
  business uuid not null,
  proposal_id text not null,
  version integer not null,
  action text not null,
  approval_id text not null unique references platform_approvals(id),
  approver_id text not null,
  -- Empty for a free trial, which names no plan.
  plan_id uuid references platform_plans(id),
  plan_revision integer,
  plan_name text,
  currency char(3) not null,
  amount integer not null check (amount>=0),
  discount integer not null default 0 check (discount>=0),
  tax integer not null default 0 check (tax>=0),
  seats integer not null check (seats>0),
  channels integer,
  numbers integer,
  months integer check (months between 1 and 36),
  starts_on date not null,
  ends_before date not null check (ends_before>starts_on),
  payment_method text check (payment_method in ('card','bank','cash','online','other','credit')),
  credit_days integer check (credit_days between 1 and 90),
  rules_version integer not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  cancelled_at timestamptz,
  fulfilled_at timestamptz,
  term_id uuid,
  check (amount+tax=0 or payment_method is not null),
  check (coalesce(payment_method='credit',false)=(credit_days is not null)),
  foreign key (proposal_id,version) references platform_proposals(id,version)
);
create index platform_orders_business on platform_orders(business,created_at desc);

-- Money that arrived for an order: from the card provider's signed event, or a receipt that a second person checked.
create table platform_payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references platform_orders(id),
  business uuid not null,
  source text not null check (source in ('stripe','offline')),
  reference text not null check (char_length(reference) between 1 and 200),
  invoice text check (char_length(invoice) between 1 and 200),
  provider_account text,
  evidence text check (char_length(evidence) between 3 and 500),
  currency char(3) not null,
  due integer not null check (due>=0),
  amount integer not null check (amount>0),
  refunded integer not null default 0 check (refunded>=0),
  disputed_at timestamptz,
  dispute_closed_at timestamptz,
  received_on date not null,
  method text not null check (method in ('card','bank','cash','online','other')),
  recorded_by text not null,
  recorded_at timestamptz not null default now(),
  checked_by text,
  checked_at timestamptz,
  rejected_at timestamptz,
  rejected_reason text check (char_length(rejected_reason) between 3 and 300),

  check (refunded<=amount),
  check (source='stripe' or evidence is not null),
  check (checked_by is null or checked_by<>recorded_by),
  check ((checked_by is null)=(checked_at is null))
);
create index platform_payments_order on platform_payments(order_id);

-- Every event of the card provider, once.
create table billing_events (
  id text primary key check (char_length(id) between 3 and 255),
  type text not null,
  happened_at timestamptz not null,
  received_at timestamptz not null default now(),
  outcome text not null default 'received'
    check (outcome in ('received','applied','ignored','quarantined','reviewed')),
  reason text,
  order_ref text,
  business uuid,
  amount integer,
  currency char(3),
  reviewed_by text,
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) between 3 and 500)
);
create index billing_events_open on billing_events(received_at) where outcome='quarantined';

-- Approved work. The queue of these is the table itself, because a business may not exist yet.
create table platform_operations (
  id text primary key check (id ~ '^op_[0-9a-f]{24}$'),
  proposal_id text not null,
  version integer not null,
  approval_id text not null unique references platform_approvals(id),
  executor_id uuid not null references platform_identities(id),
  approver_id text not null,
  business uuid not null,
  action text not null,
  idempotency_key text not null check (char_length(idempotency_key) between 1 and 128),
  request_digest text not null,
  environment text not null,
  correlation uuid not null default gen_random_uuid(),
  status text not null default 'queued' check (status in ('queued','running','blocked','failed','succeeded')),
  reason text,
  step text,
  run_at timestamptz not null default now(),
  claimed_until timestamptz,
  claimed_at timestamptz,
  -- When money or a yes last arrived, so that a step that was running then looks again.
  woken_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (executor_id,idempotency_key),
  foreign key (proposal_id,version) references platform_proposals(id,version)
);
create index platform_operations_due on platform_operations(run_at) where status in ('queued','running');

create table platform_operation_steps (
  operation_id text not null references platform_operations(id),
  position integer not null,
  name text not null,
  status text not null default 'pending' check (status in ('pending','done','waiting','failed')),
  attempts integer not null default 0,
  detail jsonb not null default '{}',
  error text,
  started_at timestamptz,
  finished_at timestamptz,
  primary key (operation_id,name)
);

-- Checks of the delivery that a person has to make, and what is known about a business for the handover.
create table platform_checks (
  business uuid not null,
  item text not null check (item ~ '^[a-zA-Z]{3,40}$'),
  state text not null check (state in ('done','pending','blocked','notApplicable')),
  note text check (char_length(note) between 1 and 500),
  checked_by text not null,
  checked_at timestamptz not null default now(),
  primary key (business,item)
);
create table platform_delivery (
  business uuid primary key,
  region text check (char_length(region) between 2 and 60),
  display_name text check (char_length(display_name) between 1 and 140),
  next_review date,
  -- The channels the client pays for, such as {"whatsapp":3,"messenger":1}.
  contracted jsonb not null default '{}',
  updated_by text not null,
  updated_at timestamptz not null default now()
);

create unique index platform_payments_reference on platform_payments(source,reference) where rejected_at is null;

-- What a client was shown and accepted: the terms of an order, or the handover.
create table platform_acceptances (
  id uuid primary key default gen_random_uuid(),
  business uuid not null,
  kind text not null check (kind in ('order','delivery')),
  order_id uuid references platform_orders(id),
  snapshot jsonb not null,
  digest text unique,
  expires_at timestamptz,
  accepted_at timestamptz,
  accepted_name text check (char_length(accepted_name) between 1 and 120),
  reference text check (char_length(reference) between 3 and 500),
  created_by text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  check (kind<>'order' or order_id is not null)
);

-- Sales stages, answers and follow-ups for one trade, which a client may take over after reading them.
create table platform_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  content jsonb not null,
  version integer not null default 1,
  updated_by text not null,
  updated_at timestamptz not null default now(),
  removed_at timestamptz
);

-- What the operator estimates one business costs, one currency at a time.
create table platform_cost_rates (
  currency char(3) not null,
  category text not null check (category in ('hosting','support','provider','ai','messaging')),
  basis text not null check (basis in ('business','seat','percent','per1000')),
  -- Minor units, or hundredths of a percent for `percent`.
  amount integer not null check (amount>=0),
  paid_by text not null check (paid_by in ('platform','client')),
  estimate boolean not null default true,
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (currency,category)
);

-- What happened, in a chain where changing or removing a row shows.
create table platform_audit (
  seq bigint primary key,
  id uuid not null default gen_random_uuid(),
  at timestamptz not null default clock_timestamp(),
  correlation uuid,
  actor text not null,
  actor_kind text not null check (actor_kind in ('operator','assistant','system','client','provider')),
  approver text,
  action text not null,
  business uuid,
  proposal_id text,
  version integer,
  operation_id text,
  outcome text not null check (outcome in ('allowed','denied','succeeded','failed','blocked')),
  reason text,
  before jsonb,
  after jsonb,
  prev_hash text not null default '',
  hash text not null default ''
);
create index platform_audit_business on platform_audit(business,seq desc);
create index platform_audit_operation on platform_audit(operation_id,seq);

create table platform_alerts (
  code text primary key check (code ~ '^[a-zA-Z][a-zA-Z0-9.-]{2,80}$'),
  opened_at timestamptz not null default now(),
  cleared_at timestamptz,
  detail text check (char_length(detail)<=500),
  told_at timestamptz
);

-- Looked for before a company is created, among every business and not only the ones a list shows.
create function similar_companies(wanted text) returns table (same boolean)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select lower(btrim(w.name))=lower(btrim(wanted)) from public.workspaces w where public.acting_operator()
      and (position(lower(wanted) in lower(w.name))>0 or position(lower(w.name) in lower(wanted))>0)
    order by 1 desc limit 20
  $$;

-- Who owns a business already, for the invitation and the handover receipt. Accounts are otherwise closed to this role.
grant select (id,email) on "user" to crm_operator_reader;
grant select (user_id,role) on memberships to crm_operator_reader;
create function platform_may_copy(wanted uuid,who text) returns boolean
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select public.acting_operator() and (
      not exists (select 1 from public.memberships m
        where m.workspace_id=wanted and m.role='owner' and m.revoked_at is null and m.user_id<>who)
      or exists (select 1 from public.support_grants g where g.workspace_id=wanted and g.operator_id=who
        and g.approved_at is not null and g.ended_at is null and g.expires_at>now()))
  $$;
create function platform_owner_emails(wanted uuid) returns table (email text)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select u.email from public.memberships m join public."user" u on u.id=m.user_id
      where public.acting_operator() and m.workspace_id=wanted and m.role='owner' and m.revoked_at is null order by u.email
  $$;

-- A change of price or allowance makes a new revision, and an approval of the old one no longer holds.
alter table platform_plans add column revision integer not null default 1;
create function revise_plan() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  if (new.name,new.currency,new.seat_minor,new.every,new.channels,new.messages,new.ai_calls,new.storage_mb,new.extras)
      is distinct from (old.name,old.currency,old.seat_minor,old.every,old.channels,old.messages,old.ai_calls,
        old.storage_mb,old.extras) then
    new.revision := old.revision+1;
  end if;
  return new;
end $$;
create trigger revise_plan before update on platform_plans for each row execute function revise_plan();

do $$ declare relation text; begin
  foreach relation in array array['platform_settings','platform_identities','platform_tokens','platform_contacts',
    'platform_proposals','platform_approvals','platform_orders','platform_payments','billing_events',
    'platform_operations','platform_operation_steps','platform_checks','platform_delivery','platform_acceptances',
    'platform_templates','platform_cost_rates','platform_audit','platform_alerts'] loop
    execute format('alter table %I enable row level security',relation);
    execute format('alter table %I force row level security',relation);
    execute format('create policy operator_only on %I to crm_runtime using (acting_operator()) with check (acting_operator())',relation);
    execute format('create policy keeper on %I to crm_operator_reader using (true) with check (true)',relation);
    execute format('grant select on %I to crm_operator_reader',relation);
  end loop;
end $$;
grant select on platform_settings to crm_runtime;
grant update (write_enabled,stopped_at,stopped_by,stop_reason,approval_minutes,proposal_days,token_minutes,trial_days,
  credit_days_max,margin_floor_bps,daily_operations,ceilings,rules,rules_version,rules_confirmed_by,rules_confirmed_at,
  support_hours,support_contact,incident_lead,escalation,updated_by,updated_at) on platform_settings to crm_runtime;
grant select,insert on platform_identities,platform_tokens,platform_contacts,platform_proposals,platform_approvals,
  platform_orders,platform_payments,platform_operations,platform_operation_steps,platform_acceptances,
  platform_templates,platform_alerts to crm_runtime;
grant update (name,scopes,actions,companies,shared,secret_digest,secret_rotated_at,redirect_uris,revoked_at,revoked_by,
  stopped_at,stopped_by,stop_reason,last_used_at) on platform_identities to crm_runtime;
grant update (used_at,revoked_at) on platform_tokens to crm_runtime;
grant update (removed_at,business,email,name) on platform_contacts to crm_runtime;
-- The rest of a proposal never changes. A new version is a new row.
grant update (superseded_at) on platform_proposals to crm_runtime;
grant update (consumed_at,operation_id,revoked_at,revoke_reason) on platform_approvals to crm_runtime;
grant update (cancelled_at,fulfilled_at,term_id) on platform_orders to crm_runtime;
grant update (checked_by,checked_at,rejected_at,rejected_reason,refunded,disputed_at,dispute_closed_at)
  on platform_payments to crm_runtime;
grant select on billing_events to crm_runtime;
grant update (outcome,reviewed_by,reviewed_at,review_note) on billing_events to crm_runtime;
grant update (status,reason,step,run_at,claimed_until,updated_at,finished_at) on platform_operations to crm_runtime;
grant update (status,attempts,detail,error,started_at,finished_at) on platform_operation_steps to crm_runtime;
grant update (accepted_at,accepted_name,reference,revoked_at) on platform_acceptances to crm_runtime;
grant select,insert,update on platform_checks,platform_delivery,platform_cost_rates to crm_runtime;
grant delete on platform_cost_rates to crm_runtime;
grant update (name,content,version,updated_by,updated_at,removed_at) on platform_templates to crm_runtime;
grant update (cleared_at,detail,told_at,opened_at) on platform_alerts to crm_runtime;
grant select,insert on platform_audit to crm_runtime;
-- Anything may add a line. Only the operator reads them.
create policy anyone_adds on platform_audit for insert to crm_runtime with check (true);
grant select (workspace_id,revoked_at) on memberships to crm_operator_reader;
grant select (workspace_id,operator_id,approved_at,ended_at,expires_at) on support_grants to crm_operator_reader;
create policy platform_reader on support_grants for select to crm_operator_reader using (true);
grant insert on platform_audit to crm_operator_reader;
grant insert,update on billing_events,platform_payments,platform_acceptances,platform_alerts to crm_operator_reader;
grant insert,update on platform_operations to crm_operator_reader;
grant update on platform_contacts,platform_proposals,platform_identities,platform_tokens to crm_operator_reader;
grant delete on platform_checks,platform_delivery,platform_tokens to crm_operator_reader;

create function platform_audit_hash(r platform_audit) returns text language sql immutable
  set search_path=pg_catalog,public,pg_temp as $$
    select encode(sha256(convert_to(jsonb_build_array(r.seq,r.id,extract(epoch from r.at)::text,r.correlation,r.actor,
      r.actor_kind,r.approver,r.action,r.business,r.proposal_id,r.version,r.operation_id,r.outcome,r.reason,r.before,
      r.after,r.prev_hash)::text,'UTF8')),'hex')
  $$;
create function chain_platform_audit() returns trigger language plpgsql security definer
  set search_path=pg_catalog,public,pg_temp as $$
declare last record;
begin
  -- One writer at a time, so the chain never forks. The number is taken here, in the order of the chain.
  perform pg_advisory_xact_lock(hashtextextended('platform audit',0));
  select seq,hash into last from public.platform_audit order by seq desc limit 1;
  new.seq := coalesce(last.seq,0)+1;
  new.prev_hash := coalesce(last.hash,'');
  new.hash := public.platform_audit_hash(new);
  return new;
end $$;
alter function chain_platform_audit() owner to crm_operator_reader;
create trigger chain_platform_audit before insert on platform_audit for each row execute function chain_platform_audit();
create function keep_platform_audit() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  raise exception 'The platform audit cannot be changed';
end $$;
create trigger keep_platform_audit before update or delete on platform_audit
  for each row execute function keep_platform_audit();
create trigger keep_platform_audit_whole before truncate on platform_audit execute function keep_platform_audit();

-- The number of the first line that does not fit the chain, or 0 when it is whole.
create function verify_platform_audit() returns bigint language plpgsql stable security definer
  set search_path=pg_catalog,public,pg_temp as $$
declare r public.platform_audit; expected text := ''; n bigint := 0;
begin
  for r in select * from public.platform_audit order by seq loop
    n := n+1;
    if r.seq<>n or r.prev_hash<>expected or r.hash<>public.platform_audit_hash(r) then return n; end if;
    expected := r.hash;
  end loop;
  return 0;
end $$;

-- A program that signs in is nobody's session yet, so these find it.
create function platform_client(client text) returns setof platform_identities
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select i.* from public.platform_identities i where i.client_id=client and i.revoked_at is null
      and public.is_operator(i.owner_id)
  $$;
create function platform_token(sought text) returns table (
    kind text,family uuid,scopes text[],resource text,redirect_uri text,challenge text,operator_id text,
    expires_at timestamptz,used_at timestamptz,revoked_at timestamptz,identity platform_identities)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select t.kind,t.family,t.scopes,t.resource,t.redirect_uri,t.challenge,t.operator_id,t.expires_at,t.used_at,
      t.revoked_at,i
    from public.platform_tokens t join public.platform_identities i on i.id=t.identity_id
    where t.digest=sought and i.revoked_at is null and public.is_operator(i.owner_id)
      and (t.operator_id is null or public.is_operator(t.operator_id))
  $$;
create function drop_platform_tokens() returns void language sql security definer
  set search_path=pg_catalog,public,pg_temp as $$
    delete from public.platform_tokens where expires_at<now()-interval '30 days'
  $$;

-- The provider's events arrive without a person, and each one is taken once.
create function note_billing_event(event text,kind text,happened timestamptz) returns boolean
  language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  insert into public.billing_events (id,type,happened_at) values (event,kind,happened) on conflict (id) do nothing;
  -- One that was noted and not finished is done again, because the provider sends it again.
  return exists (select 1 from public.billing_events where id=event and outcome='received');
end $$;
-- Work that waited for money or for the client's yes goes on once it is there.
create function wake_platform_operations(who uuid) returns void
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    update public.platform_operations set woken_at=clock_timestamp()
    where business=who and status in ('queued','running','blocked');
    update public.platform_operations set status='queued',run_at=now(),updated_at=now()
    where business=who and status='blocked' and reason in ('awaitingPayment','awaitingAcceptance')
  $$;
create function settle_billing_event(event text,result text,why text,named text,who uuid,money integer,unit text)
  returns void language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    update public.billing_events set outcome=result,reason=why,order_ref=named,business=who,amount=money,currency=unit
    where id=event and outcome='received'
  $$;
-- What a signed card event needs to know of the order it names.
create function platform_order_named(named text) returns table (
    id uuid,business uuid,currency text,due integer,cancelled boolean,expires_at timestamptz,approver_id text,
    fulfilled boolean,settled integer)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select o.id,o.business,o.currency::text,o.amount+o.tax,o.cancelled_at is not null,o.expires_at,o.approver_id,
      o.fulfilled_at is not null,
      coalesce((select sum(p.amount-p.refunded) from public.platform_payments p where p.order_id=o.id
        and p.rejected_at is null and (p.source='stripe' or p.checked_at is not null)),0)::integer
    from public.platform_orders o where o.ref=named
  $$;
create function platform_order_paid(paid_reference text) returns text
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select o.ref from public.platform_payments p join public.platform_orders o on o.id=p.order_id
    where p.source='stripe' and p.reference=paid_reference
  $$;
create function record_card_payment(named text,paid_reference text,paid_invoice text,account text,money integer,unit text,
    day date) returns boolean language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    with added as (insert into public.platform_payments (order_id,business,source,reference,invoice,provider_account,
        currency,due,amount,received_on,method,recorded_by)
      select o.id,o.business,'stripe',paid_reference,paid_invoice,account,o.currency,o.amount+o.tax,money,day,'card',
        'card provider'
      from public.platform_orders o where o.ref=named and o.currency=unit and o.amount+o.tax=money
      on conflict (source,reference) where rejected_at is null do nothing returning 1)
    select exists (select 1 from added)
  $$;
-- A refund or dispute reported by the provider against a payment it made.
create function note_card_reversal(paid_reference text,given_back integer,disputed boolean,closed boolean)
  returns uuid language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    update public.platform_payments set
      refunded=greatest(refunded,least(coalesce(given_back,0),amount)),
      disputed_at=case when disputed then coalesce(disputed_at,now()) else disputed_at end,
      dispute_closed_at=case when closed then coalesce(dispute_closed_at,now()) else dispute_closed_at end
    where source='stripe' and reference=paid_reference returning business
  $$;

-- The page a client opens to accept, with the token from the link.
create function platform_acceptance(sought text) returns table (
    kind text,snapshot jsonb,expires_at timestamptz,accepted_at timestamptz,revoked boolean)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select a.kind,a.snapshot,a.expires_at,a.accepted_at,
      a.revoked_at is not null or (a.accepted_at is null and not (a.order_id is null or exists (select 1 from public.platform_orders o join public.platform_settings s on s.id
      where o.id=a.order_id and o.cancelled_at is null and o.rules_version=s.rules_version)))
    from public.platform_acceptances a where a.digest=sought
  $$;
create function accept_platform_terms(sought text,who text) returns uuid
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    update public.platform_acceptances a set accepted_at=now(),accepted_name=who
    where a.digest=sought and a.accepted_at is null and a.revoked_at is null and a.expires_at>now()
      and (a.order_id is null or exists (select 1 from public.platform_orders o join public.platform_settings s on s.id
      where o.id=a.order_id and o.cancelled_at is null and o.rules_version=s.rules_version))
    returning a.business
  $$;

-- The worker finds approved work without acting for anybody yet.
create function claim_platform_operation(seconds integer) returns table (id text,approver_id text,business uuid)
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    update public.platform_operations o set claimed_until=now()+make_interval(secs=>seconds),status='running',
      claimed_at=clock_timestamp(),updated_at=now()
    where o.id=(select q.id from public.platform_operations q where q.status in ('queued','running') and q.run_at<=now()
        and (q.claimed_until is null or q.claimed_until<now()) order by q.run_at limit 1 for update skip locked)
    returning o.id,o.approver_id,o.business
  $$;
-- Work whose approver is no longer an operator cannot be touched in their name, so it is set aside here.
create function block_platform_operation(sought text,why text) returns void
  language sql security definer set search_path=pg_catalog,public,pg_temp as $$
    update public.platform_operations set status='blocked',reason=why,claimed_until=null,updated_at=now()
    where id=sought and status='running'
  $$;
-- Trouble worth a person's attention, counted over the last hour.
create function platform_troubles() returns table (code text,detail text)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select 'denials.'||a.actor,count(*)||' refused requests in 10 minutes' from public.platform_audit a
      where a.outcome='denied' and a.at>now()-interval '10 minutes' group by a.actor having count(*)>=20
    union all select 'failures','Operations failed '||count(*)||' times in an hour' from public.platform_operations o
      where o.status='failed' and o.updated_at>now()-interval '1 hour' having count(*)>=3
    union all select 'queueDelay','An operation has waited more than 10 minutes' from public.platform_operations o
      where o.status='queued' and o.run_at<now()-interval '10 minutes' having count(*)>0
    union all select 'spend.'||o.currency,'Approved this month is over the ceiling' from public.platform_orders o
      join public.platform_settings s on s.id where o.cancelled_at is null
        and o.created_at>=date_trunc('month',now()) group by o.currency,s.ceilings
      having sum(o.amount) > (s.ceilings->>o.currency)::bigint
    union all select 'auditChain','The audit chain is broken' where public.verify_platform_audit()<>0
  $$;

-- When a business is erased, what names its people goes. The money that was agreed stays.
create function forget_platform_business() returns trigger language plpgsql security definer
  set search_path=pg_catalog,public,pg_temp as $$
begin
  update public.platform_contacts set email=null,name=null,removed_at=coalesce(removed_at,now()) where business=old.id;
  update public.platform_proposals set payload=payload #- '{draft,company}' #- '{draft,reason}',
    preview='{"warnings":[],"effects":[],"sideEffects":[],"excess":[]}',superseded_at=coalesce(superseded_at,now())
    where business=old.id;
  update public.platform_acceptances set accepted_name=null,snapshot='{}',digest=null where business=old.id;
  update public.platform_identities set companies=array_remove(companies,old.id) where old.id=any(companies);
  delete from public.platform_checks where business=old.id;
  delete from public.platform_delivery where business=old.id;
  return null;
end $$;
create trigger forget_platform_business after delete on workspaces for each row
  execute function forget_platform_business();

-- A plan change records only what was paid anew, after the credit for the time left. The price a month that the
-- service reports is the agreed one.
create or replace function operator_subscriptions() returns table (
    workspace_id uuid,name text,standing text,trial_ends_at timestamptz,status text,price_id text,seats integer,
    period_end timestamptz,cancel_at timestamptz,late_since timestamptz,live boolean,source text,
    amount integer,currency text,months integer)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.id,w.name,public.workspace_standing(w.id),b.trial_ends_at,s.status,s.price_id,s.seats,s.period_end,s.cancel_at,
      case when s.source='manual' and s.status='active' and s.period_end<now() and s.cancel_at is null then s.period_end
        else s.late_since end,s.live,s.source,coalesce(c.value,t.amount),t.currency::text,t.months
    from public.workspaces w left join public.workspace_billing b on b.workspace_id=w.id
      left join public.subscriptions s on s.workspace_id=w.id
      left join lateral (select x.id,x.amount,x.currency,x.months from public.subscription_terms x
        where s.source='manual' and x.workspace_id=w.id and x.ended_at is null
        order by x.starts_at<=now() desc,x.starts_at desc limit 1) t on true
      left join lateral (select (p.payload->'draft'->>'amountMinor')::int+o.tax value from public.platform_orders o
          join public.platform_proposals p on p.id=o.proposal_id and p.version=o.version
        where o.id=t.id and o.action='changePlan') c on true
    where public.acting_operator() and (b.workspace_id is not null or s.workspace_id is not null)
    order by 10 nulls last,w.created_at desc,w.id limit 500
  $$;

do $$ declare signature text; begin
  foreach signature in array array['platform_client(text)','platform_token(text)','drop_platform_tokens()',
    'note_billing_event(text,text,timestamptz)','settle_billing_event(text,text,text,text,uuid,integer,text)',
    'platform_order_named(text)','platform_order_paid(text)','similar_companies(text)','platform_owner_emails(uuid)','platform_may_copy(uuid,text)','record_card_payment(text,text,text,text,integer,text,date)',
    'note_card_reversal(text,integer,boolean,boolean)','platform_acceptance(text)','accept_platform_terms(text,text)',
    'claim_platform_operation(integer)','block_platform_operation(text,text)','wake_platform_operations(uuid)','platform_troubles()','forget_platform_business()','verify_platform_audit()'] loop
    execute format('alter function %s owner to crm_operator_reader',signature);
    execute format('revoke execute on function %s from public',signature);
    execute format('grant execute on function %s to crm_runtime',signature);
  end loop;
end $$;

-- What the operator offered a business. Its owner reads it and takes it over, so everything it makes is theirs.
create table template_offers (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  content jsonb not null,
  offered_by text not null,
  offered_at timestamptz not null default now(),
  reviewed_by text,
  reviewed_at timestamptz,
  dismissed_at timestamptz,
  primary key (workspace_id,id),
  foreign key (workspace_id,reviewed_by) references memberships(workspace_id,user_id),
  check ((reviewed_by is null)=(reviewed_at is null)),
  check (num_nonnulls(reviewed_at,dismissed_at)<=1)
);
alter table template_offers enable row level security;
alter table template_offers force row level security;
create policy workspace_scope on template_offers for select to crm_runtime
  using (workspace_id::text=current_setting('crm.workspace',true));
create policy operator_adds on template_offers for insert to crm_runtime
  with check (workspace_id::text=current_setting('crm.workspace',true) and acting_operator());
create policy owner_decides on template_offers for update to crm_runtime
  using (workspace_id::text=current_setting('crm.workspace',true))
  with check (workspace_id::text=current_setting('crm.workspace',true));
grant select,insert on template_offers to crm_runtime;
grant update (reviewed_by,reviewed_at,dismissed_at) on template_offers to crm_runtime;

select let_eraser_in();
