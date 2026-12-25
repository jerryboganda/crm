-- TikTok gets a card like every other channel. It stays off until its provider approves a connection.
do $$ declare item record; begin
  for item in select conrelid::regclass::text held,conname from pg_constraint where contype='c'
    and conrelid in ('channels'::regclass,'channel_access'::regclass) and pg_get_constraintdef(oid) like '%telegram%' loop
    execute format('alter table %s drop constraint %I',item.held,item.conname);
  end loop;
end $$;
alter table channels add constraint channels_kind_check
  check (kind in ('whatsapp','instagram','messenger','web','email','telegram','sms','tiktok','test'));
alter table channel_access add constraint channel_access_kind_check
  check (kind in ('whatsapp','instagram','messenger','web','email','telegram','tiktok')),
  -- Why the provider has not said yes, and the day somebody last looked.
  add column reason text check (char_length(reason) between 1 and 500),
  add column checked_on date,
  add check ((reason is null)=(checked_on is null));
grant update (reason,checked_on) on channel_access to crm_runtime;

alter table channels
  -- Whether the number goes on working in the app on a phone. Empty means that nobody has said.
  add column phone_use text check (phone_use in ('stays','moves','unused')),
  -- The Instagram account that writes through this Page.
  add column linked_id text check (linked_id ~ '^\d{5,30}$'),
  add column linked_name text check (char_length(linked_name) between 1 and 100),
  -- When Meta agreed to report adverts and links for this Page to this service.
  add column referrals_at timestamptz,
  add column greeting text check (char_length(greeting) <= 500),
  -- A live check counts from here on. A new account behind the channel, or a person, starts it again.
  add column checks_from timestamptz not null default now();
update channels set checks_from=connected_at;
grant update (phone_use,linked_id,linked_name,referrals_at,greeting,checks_from) on channels to crm_runtime;
create index channels_linked on channels(linked_id) where linked_id is not null and archived_at is null;

-- One step of a live check: what somebody saw, with the message that shows it.
create table channel_checks (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  channel_id uuid not null,
  -- An Instagram account behind a Page is proved on its own. A Messenger test says nothing about it.
  surface text check (surface in ('instagram')),
  step text not null check (step in ('in','text','image','name','phone','failure')),
  worked boolean not null,
  message_id uuid,
  -- The account as the customer saw it, for the step about its name.
  account text check (char_length(account) between 1 and 300),
  note text check (char_length(note) between 1 and 500),
  checked_by text not null,
  checked_at timestamptz not null default now(),
  primary key (workspace_id,id),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id),
  foreign key (workspace_id,message_id) references messages(workspace_id,id),
  foreign key (workspace_id,checked_by) references memberships(workspace_id,user_id),
  check (not worked or step='name' or message_id is not null)
);
create index channel_checks_channel on channel_checks(workspace_id,channel_id,checked_at desc);

-- Who agreed that a number may leave the app on its phone. It is written before the number is touched.
create table number_moves (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  channel_id uuid,
  phone text check (phone ~ '^\+\d{7,15}$'),
  approver text not null check (char_length(approver) between 1 and 100),
  recorded_by text not null,
  recorded_at timestamptz not null default now(),
  primary key (workspace_id,id),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id),
  foreign key (workspace_id,recorded_by) references memberships(workspace_id,user_id)
);

do $$ declare item text; begin
  foreach item in array array['channel_checks','number_moves'] loop
    execute format('alter table %I enable row level security',item);
    execute format('alter table %I force row level security',item);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',item);
    execute format('grant select,insert on %I to crm_runtime',item);
  end loop;
end $$;
grant update (channel_id,phone) on number_moves to crm_runtime;

select let_eraser_in();
