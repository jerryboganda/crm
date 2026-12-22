create table request_limits (
  key text primary key check (char_length(key) <= 200),
  count integer not null,
  resets_at timestamptz not null
);
create index request_limits_expiry on request_limits(resets_at);
grant select,insert,update,delete on request_limits to crm_runtime;

create index tenant_audit_recent on tenant_audit(workspace_id,occurred_at desc);
