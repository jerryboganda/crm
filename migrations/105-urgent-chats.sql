-- The inbox shows whoever has waited longest first, then the others by who wrote last. `src/urgency.ts` sorts by this.
create index conversations_urgent on conversations(workspace_id,((case when waiting_since is not null
  then 10000000000-extract(epoch from waiting_since at time zone 'UTC')
  else extract(epoch from coalesce(last_message_at,created_at) at time zone 'UTC') end)::float8) desc,id desc);
