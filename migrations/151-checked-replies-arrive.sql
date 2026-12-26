-- A check runs in the background. Whoever has the list open sees its result when it ends, without loading the page again.
drop trigger live_sample on message_checks;
create trigger live_checks after insert or update of checked_at,cleared_at on message_checks
  for each row execute function announce_change('conversation','conversation_id');
