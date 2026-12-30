-- A Microsoft 365 mailbox, the own one of whoever signs in or a shared one, read and written through Microsoft Graph.
-- The message server holds its chats as it does for every other line, and the app carries the letters both ways.
create table mail_accounts (
  workspace_id uuid not null,
  id uuid not null,
  -- Empty until the sign-in at Microsoft has come back.
  channel_id uuid,
  name text not null check (char_length(name) between 1 and 80),
  mailbox text not null check (char_length(mailbox) between 3 and 254),
  tenant text not null check (char_length(tenant) between 3 and 100),
  client_id uuid not null,
  -- The three keys are sealed. Nobody who reads the database can use them.
  client_secret text not null,
  refresh_token text,
  verifier text,
  -- Where reading goes on.
  delta text,
  since timestamptz not null default now(),
  -- Set when Microsoft stops letting the app in. A person has to sign in again.
  problem text check (problem in ('signIn', 'access')),
  state_digest text unique,
  state_until timestamptz,
  asked_by text,
  asked_from text,
  primary key (workspace_id, id),
  foreign key (workspace_id, channel_id) references channels (workspace_id, id)
);
create unique index mail_accounts_channel on mail_accounts (workspace_id, channel_id) where channel_id is not null;

-- Which chat a conversation at Microsoft belongs to, and the newest letter in it, which a reply answers.
create table mail_threads (
  workspace_id uuid not null,
  account_id uuid not null,
  thread text not null,
  chat bigint not null,
  latest text,
  primary key (workspace_id, account_id, thread),
  foreign key (workspace_id, account_id) references mail_accounts (workspace_id, id) on delete cascade
);
create index mail_threads_chat on mail_threads (workspace_id, account_id, chat);

-- Letters already brought in, so that reading again adds nothing twice.
create table mail_seen (
  workspace_id uuid not null,
  account_id uuid not null,
  letter text not null,
  primary key (workspace_id, account_id, letter),
  foreign key (workspace_id, account_id) references mail_accounts (workspace_id, id) on delete cascade
);

do $$ declare item text; begin
  foreach item in array array['mail_accounts', 'mail_threads', 'mail_seen'] loop
    execute format('alter table %I enable row level security', item);
    execute format('alter table %I force row level security', item);
    execute format('create policy workspace_scope on %I to crm_runtime
      using (workspace_id::text = current_setting(''crm.workspace'',true))', item);
    execute format('grant select,insert,update,delete on %I to crm_runtime', item);
  end loop;
end $$;
select let_eraser_in();

-- The letter as Microsoft holds it before it leaves, so a second try sends the same one and never a second one.
alter table messages add column mail_draft text;
grant update (mail_draft, source_id) on messages to crm_runtime;

-- Which mailboxes to read. Ids only, because no query sees every business.
grant select (workspace_id, id, channel_id, problem) on mail_accounts to crm_schedule_reader;
create policy dispatch_read on mail_accounts for select to crm_schedule_reader using (true);
create function mail_accounts_due() returns table (workspace_id uuid, id uuid)
  language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
    select a.workspace_id, a.id from public.mail_accounts a where a.channel_id is not null and a.problem is null
  $$;
alter function mail_accounts_due() owner to crm_schedule_reader;
revoke execute on function mail_accounts_due() from public;
grant execute on function mail_accounts_due() to crm_runtime;
