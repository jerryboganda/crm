-- A case that opened in the moment its customer was erased could stay open and keep the customer's words. Nobody could
-- close it, because nobody works on an erased customer. The app now locks the chat first, and this ends what was left.
-- A non-superuser owner is also subject to forced row security, which would hide every row from this.
alter table customer_cases no force row level security;
alter table case_entries no force row level security;
alter table conversations no force row level security;
alter table contacts no force row level security;
-- An erased customer is on no page, so no page and no program outside needs to hear about it.
alter table customer_cases disable trigger user;
with gone as (select c.workspace_id,c.id from conversations c
  join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id) where n.erased_at is not null)
update customer_cases k set status='closed',closed_at=now(),updated_at=now() from gone g
  where (g.workspace_id,g.id)=(k.workspace_id,k.conversation_id) and k.status<>'closed';
with gone as (select k.workspace_id,k.id from customer_cases k
  join conversations c on (c.workspace_id,c.id)=(k.workspace_id,k.conversation_id)
  join contacts n on (n.workspace_id,n.id)=(c.workspace_id,c.contact_id) where n.erased_at is not null)
update case_entries e set note=null from gone g
  where (g.workspace_id,g.id)=(e.workspace_id,e.case_id) and e.note is not null;
alter table customer_cases enable trigger user;
alter table customer_cases force row level security;
alter table case_entries force row level security;
alter table conversations force row level security;
alter table contacts force row level security;
