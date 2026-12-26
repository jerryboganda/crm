-- Why a payment was refused, money went back or a difference was closed also stands in the log, and closing one keeps
-- it a second time. Whoever wrote it may have named the customer, so an erasure takes these words as well.
create or replace function forget_hand_money() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare refs text[]; issues text[];
begin
  select coalesce(array_agg(o.ref),'{}') into refs from public.orders o
    join public.quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
    join public.opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
    join public.conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
    where o.workspace_id=new.workspace_id and c.contact_id=new.id;
  select coalesce(array_agg(id::text),'{}') into issues from public.sales_issues
    where workspace_id=new.workspace_id and ref=any(refs);
  update public.refunds set refund_id='manual:[erased]:'||gen_random_uuid(),reference_key=null
    where workspace_id=new.workspace_id and ref=any(refs) and refund_id like 'manual:%'
      and refund_id not like 'manual:[erased]:%';
  update public.manual_payments set reason=null
    where workspace_id=new.workspace_id and ref=any(refs) and reason is not null;
  update public.sales_issues set resolution='[erased]'
    where workspace_id=new.workspace_id and ref=any(refs) and resolution is not null;
  update public.tenant_audit set detail=detail-'reason'
    where workspace_id=new.workspace_id and subject=any(refs||issues) and detail ? 'reason'
      and action in ('refund','payment.rejected','payment.not_found','sales.issue_closed');
  return null;
end $$;

-- The same for everybody who was erased before this.
alter table tenant_audit no force row level security;
alter table sales_issues no force row level security;
alter table orders no force row level security;
alter table quotes no force row level security;
alter table opportunities no force row level security;
alter table conversations no force row level security;
alter table contacts no force row level security;

with erased as (select o.workspace_id,o.ref from orders o
    join quotes q on (q.workspace_id,q.id)=(o.workspace_id,o.quote_id)
    join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
    join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
    join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id) where n.erased_at is not null),
  issues as (update sales_issues i set resolution=case when i.resolution is not null then '[erased]' end from erased e
    where (e.workspace_id,e.ref)=(i.workspace_id,i.ref) returning i.workspace_id,i.id::text subject)
update tenant_audit a set detail=a.detail-'reason'
  from (select workspace_id,ref subject from erased union all select workspace_id,subject from issues) s
  where (s.workspace_id,s.subject)=(a.workspace_id,a.subject) and a.detail ? 'reason'
    and a.action in ('refund','payment.rejected','payment.not_found','sales.issue_closed');

alter table tenant_audit force row level security;
alter table sales_issues force row level security;
alter table orders force row level security;
alter table quotes force row level security;
alter table opportunities force row level security;
alter table conversations force row level security;
alter table contacts force row level security;
