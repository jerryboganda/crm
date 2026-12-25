-- The owner of a sale stands from the payment on. Anyone in the chat may ask for another one, and a manager decides.
create table owner_changes (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  ref text not null,
  -- Null when nobody had sold it.
  from_user text,
  to_user text not null,
  reason text not null check (char_length(reason) between 1 and 500),
  requested_by text not null,
  requested_at timestamptz not null default now(),
  state text not null default 'waiting' check (state in ('waiting','approved','refused')),
  -- Null beside a decision when the customer was erased before anyone decided.
  decided_by text,
  decided_at timestamptz,
  decision_reason text check (char_length(decision_reason) between 1 and 500),
  primary key (workspace_id,id),
  foreign key (workspace_id,ref) references orders(workspace_id,ref),
  foreign key (workspace_id,from_user) references memberships(workspace_id,user_id),
  foreign key (workspace_id,to_user) references memberships(workspace_id,user_id),
  foreign key (workspace_id,requested_by) references memberships(workspace_id,user_id),
  foreign key (workspace_id,decided_by) references memberships(workspace_id,user_id),
  check (from_user is distinct from to_user),
  check ((state='waiting')=(decided_at is null)),
  check (state<>'waiting' or num_nonnulls(decided_by,decision_reason)=0),
  check (state<>'approved' or decided_by is not null)
);
create unique index owner_changes_waiting on owner_changes(workspace_id,ref) where state='waiting';
create index owner_changes_of_order on owner_changes(workspace_id,ref,requested_at);

alter table owner_changes enable row level security;
alter table owner_changes force row level security;
create policy workspace_scope on owner_changes to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select,insert on owner_changes to crm_runtime;
grant update (state,decided_by,decided_at,decision_reason) on owner_changes to crm_runtime;

-- No code can move a paid sale without the decision that says so, made in the same transaction.
create function keep_order_owner() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  if not exists (select 1 from public.owner_changes k where (k.workspace_id,k.ref)=(new.workspace_id,new.ref)
      and k.state='approved' and k.decided_at=now() and k.from_user is not distinct from old.owner_id
      and k.to_user is not distinct from new.owner_id) then
    raise exception 'The owner of a paid order changes only with an approval';
  end if;
  return new;
end $$;
create trigger keep_order_owner before update of owner_id on orders for each row
  when (old.settled_at is not null and new.owner_id is distinct from old.owner_id) execute function keep_order_owner();

create function forget_owner_changes() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  update public.owner_changes k set reason='[erased]',
      decision_reason=case when k.decision_reason is not null then '[erased]' end,
      state=case when k.state='waiting' then 'refused' else k.state end,decided_at=coalesce(k.decided_at,now())
    from public.orders o join public.quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
      join public.opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
      join public.conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
    where k.workspace_id=new.workspace_id and (o.workspace_id,o.ref)=(k.workspace_id,k.ref) and c.contact_id=new.id;
  return null;
end $$;
create trigger forget_owner_changes after update of erased_at on contacts for each row
  when (new.erased_at is not null) execute function forget_owner_changes();
-- A restore runs with triggers off and then forgets everybody again who was erased since the backup.
alter table contacts enable always trigger forget_owner_changes;

create trigger live_owner_change after insert or update on owner_changes
  for each row execute function announce_change('sale');

select let_eraser_in();
