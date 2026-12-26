-- What the agent learns about a customer, each thing with the message it came from, and "I've paid" from the customer.

alter table agent_chats
  -- The language the customer asked for. It stays until they ask for the other one, whatever they write in.
  add column language text check (language in ('en','ar')),
  -- Grows with every change of the notes, so an old form cannot undo a newer one.
  add column notes_version integer not null default 0 check (notes_version>=0),
  -- The last person who changed the notes, and when.
  add column notes_by text,
  add column notes_at timestamptz,
  add check ((notes_by is null)=(notes_at is null)),
  add foreign key (workspace_id,notes_by) references memberships(workspace_id,user_id);
grant update (language,notes_version,notes_by,notes_at) on agent_chats to crm_runtime;

create trigger live_agent_notes after update of notes on agent_chats for each row
  when (old.notes is distinct from new.notes) execute function announce_change('conversation','conversation_id');

-- The customer's message that the agent read a value in. Null for everything a person, a file or a program entered, and
-- the agent never writes over that.
alter table contact_field_values
  add column message_id uuid,
  add foreign key (workspace_id,message_id) references messages(workspace_id,id);
create index contact_field_values_by_message on contact_field_values(workspace_id,message_id) where message_id is not null;
grant update (message_id) on contact_field_values to crm_runtime;

-- A customer who tells the agent that they paid opens the claim with their own message, and no member of staff did.
alter table payment_claims
  alter column claimed_by drop not null,
  add column message_id uuid,
  add foreign key (workspace_id,message_id) references messages(workspace_id,id),
  add check (claimed_by is not null or message_id is not null);
create index payment_claims_by_message on payment_claims(workspace_id,message_id) where message_id is not null;

select let_eraser_in();
