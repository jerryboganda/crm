-- PostgreSQL looks at a table again once a tenth of it has changed. On a large server a new business can bring thousands
-- of messages without reaching that, and until then its reports read all of them again for every chat.
do $$ declare relation text; begin
  foreach relation in array array['messages','conversations','conversation_transfers','inbox_escalations','tenant_audit'] loop
    execute format('alter table %I set (autovacuum_analyze_scale_factor=0,autovacuum_analyze_threshold=1000)',relation);
  end loop;
end $$;
