-- Whether a business uses shifts, and its limits. Off until the owner turns it on, because with shifts new chats go
-- only to people who have started one, and nobody has on the day this arrives.
alter table workspaces add column attendance_policy jsonb not null
  default '{"shifts":false,"idleMinutes":5,"silenceMinutes":3,"longestHours":14}'
  check (attendance_policy ?& array['shifts','idleMinutes','silenceMinutes','longestHours']);
grant update (attendance_policy) on workspaces to crm_runtime;

create table shifts (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  user_id text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  -- Finished breaks in order, as {from, until}. The one that still runs stands in on_break_since.
  breaks jsonb not null default '[]' check (jsonb_typeof(breaks)='array'),
  on_break_since timestamptz,
  -- Left open for too long. Nobody knows when it ended, so the end stays empty until a correction is approved.
  flagged_at timestamptz,
  -- The last sign of life from any of this person's screens, and since when there has been none.
  connected_until timestamptz not null default now(),
  disconnected_since timestamptz,
  primary key (workspace_id,id),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id),
  check (ended_at>=started_at),
  check (ended_at is null or on_break_since is null)
);
-- One open shift for each person, however many devices they use. A forgotten one does not block the next day.
create unique index shifts_open on shifts(workspace_id,user_id) where ended_at is null and flagged_at is null;
create index shifts_of_person on shifts(workspace_id,user_id,started_at desc);

-- What happened, as it happened. Rows are only ever added. No address, device or place is kept.
create table attendance_events (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  user_id text not null,
  shift_id uuid,
  kind text not null check (kind in ('signed_in','signed_out','shift_started','shift_ended','shift_flagged',
    'break_started','break_ended','busy','available','disconnected','connected')),
  at timestamptz not null default now(),
  -- A lost connection is noticed later than it happened. This also keeps events of the same moment in order.
  written_at timestamptz not null default clock_timestamp(),
  -- A fingerprint of the sign-in, so one is written once, however often its screen loads.
  sign_in uuid,
  primary key (workspace_id,id),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id),
  foreign key (workspace_id,shift_id) references shifts(workspace_id,id)
);
create unique index attendance_events_sign_in on attendance_events(workspace_id,sign_in,kind) where sign_in is not null;
create index attendance_events_person on attendance_events(workspace_id,user_id,at desc);
create index attendance_events_shift on attendance_events(workspace_id,shift_id) where shift_id is not null;

-- When somebody used the app during a shift: from and until, never what they did.
create table activity_spans (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  shift_id uuid not null,
  from_at timestamptz not null,
  until_at timestamptz not null default now(),
  primary key (workspace_id,id),
  foreign key (workspace_id,shift_id) references shifts(workspace_id,id),
  check (until_at>=from_at)
);
create index activity_spans_shift on activity_spans(workspace_id,shift_id,until_at desc);

create table attendance_corrections (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  shift_id uuid not null,
  requested_by text not null,
  requested_at timestamptz not null default now(),
  reason text not null check (char_length(reason) between 1 and 500),
  -- The times of the shift when it was asked for, and the ones asked for: {startedAt, endedAt, breaks}.
  before jsonb not null,
  after jsonb not null,
  state text not null default 'waiting' check (state in ('waiting','approved','refused')),
  decided_by text,
  decided_at timestamptz,
  decision_reason text check (char_length(decision_reason) between 1 and 500),
  primary key (workspace_id,id),
  foreign key (workspace_id,shift_id) references shifts(workspace_id,id),
  foreign key (workspace_id,requested_by) references memberships(workspace_id,user_id),
  foreign key (workspace_id,decided_by) references memberships(workspace_id,user_id),
  check ((state='waiting')=(decided_at is null) and (decided_at is null)=(decided_by is null)
    and (decided_at is null)=(decision_reason is null))
);
create unique index attendance_corrections_waiting on attendance_corrections(workspace_id,shift_id) where state='waiting';
create index attendance_corrections_shift on attendance_corrections(workspace_id,shift_id);

-- What a report said when it was made, with the settings of that moment. Later changes add a row and touch none.
create table report_snapshots (
  workspace_id uuid not null,
  id uuid not null default gen_random_uuid(),
  kind text not null check (kind in ('shift','day')),
  -- Empty for a report about the whole business.
  user_id text,
  shift_id uuid,
  -- The approved correction that made this row stand beside the first one.
  correction_id uuid,
  -- The day in the business's own time zone. A shift belongs to the day it started.
  local_day date not null,
  time_zone text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  config jsonb not null,
  rows jsonb not null,
  totals jsonb not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id,id),
  foreign key (workspace_id) references workspaces(id),
  foreign key (workspace_id,user_id) references memberships(workspace_id,user_id),
  foreign key (workspace_id,shift_id) references shifts(workspace_id,id),
  foreign key (workspace_id,correction_id) references attendance_corrections(workspace_id,id),
  check (ends_at>=starts_at),
  check ((kind='shift')=(shift_id is not null) and (shift_id is null or user_id is not null)
    and (correction_id is null or shift_id is not null))
);
create unique index report_snapshots_shift on report_snapshots(workspace_id,shift_id) where correction_id is null;
create unique index report_snapshots_correction on report_snapshots(workspace_id,correction_id);
create index report_snapshots_day on report_snapshots(workspace_id,kind,local_day);

do $$ declare item text; begin
  foreach item in array array['shifts','attendance_events','activity_spans','attendance_corrections','report_snapshots'] loop
    execute format('alter table %I enable row level security',item);
    execute format('alter table %I force row level security',item);
    execute format('create policy workspace_scope on %I to crm_runtime using (workspace_id::text=current_setting(''crm.workspace'',true))
      with check (workspace_id::text=current_setting(''crm.workspace'',true))',item);
    execute format('grant select,insert on %I to crm_runtime',item);
  end loop;
end $$;
-- The log and the reports get no right to change or delete, so nobody can rewrite them through the app.
grant update (started_at,ended_at,breaks,on_break_since,flagged_at,connected_until,disconnected_since) on shifts to crm_runtime;
grant update (until_at) on activity_spans to crm_runtime;
grant update (state,decided_by,decided_at,decision_reason) on attendance_corrections to crm_runtime;

-- Businesses where an open shift has run too long, or where somebody on a shift went silent and the log does not say so.
create function attendance_due() returns table (workspace_id uuid)
  language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
    select distinct s.workspace_id from public.shifts s join public.workspaces w on w.id=s.workspace_id
    where s.ended_at is null and s.flagged_at is null
      and (s.started_at<=now()-make_interval(hours=>(w.attendance_policy->>'longestHours')::int)
        or (s.disconnected_since is null
          and s.connected_until<now()-make_interval(mins=>(w.attendance_policy->>'silenceMinutes')::int)))
  $$;
create policy operator_read on shifts for select to crm_operator_reader using (true);
grant select (workspace_id,started_at,ended_at,flagged_at,connected_until,disconnected_since) on shifts to crm_operator_reader;
grant select (attendance_policy) on workspaces to crm_operator_reader;
alter function attendance_due() owner to crm_operator_reader;
revoke execute on function attendance_due() from public;
grant execute on function attendance_due() to crm_runtime;

select let_eraser_in();
