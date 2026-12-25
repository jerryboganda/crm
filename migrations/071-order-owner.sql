-- Whose sale it is. Set once at the payment, so handing the chat to somebody else later moves no figure.
alter table orders
  add column owner_id text,
  add foreign key (workspace_id,owner_id) references memberships(workspace_id,user_id);
create index orders_by_owner on orders(workspace_id,owner_id,settled_at) where owner_id is not null;
grant update (owner_id) on orders to crm_runtime;

-- A non-superuser owner is also subject to forced row security, which would hide every row from this.
alter table orders no force row level security;
alter table quotes no force row level security;
alter table opportunities no force row level security;
alter table conversations no force row level security;
-- Nothing moved, so no page and no program outside needs to hear about it.
alter table orders disable trigger user;
update orders o set owner_id=coalesce(p.sales_owner,c.assignee) from quotes q
  join opportunities p on (p.workspace_id,p.id)=(q.workspace_id,q.opportunity_id)
  join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
  where (q.workspace_id,q.id)=(o.workspace_id,o.quote_id) and o.settled_at is not null;
alter table orders enable trigger user;
alter table orders force row level security;
alter table quotes force row level security;
alter table opportunities force row level security;
alter table conversations force row level security;

select let_eraser_in();
