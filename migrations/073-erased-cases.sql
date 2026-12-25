-- What a payment was found under is typed from a bank statement, which often names the customer. It goes with them, as
-- it does from a payment recorded by hand.
create or replace function forget_claims() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  update public.payment_claims k
    set attachment_id=null,reference=case when k.reference is not null then '[erased]' end,
      reason=case when k.reason is not null then '[erased]' end,state=case when k.state='open' then 'not_found' else k.state end,
      closed_at=coalesce(k.closed_at,now())
    from public.orders o join public.quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
      join public.opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
      join public.conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
    where k.workspace_id=new.workspace_id and (o.workspace_id,o.ref)=(k.workspace_id,k.ref) and c.contact_id=new.id;
  return null;
end $$;

-- A non-superuser owner is also subject to forced row security, which would hide every row from this.
alter table orders no force row level security;
alter table quotes no force row level security;
alter table opportunities no force row level security;
alter table conversations no force row level security;
alter table payment_claims no force row level security;
alter table customer_cases no force row level security;
alter table case_entries no force row level security;
alter table payment_claims disable trigger user;
alter table customer_cases disable trigger user;
update payment_claims k set reference='[erased]' from orders o
  join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
  join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
  join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
  where (o.workspace_id,o.ref)=(k.workspace_id,k.ref) and c.erased_at is not null and k.reference is not null;
-- Late orders became cases, also those of customers who had been erased. Nobody may work on such a case.
update customer_cases k set status='closed',closed_at=now(),updated_at=now() from conversations c
  where (c.workspace_id,c.id)=(k.workspace_id,k.conversation_id) and c.erased_at is not null and k.status<>'closed';
-- A case that moved over starts its history as every other one does.
insert into case_entries (workspace_id,case_id,at) select k.workspace_id,k.id,k.opened_at from customer_cases k
  where k.cause is not null and not exists (select 1 from case_entries e where (e.workspace_id,e.case_id)=(k.workspace_id,k.id));
alter table payment_claims enable trigger user;
alter table customer_cases enable trigger user;
alter table orders force row level security;
alter table quotes force row level security;
alter table opportunities force row level security;
alter table conversations force row level security;
alter table payment_claims force row level security;
alter table customer_cases force row level security;
alter table case_entries force row level security;
