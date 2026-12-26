-- The fifty conversations ask for more than before: the right kind of case, a summary, no picture that ended, and stopping
-- where a person is asked for. What passed the old ones says nothing about these, so every topic has to pass again, the
-- agent goes back to suggestions, and a test that nobody has finished ends here.
alter table agent_topics no force row level security;
alter table ai_settings no force row level security;
alter table agent_test_runs no force row level security;
update agent_topics set passed_at=null,passed_run=null,approved_at=null,approved_by=null
  where passed_at is not null or approved_at is not null;
update ai_settings set automatic=false where automatic;
update agent_test_runs set finished_at=coalesce(finished_at,clock_timestamp()),failure='setChanged'
  where passed is null and failure is null;
alter table agent_topics force row level security;
alter table ai_settings force row level security;
alter table agent_test_runs force row level security;
