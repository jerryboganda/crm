-- A message that fails after its customer was removed used to put the empty chat back among the ones that wait.
create or replace function waiting_from(workspace uuid,conversation uuid,settled bigint) returns timestamptz
  language sql stable set search_path=pg_catalog,public,pg_temp as $$
    select min(m.created_at) from public.messages m
      where (m.workspace_id,m.conversation_id)=(workspace,conversation) and m.direction='incoming' and not m.imported
      and m.needs_answer and m.arrival>coalesce(settled,0)
      and not exists (select 1 from public.conversations c where (c.workspace_id,c.id)=(workspace,conversation) and c.erased_at is not null)
      and m.created_at>coalesce((select max(o.created_at) from public.messages o
        where (o.workspace_id,o.conversation_id)=(workspace,conversation) and o.direction='outgoing'
          and not o.automated and not o.by_ai and not o.imported and o.state is distinct from 'failed'),'-infinity')
  $$;

create or replace function unanswered_from(workspace uuid,conversation uuid,settled bigint) returns timestamptz
  language sql stable set search_path=pg_catalog,public,pg_temp as $$
    select min(m.created_at) from public.messages m
      where (m.workspace_id,m.conversation_id)=(workspace,conversation) and m.direction='incoming' and not m.imported
      and m.needs_answer and m.arrival>coalesce(settled,0)
      and not exists (select 1 from public.conversations c where (c.workspace_id,c.id)=(workspace,conversation) and c.erased_at is not null)
      and m.created_at>coalesce((select max(o.created_at) from public.messages o
        where (o.workspace_id,o.conversation_id)=(workspace,conversation) and o.direction='outgoing'
          and not o.automated and not o.by_ai and not o.imported and public.has_left(o.state)),'-infinity')
  $$;
