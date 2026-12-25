-- Comments under the posts and adverts of a Page and its Instagram account. They stand beside the chats on purpose: a
-- comment opens no reply window, and nothing that writes to customers may take one for a message.
create table comment_access (
  workspace_id uuid not null,
  channel_id uuid not null,
  -- The Page's own key at Meta, sealed. The message server holds another one for messages.
  secret text not null,
  -- What the person who signed in allowed. Null when Meta did not say.
  granted text[],
  -- Whether Meta agreed to report comments on the Page.
  followed boolean not null default false,
  failure text check (failure in ('token')),
  opened_at timestamptz not null default now(),
  primary key (workspace_id,channel_id),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id)
);

create table comment_posts (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  channel_id uuid not null,
  platform text not null check (platform in ('facebook','instagram')),
  external_id text not null check (char_length(external_id) between 1 and 100),
  placement text not null default 'post' check (placement in ('post','ad')),
  ad_id text check (ad_id ~ '^\d{1,40}$'),
  excerpt text check (char_length(excerpt)<=300),
  url text check (url like 'https://%' and char_length(url)<=2000),
  looked_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (workspace_id,id),
  unique (workspace_id,channel_id,platform,external_id),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id)
);

-- One person's comment with everything written under it. A member of staff takes the whole of it.
create table comment_threads (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  post_id uuid not null,
  root text not null check (char_length(root) between 1 and 100),
  assignee text,
  team_id uuid,
  -- Somebody answered or took it, so nothing answers by itself any more.
  by_hand_at timestamptz,
  -- Somebody said that nothing more is needed.
  done_at timestamptz,
  -- Since when a comment has had no answer.
  waiting_since timestamptz,
  last_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id,id),
  unique (workspace_id,post_id,root),
  foreign key (workspace_id,post_id) references comment_posts(workspace_id,id),
  foreign key (workspace_id,assignee) references memberships(workspace_id,user_id),
  foreign key (workspace_id,team_id) references teams(workspace_id,id)
);
create index comment_threads_recent on comment_threads(workspace_id,last_at desc,id desc);
create index comment_threads_waiting on comment_threads(workspace_id,waiting_since,id) where waiting_since is not null;

create table comments (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  thread_id uuid not null,
  channel_id uuid not null,
  external_id text not null check (char_length(external_id) between 1 and 100),
  author_ref text check (char_length(author_ref)<=100),
  author_name text check (char_length(author_name)<=200),
  text text not null default '' check (char_length(text)<=10000),
  -- Written by the Page or the Instagram account itself.
  own boolean not null default false,
  hidden boolean not null default false,
  -- When it was deleted at Meta or erased here. The row stays, so a late copy cannot bring the words back.
  gone_at timestamptz,
  written_at timestamptz not null,
  changed_at timestamptz not null,
  received_at timestamptz not null default now(),
  primary key (workspace_id,id),
  unique (workspace_id,channel_id,external_id),
  check (gone_at is null or (text='' and author_ref is null and author_name is null)),
  foreign key (workspace_id,thread_id) references comment_threads(workspace_id,id),
  foreign key (workspace_id,channel_id) references channels(workspace_id,id)
);
create index comments_thread on comments(workspace_id,thread_id,written_at,id);
create index comments_author on comments(workspace_id,author_ref) where author_ref is not null;

-- A text that a manager approved for one topic. It may go out by itself, and nothing else may.
create table comment_topics (
  workspace_id uuid not null references workspaces(id),
  id uuid not null default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  words text[] not null check (cardinality(words) between 1 and 30),
  platform text check (platform in ('facebook','instagram')),
  placement text check (placement in ('post','ad')),
  text_en text check (char_length(text_en) between 1 and 1000),
  text_ar text check (char_length(text_ar) between 1 and 1000),
  -- The product whose present price may stand in the text.
  product_id uuid,
  created_by text not null,
  approved_by text,
  approved_at timestamptz,
  archived_at timestamptz,
  changed_at timestamptz not null default now(),
  primary key (workspace_id,id),
  check (text_en is not null or text_ar is not null),
  check ((approved_by is null)=(approved_at is null)),
  foreign key (workspace_id,product_id) references products(workspace_id,id),
  foreign key (workspace_id,created_by) references memberships(workspace_id,user_id),
  foreign key (workspace_id,approved_by) references memberships(workspace_id,user_id)
);

