-- What a customer said about paying. It moves no money: only a verified payment does that.
create table payment_claims (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  ref text not null,
  claimed_by text not null,
  claimed_at timestamptz not null default now(),
  -- The customer's screenshot. It helps whoever looks for the payment and proves nothing.
  attachment_id uuid,
  state text not null default 'open' check (state in ('open','verified','not_found')),
  -- What the payment was found under.
  reference text check (char_length(reference) between 1 and 200),
  -- Why no payment was found.
  reason text check (char_length(reason) between 1 and 500),
  -- Null when the website reported the payment.
  closed_by text,
  closed_at timestamptz,
  primary key (workspace_id,id),
  check ((state='open')=(closed_at is null)),
  check (state<>'open' or num_nonnulls(reference,reason,closed_by)=0),
  foreign key (workspace_id,ref) references orders(workspace_id,ref),
  foreign key (workspace_id,attachment_id) references attachments(workspace_id,id) on delete set null (attachment_id),
  foreign key (workspace_id,claimed_by) references memberships(workspace_id,user_id),
  foreign key (workspace_id,closed_by) references memberships(workspace_id,user_id)
);
create unique index payment_claims_open on payment_claims(workspace_id,ref) where state='open';
create index payment_claims_by_order on payment_claims(workspace_id,ref,claimed_at);
create index payment_claims_by_file on payment_claims(workspace_id,attachment_id) where attachment_id is not null;
alter table payment_claims enable row level security;
alter table payment_claims force row level security;
create policy workspace_scope on payment_claims to crm_runtime
  using (workspace_id::text = current_setting('crm.workspace',true));
grant select,insert on payment_claims to crm_runtime;
grant update (attachment_id,state,reference,reason,closed_by,closed_at) on payment_claims to crm_runtime;

-- Kinds of notices come with features, and the code knows them.
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind ~ '^[a-z][a-z-]{1,30}$');

create function forget_claims() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  update public.payment_claims k
    set attachment_id=null,reason=case when k.reason is not null then '[erased]' end,state=case when k.state='open' then 'not_found' else k.state end,
      closed_at=coalesce(k.closed_at,now())
    from public.orders o join public.quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
      join public.opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
      join public.conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
    where k.workspace_id=new.workspace_id and (o.workspace_id,o.ref)=(k.workspace_id,k.ref) and c.contact_id=new.id;
  return null;
end $$;
create trigger forget_claims after update of erased_at on contacts for each row
  when (new.erased_at is not null) execute function forget_claims();
-- A restore runs with triggers off and then forgets everybody again who was erased since the backup.
alter table contacts enable always trigger forget_claims;

create trigger live_claim after insert or update on payment_claims
  for each row execute function announce_change('sale');

select let_eraser_in();
