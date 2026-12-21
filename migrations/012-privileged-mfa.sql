alter table "user" add column "twoFactorEnabled" boolean not null default false;
alter table session add column "mfaVerified" boolean not null default false;
create table "twoFactor" (
  id text primary key,
  "userId" text not null unique references "user"(id) on delete cascade,
  secret text not null,
  "backupCodes" text not null,
  verified boolean not null default true,
  "failedVerificationCount" integer not null default 0,
  "lockedUntil" timestamptz
);
grant select, insert, update, delete on "twoFactor" to crm_identity;