-- Everything this service does at Meta about a comment. The row is written before Meta is asked.
create table comment_actions (
  workspace_id uuid not null,
  id uuid not null,
  comment_id uuid not null,
  kind text not null check (kind in ('reply','private','hide','unhide','delete')),
  text text not null default '' check (char_length(text)<=2000),
  actor text,
  topic_id uuid,
  state text not null default 'queued' check (state in ('queued','sending','sent','failed','unsure')),
  failure text check (char_length(failure)<=60),
  external_id text check (char_length(external_id)<=200),
  attempted_at timestamptz,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  primary key (workspace_id,id),
  -- A person or a topic is behind every one.
  check ((actor is null)=(topic_id is not null)),
  foreign key (workspace_id,comment_id) references comments(workspace_id,id),
  foreign key (workspace_id,actor) references memberships(workspace_id,user_id),
  foreign key (workspace_id,topic_id) references comment_topics(workspace_id,id)
);
create index comment_actions_of on comment_actions(workspace_id,comment_id,created_at);
-- An event that comes twice, or two workers at once, still give one automatic answer.
create unique index comment_actions_automatic on comment_actions(workspace_id,comment_id) where actor is null;
-- Meta allows one private reply for each comment.
create unique index comment_actions_private on comment_actions(workspace_id,comment_id) where kind='private' and state<>'failed';
create unique index comment_actions_moderating on comment_actions(workspace_id,comment_id)
  where kind in ('hide','unhide','delete') and state in ('queued','sending');

do $$ declare item text; begin
  foreach item in array array['comment_access','comment_posts','comment_threads','comments','comment_topics','comment_actions'] loop
    execute format('alter table %I enable row level security',item);
    execute format('alter table %I force row level security',item);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',item);
    execute format('grant select,insert,update on %I to crm_runtime',item);
  end loop;
end $$;
grant delete on comment_access to crm_runtime;

-- While a business is closing, nothing may leave it.
create trigger open_only before insert on comment_actions for each row execute function open_business_only();
create trigger open_only before insert on comment_access for each row execute function open_business_only();

-- The key goes with the channel, whoever ended it and wherever.
create function drop_comment_access() returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  delete from comment_access where workspace_id=new.workspace_id and channel_id=new.id;
  return null;
end $$;
create trigger comment_access_ends after update of archived_at on channels for each row
  when (new.archived_at is not null and old.archived_at is null) execute function drop_comment_access();

create trigger live_comment after insert or update on comment_threads for each row execute function announce_change('sale');
create trigger live_comment after update on comments for each row execute function announce_change('sale');
create trigger live_comment after insert or update of state on comment_actions for each row
  execute function announce_change('sale');

-- A draft answers a chat or a comment.
alter table ai_drafts alter column conversation_id drop not null;
alter table ai_drafts add column comment_id uuid;
alter table ai_drafts add column comment_action_id uuid;
alter table ai_drafts add foreign key (workspace_id,comment_id) references comments(workspace_id,id);
alter table ai_drafts add foreign key (workspace_id,comment_action_id) references comment_actions(workspace_id,id);
alter table ai_drafts add check ((conversation_id is null)<>(comment_id is null));
do $$ declare old text; begin
  select conname into strict old from pg_constraint where conrelid='ai_drafts'::regclass and contype='c'
    and pg_get_constraintdef(oid) like '%used%message_id IS NOT NULL%';
  execute format('alter table ai_drafts drop constraint %I',old);
end $$;
alter table ai_drafts add check ((state='used')=(message_id is not null or comment_action_id is not null));
create index ai_drafts_comment on ai_drafts(workspace_id,comment_id) where comment_id is not null;
grant update (comment_action_id,text,question,help) on ai_drafts to crm_runtime;

-- Takes out the words of these comments, of what was written back to them, and who wrote them.
create function forget_comments(home uuid,which uuid[]) returns void language plpgsql set search_path=pg_catalog,public,pg_temp as $$
begin
  update ai_drafts set text='',question=null,help=coalesce(help,'commentGone') where workspace_id=home and comment_id=any(which);
  update comment_actions set text='',state=case when state in ('queued','sending') then 'failed' else state end,
    failure=case when state in ('queued','sending') then 'commentGone' else failure end,settled_at=coalesce(settled_at,now())
    where workspace_id=home and comment_id=any(which);
  update comments set text='',author_ref=null,author_name=null,gone_at=coalesce(gone_at,now())
    where workspace_id=home and id=any(which);
end $$;

select let_eraser_in();
