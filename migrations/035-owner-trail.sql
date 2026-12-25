-- One answer to who sent each message, and a trail of who had each chat.
alter table messages
  -- Who wrote a reply outside this app, as the message server names them. They need not be staff here.
  add column sender_name text check (char_length(sender_name) between 1 and 200),
  -- For an agent that answers by itself. Nothing sets it yet.
  add column by_ai boolean not null default false,
  add check (not by_ai or direction='outgoing');

create index tenant_audit_subject on tenant_audit(workspace_id,subject,occurred_at);

-- A message planned by hand belongs to whoever planned it, also when it went out before this was kept.
-- A non-superuser owner is also subject to forced row security, which would hide every row from the update.
alter table messages no force row level security;
alter table outreach no force row level security;
update messages m set actor=o.created_by from outreach o
  where (o.workspace_id,o.id)=(m.workspace_id,m.outreach_id) and o.workflow='manual' and m.actor is null;
alter table messages force row level security;
alter table outreach force row level security;

-- A follow-up that did not arrive concerns whoever planned it and whoever has the chat now.
create or replace function report_undelivered() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  insert into public.notifications (workspace_id,user_id,kind,conversation_id,message_id)
    select new.workspace_id,m.user_id,'failed',new.conversation_id,new.id from public.memberships m
      where m.workspace_id=new.workspace_id and m.revoked_at is null
        and (new.outreach_id is null or new.failure is distinct from 'heldBack')
        and (m.user_id=new.actor or (new.outreach_id is not null and m.user_id=(select c.assignee
          from public.conversations c where (c.workspace_id,c.id)=(new.workspace_id,new.conversation_id))));
  return null;
end $$;
