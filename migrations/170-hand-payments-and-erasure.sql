-- What people typed for a payment is taken out when a customer is erased, and the same word then stands on many
-- payments. A bank transfer and a payment by wallet may also carry the same number.
drop index manual_payments_reference;
create unique index manual_payments_reference on manual_payments(workspace_id,method,lower(reference))
  where state<>'rejected' and reference<>'[erased]';

-- The reference typed for a refund, in small letters, so that one refund is taken off once in the whole business. A
-- refund that a website reported has none. Neither has one whose reference was stored twice before this.
alter table refunds add column reference_key text;
alter table refunds no force row level security;
alter table manual_payments no force row level security;
alter table orders no force row level security;
alter table quotes no force row level security;
alter table opportunities no force row level security;
alter table conversations no force row level security;
alter table contacts no force row level security;
alter table jobs no force row level security;

-- Customers who were erased before this lose the same words.
with erased as (select o.workspace_id,o.ref from orders o
    join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
    join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
    join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
    join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id) where n.erased_at is not null),
  refunded as (update refunds r set refund_id='manual:[erased]:'||gen_random_uuid() from erased e
    where (e.workspace_id,e.ref)=(r.workspace_id,r.ref) and r.refund_id like 'manual:%')
update manual_payments y set reason=null from erased e
  where (e.workspace_id,e.ref)=(y.workspace_id,y.ref) and y.reason is not null;

update refunds r set reference_key=k.key from (
  select workspace_id,ref,refund_id,lower(substr(refund_id,8)) key,
    row_number() over (partition by workspace_id,lower(substr(refund_id,8)) order by refunded_at,ref,refund_id) place
  from refunds where refund_id like 'manual:%' and refund_id not like 'manual:[erased]:%') k
  where (k.workspace_id,k.ref,k.refund_id)=(r.workspace_id,r.ref,r.refund_id) and k.place=1;
create unique index refunds_reference on refunds(workspace_id,reference_key);

-- Erasing somebody could fail on the old index, and after eight tries it was given up.
update jobs set run_at=now(),attempts=0,failed_at=null,last_error=null
  where kind='customer.forget' and failed_at is not null;

alter table refunds force row level security;
alter table manual_payments force row level security;
alter table orders force row level security;
alter table quotes force row level security;
alter table opportunities force row level security;
alter table conversations force row level security;
alter table contacts force row level security;
alter table jobs force row level security;

create function forget_hand_money() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare refs text[];
begin
  select coalesce(array_agg(o.ref),'{}') into refs from public.orders o
    join public.quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
    join public.opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
    join public.conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
    where o.workspace_id=new.workspace_id and c.contact_id=new.id;
  update public.refunds set refund_id='manual:[erased]:'||gen_random_uuid(),reference_key=null
    where workspace_id=new.workspace_id and ref=any(refs) and refund_id like 'manual:%'
      and refund_id not like 'manual:[erased]:%';
  update public.manual_payments set reason=null
    where workspace_id=new.workspace_id and ref=any(refs) and reason is not null;
  return null;
end $$;
create trigger forget_hand_money after update of erased_at on contacts for each row
  when (new.erased_at is not null) execute function forget_hand_money();
-- A restore turns triggers off, and this one has to run then too.
alter table contacts enable always trigger forget_hand_money;
