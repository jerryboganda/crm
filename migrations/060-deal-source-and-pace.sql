alter table opportunities
  -- The visit that brought the customer when this deal began. Staff correct it when the customer says otherwise.
  add column source_touch_id uuid,
  add column stage_changed_at timestamptz,
  add foreign key (workspace_id,source_touch_id) references touches(workspace_id,id);
alter table opportunity_losses
  -- Where the deal stood when it was lost, and what it was about when no offer says so.
  add column stage_id uuid,
  add column product_id uuid,
  add foreign key (workspace_id,stage_id) references sales_stages(workspace_id,id),
  add foreign key (workspace_id,product_id) references products(workspace_id,id);

-- A non-superuser owner is also subject to forced row security, which would hide every row from this.
alter table opportunities no force row level security;
alter table opportunity_losses no force row level security;
alter table sales_stages no force row level security;
alter table touches no force row level security;
alter table quotes no force row level security;
alter table orders no force row level security;
alter table tenant_audit no force row level security;
-- Nothing moved, so no program outside needs to hear about it.
alter table opportunities disable trigger hook_opportunity;
-- A deal from before this came with the last visit before it began, or with the first one that anybody noted.
update opportunities p set
  source_touch_id=(select t.id from touches t where (t.workspace_id,t.conversation_id)=(p.workspace_id,p.conversation_id)
    order by t.occurred_at<=p.created_at desc,case when t.occurred_at<=p.created_at then t.occurred_at end desc,t.occurred_at,t.id limit 1),
  -- What was sent or paid, and the moves in the log that nobody took back, say when a deal last changed its stage.
  stage_changed_at=greatest(p.created_at,
    (select greatest(max(q.created_at),max(o.sent_at),max(o.settled_at),max(o.fulfilled_at)) from quotes q
      left join orders o on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
      where (q.workspace_id,q.opportunity_id)=(p.workspace_id,p.id)),
    (select max(a.occurred_at) from tenant_audit a where a.workspace_id=p.workspace_id and a.subject=p.id::text
      and a.action in ('opportunity.New','opportunity.Interested','opportunity.Lost')
      and not exists (select 1 from tenant_audit u where u.workspace_id=a.workspace_id and u.subject=a.subject
        and u.action='opportunity.undone' and u.occurred_at>=a.occurred_at and u.occurred_at<a.occurred_at+interval '10 minutes')));
-- The log has said since stages were kept where a deal stood before it was lost. Before that it named only the kind.
update opportunity_losses l set stage_id=s.id from (
  select distinct on (x.workspace_id,x.id) x.workspace_id,x.id,a.detail->'before' was from opportunity_losses x
    join tenant_audit a on a.workspace_id=x.workspace_id and a.subject=x.opportunity_id::text and a.action='opportunity.Lost'
      and a.occurred_at between x.lost_at-interval '1 minute' and x.lost_at+interval '1 minute'
  where a.detail->'before' ? 'stage' order by x.workspace_id,x.id,abs(extract(epoch from a.occurred_at-x.lost_at))
) known join lateral (
  select id from sales_stages where workspace_id=known.workspace_id and kind=known.was->>'stage'
  order by id::text=known.was->>'stageId' desc nulls last,position,id limit 1
) s on true where (l.workspace_id,l.id)=(known.workspace_id,known.id);
alter table opportunities enable trigger hook_opportunity;
alter table opportunities force row level security;
alter table opportunity_losses force row level security;
alter table sales_stages force row level security;
alter table touches force row level security;
alter table quotes force row level security;
alter table orders force row level security;
alter table tenant_audit force row level security;
alter table opportunities alter column stage_changed_at set not null;
create index opportunities_by_source on opportunities(workspace_id,source_touch_id);

-- Whoever takes a move back names the time itself. A deal leaves a hidden stage only because its business put that
-- stage away, so it made no progress and keeps its time.
-- Triggers run by name, so `place_deal` has settled the stage before this one looks.
create function stage_moved() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  if tg_op='INSERT' then new.stage_changed_at:=coalesce(new.stage_changed_at,new.created_at);
  elsif new.stage_id<>old.stage_id and new.stage_changed_at=old.stage_changed_at and not exists (
    select 1 from sales_stages s where (s.workspace_id,s.id)=(old.workspace_id,old.stage_id) and s.hidden_at is not null
  ) then new.stage_changed_at:=now(); end if;
  return new;
end $$;
create trigger stage_moved before insert or update of stage,stage_id on opportunities
  for each row execute function stage_moved();

drop trigger live_deal_marks on opportunities;
create trigger live_deal_marks after update of intent,excluded_as,sales_owner,source_touch_id on opportunities
  for each row execute function announce_change('sale','conversation_id');

select let_eraser_in();
