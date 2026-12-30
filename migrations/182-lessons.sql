-- Which lessons somebody finished, and which version of each. Wrong answers and time spent are not kept anywhere.
create table lesson_progress (
  workspace_id uuid not null,
  user_id text not null,
  lesson text not null check (lesson ~ '^[a-z][a-z0-9-]{1,39}$'),
  version smallint not null check (version > 0),
  finished_at timestamptz not null default now(),
  -- How many of its quick questions came back since. Whether the answer was right is not kept.
  recalled smallint not null default 0 check (recalled between 0 and 9),
  primary key (workspace_id,user_id,lesson),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id)
);
-- The lessons that were there when somebody last looked, so a new right or feature can say what came with it.
create table lesson_looks (
  workspace_id uuid not null,
  user_id text not null,
  lessons text[] not null check (cardinality(lessons) <= 400),
  primary key (workspace_id,user_id),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id)
);
-- A lesson that a lead put on somebody's Today.
create table lesson_suggestions (
  workspace_id uuid not null,
  user_id text not null,
  lesson text not null check (lesson ~ '^[a-z][a-z0-9-]{1,39}$'),
  suggested_by text not null,
  suggested_at timestamptz not null default now(),
  primary key (workspace_id,user_id,lesson),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id),
  foreign key (workspace_id,suggested_by) references memberships(workspace_id,user_id)
);

-- Whoever works here already knows the place, so the welcome does not stand in their way.
alter table memberships no force row level security;
insert into lesson_progress (workspace_id,user_id,lesson,version)
  select workspace_id,user_id,'welcome',1 from memberships;
alter table memberships force row level security;

do $$ declare item text; begin
  foreach item in array array['lesson_progress','lesson_looks','lesson_suggestions'] loop
    execute format('alter table %I enable row level security', item);
    execute format('alter table %I force row level security', item);
    execute format('create policy workspace_scope on %I to crm_runtime
      using (workspace_id::text = current_setting(''crm.workspace'',true))', item);
    execute format('grant select,insert,update,delete on %I to crm_runtime', item);
  end loop;
end $$;

-- People who run the service learn the console, which belongs to no business. Each reads and writes their own rows.
create table operator_lessons (
  user_id text not null references "user"(id) on delete cascade,
  lesson text not null check (lesson ~ '^[a-z][a-z0-9-]{1,39}$'),
  version smallint not null check (version > 0),
  finished_at timestamptz not null default now(),
  recalled smallint not null default 0 check (recalled between 0 and 9),
  primary key (user_id,lesson)
);
alter table operator_lessons enable row level security;
alter table operator_lessons force row level security;
create policy own_lessons on operator_lessons to crm_runtime
  using (user_id = current_setting('crm.actor',true) and acting_operator());
grant select,insert,update,delete on operator_lessons to crm_runtime;

select let_eraser_in();
