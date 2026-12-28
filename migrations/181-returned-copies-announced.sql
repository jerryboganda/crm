-- A copy that comes back changes only what is noted about the email, not the state of the message. An open chat heard
-- nothing of it and showed the copy as delivered until its next full load.
drop trigger live_message on messages;
create trigger live_message after insert or update of state,email on messages
  for each row execute function announce_change('message','conversation_id');
