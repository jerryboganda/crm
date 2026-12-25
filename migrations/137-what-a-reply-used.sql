alter table ai_drafts
  -- How long it took to read what is current, and to have the whole suggestion ready. Null for older ones.
  add column lookup_ms integer check (lookup_ms >= 0),
  add column total_ms integer check (total_ms >= lookup_ms);

-- The versions a sent reply was compared with, whoever wrote it.
alter table message_checks add column compared jsonb not null default '[]';
grant update (compared) on message_checks to crm_runtime;
