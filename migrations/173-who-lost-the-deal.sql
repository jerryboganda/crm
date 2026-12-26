-- Whose loss it is. Set once when the deal is lost, so giving the chat to somebody else later moves no figure.
alter table opportunity_losses
  add column owner_id text,
  add foreign key (workspace_id,owner_id) references memberships(workspace_id,user_id);

-- A non-superuser owner is also subject to forced row security, which would hide every row from this.
alter table opportunity_losses no force row level security;
alter table opportunities no force row level security;
alter table conversations no force row level security;
alter table conversation_transfers no force row level security;
alter table memberships no force row level security;
alter table tenant_audit no force row level security;
-- A deal given away after it was reopened belonged to whom the log names, and one that nobody was given to
-- belonged to whoever held the chat on that day.
update opportunity_losses l set owner_id=coalesce(
    (select m.user_id from (select a.detail->'before'->>'owner' had from tenant_audit a
        where a.workspace_id=l.workspace_id and a.subject=l.opportunity_id::text and a.action='opportunity.owner'
          and a.occurred_at>l.lost_at order by a.occurred_at,a.id limit 1) given
      join memberships m on (m.workspace_id,m.user_id)=(l.workspace_id,given.had)),
    p.sales_owner,
    (select t.to_user from conversation_transfers t where (t.workspace_id,t.conversation_id)=(p.workspace_id,p.conversation_id)
      and t.at<=l.lost_at order by t.at desc,t.id desc limit 1),
    c.assignee)
  from opportunities p join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
  where (p.workspace_id,p.id)=(l.workspace_id,l.opportunity_id);
alter table opportunity_losses force row level security;
alter table opportunities force row level security;
alter table conversations force row level security;
alter table conversation_transfers force row level security;
alter table memberships force row level security;
alter table tenant_audit force row level security;
