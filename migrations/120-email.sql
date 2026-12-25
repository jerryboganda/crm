-- Email reads like any other channel. A letter also has a subject, people who were copied and the history below it.
alter table conversations add column subject text check (char_length(subject) between 1 and 300);
-- What the business writes under every email it sends.
alter table channels add column signature text check (char_length(signature) between 1 and 1000);
-- Only on a message that is a letter: who wrote it, who else got it, its own subject and the quoted part.
alter table messages add column email jsonb check (jsonb_typeof(email)='object');
grant update (signature) on channels to crm_runtime;
grant update (email) on messages to crm_runtime;

create function forget_letters() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  update public.messages m set email=null from public.conversations c
    where m.workspace_id=new.workspace_id and m.email is not null
      and (c.workspace_id,c.id)=(m.workspace_id,m.conversation_id) and c.contact_id=new.id;
  update public.conversations set subject=null
    where workspace_id=new.workspace_id and contact_id=new.id and subject is not null;
  return null;
end $$;
create trigger forget_letters after update of erased_at on contacts for each row
  when (new.erased_at is not null) execute function forget_letters();
-- A restore runs with triggers off and then forgets everybody again who was erased since the backup.
alter table contacts enable always trigger forget_letters;
