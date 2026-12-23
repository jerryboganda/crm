-- Keys for a business's own programs. Only a digest is kept, so nobody can read a key back.
create table api_keys (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  digest text not null unique check (digest ~ '^[a-f0-9]{64}$'),
  hint text not null check (char_length(hint)=4),
  scopes text[] not null check (cardinality(scopes)>0 and scopes <@ array['contacts:read','conversations:read',
    'opportunities:read','orders:read','catalogue:read','catalogue:write']),
  created_by text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  used_at timestamptz,
  revoked_at timestamptz,
  primary key (workspace_id,id),
  foreign key (workspace_id,created_by) references memberships(workspace_id,user_id)
);

create table webhook_endpoints (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  url text not null check (char_length(url) between 10 and 500),
  events text[] not null check (cardinality(events)>0 and events <@ array['contact.changed','conversation.changed',
    'opportunity.changed','order.changed']),
  sealed text not null,
  old_sealed text,
  old_until timestamptz,
  created_by text not null,
  created_at timestamptz not null default now(),
  -- Deliveries in a row that were given up on. Enough of them stop the address until an owner turns it on again.
  failures integer not null default 0,
  stopped_at timestamptz,
  removed_at timestamptz,
  primary key (workspace_id,id),
  foreign key (workspace_id,created_by) references memberships(workspace_id,user_id),
  check ((old_sealed is null)=(old_until is null))
);

create table webhook_deliveries (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  endpoint_id uuid not null,
  event text not null,
  subject uuid,
  ref text,
  state text not null default 'waiting' check (state in ('waiting','trying','delivered','failed')),
  attempts integer not null default 0,
  status integer,
  failure text check (char_length(failure) <= 40),
  created_at timestamptz not null default now(),
  tried_at timestamptz,
  primary key (workspace_id,id),
  foreign key (workspace_id,endpoint_id) references webhook_endpoints(workspace_id,id)
);
create index webhook_deliveries_recent on webhook_deliveries(workspace_id,endpoint_id,created_at desc);
-- Several changes to one record before the first try become one message, because the message is written when it is sent.
create unique index webhook_deliveries_waiting on webhook_deliveries(workspace_id,endpoint_id,event,coalesce(ref,subject::text))
  where state='waiting' and event<>'test';

do $$ declare item text; begin
  foreach item in array array['api_keys','webhook_endpoints','webhook_deliveries'] loop
    execute format('alter table %I enable row level security',item);
    execute format('alter table %I force row level security',item);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',item);
    execute format('grant select,insert on %I to crm_runtime',item);
  end loop;
end $$;
grant update (used_at,revoked_at) on api_keys to crm_runtime;
grant update (sealed,old_sealed,old_until,failures,stopped_at,removed_at) on webhook_endpoints to crm_runtime;
grant update (state,attempts,status,failure,tried_at) on webhook_deliveries to crm_runtime;
grant delete on webhook_deliveries to crm_runtime;

-- Runs inside the change itself, so a message exists only for a change that was kept.
create function tell_webhooks() returns trigger language plpgsql set search_path=public,pg_temp as $$
declare changed jsonb := to_jsonb(case when tg_op='DELETE' then old else new end); home uuid := (changed->>'workspace_id')::uuid;
  made record;
begin
  for made in
    insert into webhook_deliveries (workspace_id,endpoint_id,event,subject,ref)
    select home,e.id,tg_argv[0],case when tg_argv[1]<>'ref' then (changed->>tg_argv[1])::uuid end,
      case when tg_argv[1]='ref' then changed->>'ref' end
    from webhook_endpoints e where e.workspace_id=home and e.removed_at is null and e.stopped_at is null
      and tg_argv[0]=any(e.events)
    on conflict do nothing returning id
  loop
    insert into jobs (workspace_id,kind,subject) values (home,'webhook.send',made.id::text);
  end loop;
  return null;
end $$;

create trigger hook_contact after insert or update on contacts
  for each row execute function tell_webhooks('contact.changed','id');
create trigger hook_contact_address after insert or update or delete on contact_identities
  for each row execute function tell_webhooks('contact.changed','contact_id');
-- Old chats copied in from a phone are history, not news.
create trigger hook_conversation after insert on conversations for each row when (not new.imported)
  execute function tell_webhooks('conversation.changed','id');
create trigger hook_conversation_changed after update of assignee,team_id,contact_id,resolved_at,priority on conversations
  for each row when (old.* is distinct from new.*) execute function tell_webhooks('conversation.changed','id');
create trigger hook_opportunity after insert or update on opportunities
  for each row execute function tell_webhooks('opportunity.changed','id');
create trigger hook_order after insert or update on orders
  for each row execute function tell_webhooks('order.changed','ref');
