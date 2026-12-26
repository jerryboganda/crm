-- The event of a renewal can name its parent order and nothing else about the customer, so the visit it carries was
-- not found when the customer was erased.
create or replace function forget_order_sources() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  update public.order_sources s set reason='[erased]' from public.orders o,public.quotes q,public.opportunities p,public.conversations c
    where s.workspace_id=new.workspace_id and (o.workspace_id,o.ref)=(s.workspace_id,s.ref)
      and (q.workspace_id,q.id)=(o.workspace_id,o.quote_id) and (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
      and (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id) and c.contact_id=new.id;
  update public.merchant_events e set payload=e.payload-'visit' from public.orders o,public.quotes q,public.opportunities p,public.conversations c
    where e.workspace_id=new.workspace_id and e.payload ? 'visit' and o.workspace_id=e.workspace_id
      and o.provider_ref in (e.payload->>'orderId',e.payload->>'parentOrderId')
      and (q.workspace_id,q.id)=(o.workspace_id,o.quote_id) and (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
      and (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id) and c.contact_id=new.id;
  update public.touches t set utm_term=null,utm_content=null,source_url=null,click_kind=null from public.conversations c
    where t.workspace_id=new.workspace_id and (c.workspace_id,c.id)=(t.workspace_id,t.conversation_id) and c.contact_id=new.id;
  return null;
end $$;
