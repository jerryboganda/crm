-- How a business gives out chats. One that is here already keeps what it had: to whoever has the least to do, and no
-- hand-over when somebody goes away, until an admin turns that on.
alter table workspaces
  add column share_by text not null default 'capacity' check (share_by in ('turn','capacity')),
  -- Open chats for each person before the next one goes to somebody else.
  add column chat_limit integer not null default 50 check (chat_limit between 1 and 500),
  -- Working minutes a waiting chat stays with somebody who is away. Empty means that it stays.
  add column away_minutes integer check (away_minutes between 1 and 1440);
grant update (share_by,chat_limit,away_minutes) on workspaces to crm_runtime;
alter table memberships
  -- Empty means the limit of the business.
  add column chat_limit integer check (chat_limit between 1 and 500),
  -- The last sign of a screen that is open behind another window, where seen_at stands still.
  add column screen_at timestamptz;

-- What customers write about, in the words of the business. Not a topic of the agent, which holds its instructions.
create table subjects (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  primary key (workspace_id,id)
);
create unique index subjects_name on subjects(workspace_id,lower(name));

-- Who handles which. Somebody without a row takes any subject.
create table member_subjects (
  workspace_id uuid not null,
  user_id text not null,
  subject_id uuid not null,
  primary key (workspace_id,user_id,subject_id),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id),
  foreign key (workspace_id,subject_id) references subjects(workspace_id,id)
);
create index member_subjects_subject on member_subjects(workspace_id,subject_id);

-- What says that a chat is about a subject: the channel it came in on, a label of the customer or an item.
create table subject_pointers (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  subject_id uuid not null,
  channel_id uuid,
  label_id uuid,
  product_id uuid,
  primary key (workspace_id,id),
  unique (workspace_id,channel_id),
  unique (workspace_id,label_id),
  unique (workspace_id,product_id),
  foreign key (workspace_id,subject_id) references subjects(workspace_id,id),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id),
  foreign key (workspace_id,label_id) references labels(workspace_id,id),
  foreign key (workspace_id,product_id) references products(workspace_id,id),
  check (num_nonnulls(channel_id,label_id,product_id)=1)
);
create index subject_pointers_subject on subject_pointers(workspace_id,subject_id);

do $$ declare item text; begin
  foreach item in array array['subjects','member_subjects','subject_pointers'] loop
    execute format('alter table %I enable row level security',item);
    execute format('alter table %I force row level security',item);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',item);
    execute format('grant select,insert,delete on %I to crm_runtime',item);
  end loop;
end $$;
grant update (name) on subjects to crm_runtime;

-- The app may now take a waiting chat from somebody who is away.
alter table conversation_transfers drop constraint conversation_transfers_cause_check;
alter table conversation_transfers add constraint conversation_transfers_cause_check check (cause in
  ('taken','replied','taken_over','assigned','handed_over','returned','routed','overdue','staff_left','topic','team','carried_over','holder_away'));
-- Whose turn it is: whoever was given a chat longest ago.
create index conversation_transfers_turn on conversation_transfers(workspace_id,to_user,at desc)
  where cause in ('routed','overdue','holder_away');
create index conversations_held on conversations(workspace_id,assignee) where assignee is not null;

-- Businesses where a customer waits in the shared queue, or has waited with one person longer than the business allows
-- somebody who is away. The app then looks inside that business alone.
create function sharing_due() returns table (workspace_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select w.id from public.workspaces w where exists (select 1 from public.conversations c
      where c.workspace_id=w.id and c.waiting_since is not null and case when c.assignee is null then w.auto_assign
        else c.waiting_since<=now()-make_interval(mins=>w.away_minutes) end)
  $$;
grant select (auto_assign,away_minutes) on workspaces to crm_operator_reader;
grant select (assignee,waiting_since) on conversations to crm_operator_reader;
alter function sharing_due() owner to crm_operator_reader;
revoke execute on function sharing_due() from public;
grant execute on function sharing_due() to crm_runtime;

select let_eraser_in();
