alter table workspaces add column time_zone text not null default 'UTC';
grant update (time_zone) on workspaces to crm_runtime;
