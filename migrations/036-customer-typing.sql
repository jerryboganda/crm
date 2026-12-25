-- The website chat reports when its visitor is typing. No other channel does.
alter table conversations add column customer_typing_until timestamptz;
create trigger live_typing after update of customer_typing_until on conversations for each row
  when (coalesce(old.customer_typing_until>now(),false)<>coalesce(new.customer_typing_until>now(),false))
  execute function announce_change('presence','id');

-- A business connected earlier never asked the message server for these reports. The wait lets the new app start first.
-- A non-superuser owner is also subject to forced row security, which would hide every row from this.
alter table jobs no force row level security;
alter table integrations no force row level security;
alter table chatwoot_provisioning no force row level security;
insert into jobs (workspace_id,kind,subject,run_at)
  select i.workspace_id,'chatwoot.provision',i.workspace_id::text,now()+interval '10 minutes' from integrations i
    join chatwoot_provisioning p on p.workspace_id=i.workspace_id and p.account_id::text=i.external_id
  where i.kind='chatwoot' and i.status='active'
  -- An attempt that was given up long ago still has its row, and would keep this one from ever being made.
  on conflict (workspace_id,kind,subject) do update
    set run_at=excluded.run_at,attempts=0,failed_at=null,last_error=null,id=gen_random_uuid();
alter table jobs force row level security;
alter table integrations force row level security;
alter table chatwoot_provisioning force row level security;
