alter table contacts
  add column profession text check (char_length(profession) between 1 and 140),
  add column country text check (country ~ '^[A-Z]{2}$'),
  add column language text check (language ~ '^[a-z]{2,3}$'),
  add column interests text[] not null default '{}' check (cardinality(interests) <= 20),
  add column labels text[] not null default '{}' check (cardinality(labels) <= 20),
  add column updated_at timestamptz not null default now();
grant delete on contact_identities to crm_runtime;
