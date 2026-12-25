alter table opportunities
  -- When the deal first left New for anything but Lost. Conversion divides by these.
  add column qualified_at timestamptz,
  add column intent text check (intent in ('buy','access','question','other')),
  -- Not a sale of its own, so conversion leaves it out.
  add column excluded_as text check (excluded_as in ('duplicate','support')),
  -- Written by staff about a customer, so it goes when the customer is erased.
  add column excluded_reason text check (char_length(excluded_reason) between 1 and 140),
  add column excluded_by text,
  add column excluded_at timestamptz,
  add foreign key (workspace_id,excluded_by) references memberships(workspace_id,user_id),
  add constraint opportunities_excluded_check check (
    (excluded_as is null)=(excluded_at is null) and (excluded_as is null)=(excluded_by is null)
    and (excluded_reason is null or excluded_as is not null));

-- A deal from before this is judged by what was sent or paid, by the moves in the log, and by where it stands. One that
-- was lost with an offer written for it is taken as offered, because an offer without a link left no time of its own.
alter table opportunities no force row level security;
alter table quotes no force row level security;
alter table orders no force row level security;
alter table tenant_audit no force row level security;
alter table opportunities disable trigger hook_opportunity;
update opportunities p set qualified_at=greatest(p.created_at,known.at) from (
  select d.workspace_id,d.id,coalesce(least(sale.at,trail.at),
      case when d.stage not in ('New','Lost') or (d.stage='Lost' and sale.quoted is not null)
        then coalesce(sale.quoted,d.created_at) end) at
  from opportunities d
    left join lateral (select min(least(o.sent_at,o.settled_at)) at,min(q.created_at) quoted from quotes q
        left join orders o on (o.workspace_id,o.quote_id)=(q.workspace_id,q.id)
      where (q.workspace_id,q.opportunity_id)=(d.workspace_id,d.id)) sale on true
    left join lateral (select min(a.occurred_at) at from tenant_audit a
      where a.workspace_id=d.workspace_id and a.subject=d.id::text and a.action like 'opportunity.%'
        and case a.action when 'opportunity.undone' then false
          when 'opportunity.Interested' then not exists (select 1 from tenant_audit u where u.workspace_id=a.workspace_id
            and u.subject=a.subject and u.action='opportunity.undone' and u.occurred_at>=a.occurred_at
            and u.occurred_at<a.occurred_at+interval '10 minutes')
          else a.detail->'before'->>'stage' in ('Interested','Offer sent','Awaiting payment','Paid','Active','Fulfilled') end)
      trail on true
) known where (known.workspace_id,known.id)=(p.workspace_id,p.id) and known.at is not null;
alter table opportunities enable trigger hook_opportunity;
alter table opportunities force row level security;
alter table quotes force row level security;
alter table orders force row level security;
alter table tenant_audit force row level security;

create function qualify_deal() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  if new.qualified_at is null and new.stage not in ('New','Lost') then new.qualified_at:=now(); end if;
  return new;
end $$;
create trigger qualify_deal before insert or update of stage on opportunities
  for each row execute function qualify_deal();
create trigger live_deal_marks after update of intent,excluded_as on opportunities
  for each row execute function announce_change('sale','conversation_id');

create function forget_marks() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  update public.opportunities p set excluded_reason=null from public.conversations c
    where p.workspace_id=new.workspace_id and p.excluded_reason is not null
      and (c.workspace_id,c.id)=(p.workspace_id,p.conversation_id) and c.contact_id=new.id;
  return null;
end $$;
create trigger forget_marks after update of erased_at on contacts for each row
  when (new.erased_at is not null) execute function forget_marks();
-- A restore runs with triggers off and then forgets everybody again who was erased since the backup.
alter table contacts enable always trigger forget_marks;

select let_eraser_in();
