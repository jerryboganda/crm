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
-- A deal given away after it was reopened belonged to whom the log names. One that nobody was given to belonged to
-- whoever held the chat on that day, or to nobody while the chat waited for anyone.
update opportunity_losses l set owner_id=coalesce(
    case when g.later then g.had else p.sales_owner end,
    case when b.known then b.holder when a.known then a.holder else c.assignee end)
  from opportunity_losses x
    join opportunities p on (p.workspace_id,p.id)=(x.workspace_id,x.opportunity_id)
    join conversations c on (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id)
    left join lateral (select true later,m.user_id had from tenant_audit t
        left join memberships m on m.workspace_id=t.workspace_id and m.user_id=t.detail->'before'->>'owner'
      where t.workspace_id=x.workspace_id and t.subject=x.opportunity_id::text and t.action='opportunity.owner'
        and t.occurred_at>x.lost_at order by t.occurred_at,t.id limit 1) g on true
    left join lateral (select true known,t.to_user holder from conversation_transfers t
      where (t.workspace_id,t.conversation_id)=(c.workspace_id,c.id) and t.at<=x.lost_at
      order by t.at desc,t.id desc limit 1) b on true
    -- The first line of a chat from before the log says who had it by then.
    left join lateral (select true known,case when t.cause='carried_over' then t.to_user else t.from_user end holder
      from conversation_transfers t where (t.workspace_id,t.conversation_id)=(c.workspace_id,c.id) and t.at>x.lost_at
      order by t.at,t.id limit 1) a on true
  where (x.workspace_id,x.id)=(l.workspace_id,l.id);
alter table opportunity_losses force row level security;
alter table opportunities force row level security;
alter table conversations force row level security;
alter table conversation_transfers force row level security;
alter table memberships force row level security;
alter table tenant_audit force row level security;
