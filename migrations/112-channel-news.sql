-- The Instagram account behind a Page is proved on its own, so its live check also starts again on its own.
alter table channels add column linked_checks_from timestamptz not null default now();
update channels set linked_checks_from=checks_from;
grant update (linked_checks_from) on channels to crm_runtime;

-- Meta takes a number off this service while its app is set up again on a phone, and says so when it is back.
alter table channels add column phone_off boolean not null default false,
  -- When Meta wrote the last news. Older news that arrives late changes nothing.
  add column phone_news_at timestamptz;
grant update (phone_off,phone_news_at) on channels to crm_runtime;
