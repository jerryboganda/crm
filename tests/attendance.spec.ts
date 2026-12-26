import { expect, test } from '@playwright/test';
import { act, shop } from './commerce';
import { liveShops } from './live-shop';
import { asOwner, person, takesTurns, type User } from './people';
import {
  beat,
  noteSignOut,
  readAttendance,
  readTeamAttendance,
  signOfLife,
  watchShifts,
  type AttendancePolicy,
} from '../src/attendance';
import { scoped } from '../src/db';
import { actions, readWorkspace } from '../src/workspace';

takesTurns(test);
const live = liveShops(test);

const denied = { status: 403, code: 'denied' };
const usual: AttendancePolicy = { shifts: true, idleMinutes: 5, silenceMinutes: 3, longestHours: 14 };
const useShifts = (owner: User, id: string, policy: Partial<AttendancePolicy> = {}) =>
  act(owner, id, { action: 'attendance-policy', policy: { ...usual, ...policy } });
const press = (
  user: User,
  id: string,
  ...taps: ('start-shift' | 'start-break' | 'end-break' | 'end-shift')[]
) =>
  taps.reduce(
    (before, action) => before.then(() => act(user, id, { action })),
    Promise.resolve<{ id: string }>({ id: '' }),
  );
const own = async (user: User, id: string) => (await readAttendance(user.id, id, {})).rows;
const latest = async (user: User, id: string) => (await own(user, id))[0].shifts.at(-1)!;

/** Moves everything that was recorded about this person back, as if they had pressed it that much earlier. */
async function later(id: string, user: User, minutes: number, { silent = false } = {}) {
  const back = `make_interval(mins=>${minutes})`;
  await asOwner(
    `update shifts set started_at=started_at-${back},ended_at=ended_at-${back},on_break_since=on_break_since-${back},
       flagged_at=flagged_at-${back},disconnected_since=disconnected_since-${back},
       connected_until=case when $3::boolean or ended_at is not null then connected_until-${back} else now() end,
       breaks=(select coalesce(jsonb_agg(jsonb_build_object('from',(b->>'from')::timestamptz-${back},
         'until',(b->>'until')::timestamptz-${back})),'[]') from jsonb_array_elements(breaks) b)
     where workspace_id=$1 and user_id=$2`,
    [id, user.id, silent],
  );
  await asOwner(`update attendance_events set at=at-${back} where workspace_id=$1 and user_id=$2`, [
    id,
    user.id,
  ]);
  await asOwner(
    `update activity_spans set from_at=from_at-${back},until_at=until_at-${back} where shift_id in
       (select id from shifts where workspace_id=$1 and user_id=$2)`,
    [id, user.id],
  );
}
/** Seconds go by while a test runs, so lengths are compared in whole minutes. */
const inMinutes = (seconds: number) => Math.round(seconds / 60);

/** A zone where it is 20:00 to 21:00 now, so that hours ago is the same day whenever the test runs. */
const evening = () => {
  // No zone is more than 14 hours ahead, so early in the day it is still the evening before, west of there.
  const east = 20 - new Date().getUTCHours();
  const ahead = east > 14 ? east - 24 : east;
  return `Etc/GMT${ahead > 0 ? '-' : '+'}${Math.abs(ahead)}`;
};

/** A shop that uses shifts, with one person on the staff. */
async function business(name: string, policy: Partial<AttendancePolicy> = {}) {
  const [owner, rep] = await Promise.all([person(`${name} owner`), person('Robin Rep')]);
  const at = await shop(owner, name, 'retail');
  await at.join(rep, 'agent');
  await act(owner, at.id, {
    action: 'business',
    name,
    senderName: null,
    locale: 'en',
    currency: 'GBP',
    timeZone: evening(),
  });
  await useShifts(owner, at.id, policy);
  return { ...at, rep };
}

test('PH-S1 · signing in opens the account and starts no shift, and two devices share one', async () => {
  const { id, rep, query } = await business('Two devices');
  const signIn = { id: crypto.randomUUID(), createdAt: new Date(Date.now() - 8 * 60_000) };
  await readWorkspace(rep.id, id, { signIn });
  const open = await readWorkspace(rep.id, id, { signIn });
  expect(open.attendance).toMatchObject({ shift: null, forgotten: null, toDecide: 0 });
  const [day] = await own(rep, id);
  expect(day.shifts).toEqual([]);
  expect(day.events.map(({ kind, at }) => [kind, new Date(at).getTime()])).toEqual([
    ['signed_in', signIn.createdAt.getTime()],
  ]);

  // The phone and the computer press Start shift in the same moment.
  const [one, other] = await Promise.all([press(rep, id, 'start-shift'), press(rep, id, 'start-shift')]);
  expect(one.id).toBe(other.id);
  expect(await press(rep, id, 'start-shift')).toEqual({ id: one.id });
  expect(await query("select 1 from attendance_events where kind='shift_started'")).toHaveLength(1);
  await expect(
    scoped('', id, (tx) =>
      tx.query('insert into shifts (workspace_id,user_id) values ($1,$2)', [id, rep.id]),
    ),
  ).rejects.toThrow(/shifts_open/);
  // A break and its end are shared as well.
  await Promise.all([press(rep, id, 'start-break'), press(rep, id, 'start-break')]);
  expect(await query("select 1 from attendance_events where kind='break_started'")).toHaveLength(1);
  await press(rep, id, 'end-break', 'end-break', 'end-shift');
  expect((await latest(rep, id)).summary.breaks).toHaveLength(1);
  await expect(press(rep, id, 'end-shift')).rejects.toMatchObject({ status: 409, code: 'noShift' });
  await expect(press(rep, id, 'start-break')).rejects.toMatchObject({ code: 'noShift' });
});

test('PH-S1 · shifts are for the staff who answer customers, and end with their access', async () => {
  const { id, owner, rep, join, query } = await business('Who has shifts');
  const books = await person('Bea Books');
  await join(books, 'finance');
  await expect(press(books, id, 'start-shift')).rejects.toMatchObject(denied);
  await expect(readAttendance(books.id, id, {})).rejects.toMatchObject(denied);
  expect((await readWorkspace(books.id, id)).attendance).toBeNull();
  await expect(useShifts(rep, id)).rejects.toMatchObject(denied);

  await press(rep, id, 'start-shift', 'start-break');
  await later(id, rep, 60);
  await act(owner, id, { action: 'revoke', member: rep.id });
  const [left] = await query<{ ended: boolean; breaks: object[] }>(
    'select ended_at is not null ended,breaks from shifts',
  );
  expect(left).toMatchObject({ ended: true, breaks: [{ from: expect.any(String) }] });
  expect(await query('select 1 from report_snapshots')).toHaveLength(1);
});

test('PH-S2 · no tap carries a time, and the day is the business’s own', async () => {
  for (const action of ['start-shift', 'start-break', 'end-break', 'end-shift'])
    expect(actions.safeParse({ action, at: '2026-03-04T09:00:00Z' }).success, action).toBe(false);
  const { id, owner, rep } = await business('Far east');
  await act(owner, id, {
    action: 'business',
    name: 'Far east',
    senderName: null,
    locale: 'en',
    currency: 'GBP',
    timeZone: 'Pacific/Kiritimati',
  });
  await press(rep, id, 'start-shift', 'end-shift');
  const { rows } = (await asOwner('select started_at,ended_at from shifts where workspace_id=$1', [id])) as {
    rows: { started_at: Date }[];
  };
  expect(Math.abs(Date.now() - rows[0].started_at.getTime())).toBeLessThan(10_000);
  // Eleven at night in London on 4 March is one in the afternoon of the 5th there.
  await asOwner(
    `update shifts set started_at='2026-03-04T23:00:00Z',ended_at='2026-03-05T07:00:00Z',connected_until='2026-03-05T07:00:00Z'
     where workspace_id=$1`,
    [id],
  );
  const [day] = await own(rep, id);
  expect(day.day).toBe('2026-03-05');
  expect(day.shifts[0].summary.netSeconds).toBe(8 * 3600);
  // What happened after midnight stays with the shift it belongs to.
  expect(day.events.map(({ kind }) => kind)).toEqual(['shift_started', 'shift_ended']);
});

test('PH-S3 · 08:52 signed in, 09:00 started, 13:00 to 13:30 break, 17:00 ended: 7 h 30 min', async () => {
  const { id, rep } = await business('The example');
  await readWorkspace(rep.id, id, { signIn: { id: crypto.randomUUID(), createdAt: new Date() } });
  await later(id, rep, 8);
  await press(rep, id, 'start-shift');
  await later(id, rep, 240);
  await press(rep, id, 'start-break');
  await later(id, rep, 30);
  await press(rep, id, 'end-break');
  await later(id, rep, 210);
  await press(rep, id, 'end-shift');
  const [day] = await own(rep, id);
  const [{ summary, reports }] = day.shifts;
  expect(inMinutes(summary.grossSeconds)).toBe(8 * 60);
  expect(inMinutes(summary.breakSeconds)).toBe(30);
  expect(inMinutes(summary.netSeconds)).toBe(7 * 60 + 30);
  expect(summary.disconnected).toEqual([]);
  expect(inMinutes(reports[0].totals.netSeconds)).toBe(7 * 60 + 30);
  expect(day.events.map(({ kind }) => kind)).toEqual([
    'signed_in',
    'shift_started',
    'break_started',
    'break_ended',
    'shift_ended',
  ]);
});

test('PH-S3 · the log keeps every change in order, and the app cannot rewrite it', async () => {
  const { id, rep, query } = await business('A full log');
  const session = { id: crypto.randomUUID(), createdAt: new Date() };
  await readWorkspace(rep.id, id, { signIn: session });
  await press(rep, id, 'start-shift');
  for (const away of [true, true, false]) await act(rep, id, { action: 'away', away });
  await press(rep, id, 'start-break', 'end-break');
  await act(rep, id, { action: 'away', away: true });
  await press(rep, id, 'end-shift');
  // A new shift starts as available, or a busy evening would keep every chat of the next morning away.
  await press(rep, id, 'start-shift', 'end-shift');
  await noteSignOut(rep.id, session);
  await noteSignOut(rep.id, session);
  expect((await own(rep, id))[0].events.map(({ kind }) => kind)).toEqual([
    'signed_in',
    'shift_started',
    'busy',
    'available',
    'break_started',
    'break_ended',
    'busy',
    'shift_ended',
    'shift_started',
    'available',
    'shift_ended',
    'signed_out',
  ]);
  for (const change of ["update attendance_events set kind='busy'", 'delete from attendance_events'])
    await expect(query(change)).rejects.toThrow(/permission denied/);
  // No address, device or place is kept, and no words.
  const columns = await query<{ name: string }>(
    `select column_name name from information_schema.columns where table_schema='public'
       and table_name in ('attendance_events','activity_spans')`,
  );
  expect([...new Set(columns.map(({ name }) => name))].sort()).toEqual(
    [
      'workspace_id',
      'id',
      'user_id',
      'shift_id',
      'kind',
      'at',
      'written_at',
      'sign_in',
      'from_at',
      'until_at',
    ].sort(),
  );
});

test('PH-S3 · somebody who signed in days ago signs out, and the log says so', async () => {
  const { id, rep, query } = await business('Stayed signed in');
  const old = { id: crypto.randomUUID(), createdAt: new Date(Date.now() - 3 * 86_400_000) };
  const kinds = async () =>
    (await query<{ kind: string }>('select kind from attendance_events order by at,written_at')).map(
      ({ kind }) => kind,
    );
  await readWorkspace(rep.id, id, { signIn: old });
  // Nothing was ever recorded here in the time of that sign-in, so neither is its end.
  await noteSignOut(rep.id, old);
  expect(await kinds()).toEqual([]);
  await press(rep, id, 'start-shift');
  // A sign-in of today that never opened this business leaves no trace either.
  await noteSignOut(rep.id, { id: crypto.randomUUID(), createdAt: new Date() });
  await noteSignOut(rep.id, old);
  await noteSignOut(rep.id, old);
  expect(await kinds()).toEqual(['shift_started', 'signed_out']);
});

test('PH-S3 · a lost connection is noticed, listed apart and not taken off', async () => {
  const { id, rep } = await business('Weak line');
  await press(rep, id, 'start-shift');
  await later(id, rep, 60);
  // The screen goes silent for twenty minutes. After three the log says so, and only once.
  await later(id, rep, 20, { silent: true });
  await watchShifts(Date.now() + 60_000);
  await watchShifts(Date.now() + 120_000);
  expect((await readTeamAttendance((await at(id)).owner, id, {})).people).toContainEqual(
    expect.objectContaining({ user_id: rep.id, state: 'disconnected' }),
  );
  await beat(rep.id, id, { input: false });
  await later(id, rep, 10);
  await press(rep, id, 'end-shift');
  const [day] = await own(rep, id);
  expect(day.events.map(({ kind }) => kind)).toEqual([
    'shift_started',
    'disconnected',
    'connected',
    'shift_ended',
  ]);
  const { summary, reports } = day.shifts[0];
  expect(summary.disconnected).toHaveLength(1);
  expect(inMinutes(summary.disconnectedSeconds)).toBe(20);
  expect(inMinutes(summary.netSeconds)).toBe(90);
  expect(reports[0].totals).toMatchObject({ disconnectedSeconds: summary.disconnectedSeconds });
});
const at = async (id: string) =>
  (
    (await asOwner("select user_id owner from memberships where workspace_id=$1 and role='owner'", [id])) as {
      rows: { owner: string }[];
    }
  ).rows[0];

test('PH-S3 · new chats skip people who are off shift or on a break, only where shifts are used', async () => {
  const at = await live.shop('Shift shop');
  const [first, second] = [await live.colleague(at, 'First Rep'), await live.colleague(at, 'Second Rep')];
  for (const rep of [first, second]) await readWorkspace(rep.id, at.workspace);
  const arrive = async (text: string) => {
    const contact = { id: Math.floor(Math.random() * 1e9), name: text, phone_number: undefined };
    const { chat, event } = await at.says(text, {}, contact as never);
    await at.deliver(event);
    return chat.id as number;
  };
  const holder = async (chat: number) =>
    (
      await live.query<{ assignee: string | null }>(
        at.workspace,
        'select assignee from conversations where external_id=$1',
        [chat],
      )
    )[0].assignee;
  // Nobody has a shift, and nobody needs one yet.
  expect([first.id, second.id]).toContain(await holder(await arrive('Before shifts')));

  await useShifts(at.owner, at.workspace);
  const waiting = await arrive('Nobody has started');
  expect(await holder(waiting)).toBeNull();
  await press(first, at.workspace, 'start-shift');
  await live.work();
  expect(await holder(waiting)).toBe(first.id);
  await press(second, at.workspace, 'start-shift', 'start-break');
  for (const text of ['One', 'Two']) expect(await holder(await arrive(text))).toBe(first.id);
  const seen = (await readWorkspace(at.owner.id, at.workspace)).colleagues!;
  expect(seen.map(({ name, here, shift }) => [name, here, shift])).toEqual([
    ['First Rep', true, 'on'],
    ['Second Rep', false, 'break'],
    ['Shift shop owner', false, 'off'],
  ]);
  await press(first, at.workspace, 'end-shift');
  const next = await arrive('Everyone is gone');
  expect(await holder(next)).toBeNull();
  await press(second, at.workspace, 'end-break');
  await live.work();
  expect(await holder(next)).toBe(second.id);
  // Without shifts, presence alone decides again.
  await useShifts(at.owner, at.workspace, { shifts: false });
  expect([first.id, second.id]).toContain(await holder(await arrive('After shifts')));
});

test('PH-S4 · use of the app is an estimate of its own, merged over devices, and never kept outside a shift', async () => {
  const { id, owner, rep, query } = await business('Active time');
  await beat(rep.id, id, { input: true });
  expect(await query('select 1 from activity_spans')).toHaveLength(0);
  await press(rep, id, 'start-shift');
  await later(id, rep, 10);
  // Both devices report the same minute.
  await Promise.all([beat(rep.id, id, { input: true }), beat(rep.id, id, { input: true })]);
  await later(id, rep, 1);
  await beat(rep.id, id, { input: true });
  // Four minutes without a touch still count at five, and a hidden tab that only reports adds nothing.
  await later(id, rep, 4);
  await beat(rep.id, id, { input: false });
  await beat(rep.id, id, { input: true });
  await later(id, rep, 30);
  await press(rep, id, 'start-break');
  await beat(rep.id, id, { input: true });
  await later(id, rep, 15);
  await press(rep, id, 'end-break');
  const { summary } = await latest(rep, id);
  expect(inMinutes(summary.netSeconds)).toBe(45);
  // One minute before the first report, one to the second, four to the third, and the minute of the tap for the break.
  expect(inMinutes(summary.activeSeconds)).toBe(7);
  await useShifts(owner, id, { idleMinutes: 1 });
  expect(inMinutes((await latest(rep, id)).summary.activeSeconds)).toBe(4);
  // A report of life says that somebody was there, and has no room for what they did.
  expect(signOfLife.safeParse({ input: true, typed: 'Hello' }).success).toBe(false);
});

test('PH-S8 · a shift left open is flagged, blocks nothing, and is corrected with a reason', async () => {
  const { id, owner, rep, join, query } = await business('Left open', { longestHours: 12 });
  const lead = await person('Lena Lead');
  await join(lead, 'manager');
  await press(rep, id, 'start-shift');
  await expect(
    act(rep, id, {
      action: 'ask-correction',
      shift: (await latest(rep, id)).id,
      startedAt: '2026-03-04T09:00:00Z',
      endedAt: '2026-03-04T17:00:00Z',
      breaks: [],
      reason: 'Too early',
    }),
  ).rejects.toMatchObject({ code: 'shiftOpen' });
  await later(id, rep, 60);
  await later(id, rep, 14 * 60, { silent: true });
  await watchShifts(Date.now() + 200_000);
  expect((await readWorkspace(rep.id, id)).attendance).toMatchObject({
    shift: null,
    forgotten: expect.anything(),
  });
  expect((await readWorkspace(lead.id, id)).attendance).toMatchObject({ leftOpen: 1, toDecide: 0 });
  const [forgotten] = (await own(rep, id)).flatMap(({ shifts }) => shifts);
  expect(forgotten).toMatchObject({ flaggedAt: expect.any(String), reports: [] });
  // No end is invented, and nothing counts after the last sign of life.
  expect(forgotten.summary.endedAt).toBeNull();
  expect(inMinutes(forgotten.summary.grossSeconds)).toBe(60);

  // The next day starts as usual, and an end pressed now belongs to today.
  const today = await press(rep, id, 'start-shift');
  expect(today.id).not.toBe(forgotten.id);

  const start = Date.parse(forgotten.summary.startedAt);
  const after = (minutes: number) => new Date(start + minutes * 60_000).toISOString();
  const wanted = {
    action: 'ask-correction',
    shift: forgotten.id,
    startedAt: forgotten.summary.startedAt,
    endedAt: after(480),
    breaks: [{ from: after(240), until: after(270) }],
    reason: 'I forgot to end it. I left at five.',
  };
  for (const [change, code] of [
    [{ endedAt: after(-10) }, 'shiftTimes'],
    [{ endedAt: new Date(Date.now() + 3_600_000).toISOString() }, 'shiftTimes'],
    [{ breaks: [{ from: after(470), until: after(490) }] }, 'breakTimes'],
    [{ breaks: [wanted.breaks[0], { from: after(260), until: after(280) }] }, 'breakTimes'],
    [{ endedAt: new Date().toISOString() }, 'shiftsOverlap'],
  ] as const)
    await expect(act(rep, id, { ...wanted, ...change }), code).rejects.toMatchObject({ code });
  await expect(act(lead, id, wanted)).rejects.toMatchObject({ status: 404 });
  await act(rep, id, wanted);
  await expect(act(rep, id, wanted)).rejects.toMatchObject({ code: 'correctionWaiting' });
  expect((await readWorkspace(lead.id, id)).attendance).toMatchObject({ leftOpen: 0, toDecide: 1 });

  const [asked] = (await readTeamAttendance(lead.id, id, {})).corrections;
  expect(asked).toMatchObject({
    person: rep.name,
    reason: wanted.reason,
    before: { startedAt: wanted.startedAt, endedAt: null, breaks: [] },
    after: { startedAt: wanted.startedAt, endedAt: wanted.endedAt, breaks: wanted.breaks },
  });
  const decide = (who: User, approve: boolean, reason = 'The door log says the same') =>
    act(who, id, { action: 'decide-correction', correction: asked.id, approve, reason });
  await expect(decide(rep, true)).rejects.toMatchObject(denied);
  expect(
    actions.safeParse({ action: 'decide-correction', correction: asked.id, approve: true }).success,
  ).toBe(false);
  // Two who decide at once: one of them hears that it is settled.
  const answers = await Promise.allSettled([decide(lead, true), decide(owner, false)]);
  expect(answers.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  await expect(decide(owner, true)).rejects.toMatchObject({ code: 'alreadyDecided' });
});

test('PH-S8 · the old and the new times stay, with who asked, who decided and why', async () => {
  const { id, owner, rep, query } = await business('Both values');
  await press(rep, id, 'start-shift');
  await later(id, rep, 300);
  const { id: shift } = await press(rep, id, 'end-shift');
  await later(id, rep, 60);
  const { summary: old } = await latest(rep, id);
  const started = new Date(Date.parse(old.startedAt) - 45 * 60_000).toISOString();
  const ask = (reason: string) =>
    act(rep, id, {
      action: 'ask-correction',
      shift,
      startedAt: started,
      endedAt: old.endedAt,
      breaks: [],
      reason,
    });
  await expect(
    act(rep, id, {
      action: 'ask-correction',
      shift,
      startedAt: old.startedAt,
      endedAt: old.endedAt,
      breaks: [],
      reason: 'Nothing changed',
    }),
  ).rejects.toMatchObject({ code: 'sameTimes' });
  const decide = (correction: string, approve: boolean, reason: string) =>
    act(owner, id, { action: 'decide-correction', correction, approve, reason });

  await decide((await ask('I started earlier')).id, false, 'Say when you opened the shop');
  expect((await latest(rep, id)).summary).toMatchObject({ startedAt: old.startedAt, endedAt: old.endedAt });
  await decide((await ask('I opened the shop at a quarter to')).id, true, 'Seen on the door log');
  const { summary, corrections, reports } = await latest(rep, id);
  expect(summary).toMatchObject({ startedAt: started, endedAt: old.endedAt });
  expect(corrections).toMatchObject([
    { state: 'refused', reason: 'I started earlier', decision_reason: 'Say when you opened the shop' },
    {
      state: 'approved',
      decider: owner.name,
      decision_reason: 'Seen on the door log',
      before: { startedAt: old.startedAt },
      after: { startedAt: started },
    },
  ]);
  // The first report stays as it was, and the corrected one stands beside it.
  expect(reports.map(({ correction_id }) => correction_id)).toEqual([null, corrections[1].id]);
  expect(reports.map(({ totals }) => inMinutes(totals.netSeconds))).toEqual([300, 345]);
  // The original taps stay in the log.
  const [event] = await query<{ at: Date }>("select at from attendance_events where kind='shift_started'");
  expect(event.at.toISOString()).toBe(old.startedAt);
  const [entry] = await query<{ detail: Record<string, unknown> }>(
    "select detail from tenant_audit where action='shift.corrected'",
  );
  expect(entry.detail).toMatchObject({
    before: { started: old.startedAt },
    after: { started },
    reason: 'Seen on the door log',
  });
});

test('PH-S8 · a break that still ran when the shift was left open stays among the recorded times', async () => {
  const { id, owner, rep, query } = await business('Left in a break', { longestHours: 4 });
  await press(rep, id, 'start-shift');
  await later(id, rep, 60);
  await press(rep, id, 'start-break');
  await later(id, rep, 240, { silent: true });
  await expect(press(rep, id, 'end-break')).rejects.toMatchObject({ code: 'noShift' });
  const { id: shift, summary } = await latest(rep, id);
  // The last sign of life was the tap for the break itself.
  const since = summary.onBreakSince!;
  expect(since).toEqual(expect.any(String));
  const { id: correction } = await act(rep, id, {
    action: 'ask-correction',
    shift,
    startedAt: summary.startedAt,
    endedAt: since,
    breaks: [],
    reason: 'I went home instead',
  });
  expect((await readTeamAttendance(owner.id, id, {})).corrections[0].before).toMatchObject({
    endedAt: null,
    breaks: [],
    onBreakSince: since,
  });
  await act(owner, id, { action: 'decide-correction', correction, approve: true, reason: 'Right' });
  const corrected = await latest(rep, id);
  expect(corrected.summary).toMatchObject({ endedAt: since, breaks: [], onBreakSince: null });
  expect(corrected.corrections[0].before.onBreakSince).toBe(since);
  const [{ detail }] = await query<{ detail: { before: { breaks: string } } }>(
    "select detail from tenant_audit where action='shift.corrected'",
  );
  expect(detail.before.breaks).toBe(`${since}/`);
});

test('PH-S8 · nobody decides about their own hours while somebody else can', async () => {
  const { id, owner, rep, join, query } = await business('Own hours');
  const lead = await person('Lena Lead');
  const askFor = async (user: User) => {
    await later(id, user, 30);
    await press(user, id, 'start-shift');
    await later(id, user, 120);
    const { id: shift } = await press(user, id, 'end-shift');
    const { startedAt, endedAt } = (await latest(user, id)).summary;
    const early = new Date(Date.parse(startedAt) - 600_000).toISOString();
    return (
      await act(user, id, {
        action: 'ask-correction',
        shift,
        startedAt: early,
        endedAt,
        breaks: [],
        reason: 'Ten minutes earlier',
      })
    ).id as string;
  };
  const decide = (user: User, correction: string) =>
    act(user, id, { action: 'decide-correction', correction, approve: true, reason: 'Fine' });

  // The only one in charge may, and the log says that it was their own.
  const alone = await askFor(owner);
  expect((await readWorkspace(owner.id, id)).attendance).toMatchObject({ toDecide: 1 });
  await decide(owner, alone);
  const [entry] = await query<{ detail: { after: object } }>(
    "select detail from tenant_audit where action='shift.corrected'",
  );
  expect(entry.detail.after).toMatchObject({ ownDecision: true });

  await join(lead, 'manager');
  const [ownerAsks, leadAsks] = [await askFor(owner), await askFor(lead)];
  await expect(decide(owner, ownerAsks)).rejects.toMatchObject({ status: 403, code: 'ownCorrection' });
  await expect(decide(lead, leadAsks)).rejects.toMatchObject({ code: 'ownCorrection' });
  expect((await readTeamAttendance(lead.id, id, {})).corrections.map(({ id }) => id)).toEqual([ownerAsks]);
  await decide(lead, ownerAsks);
  await decide(owner, leadAsks);
  await expect(readTeamAttendance(rep.id, id, {})).rejects.toMatchObject(denied);
  await expect(readAttendance(rep.id, id, { person: lead.id })).rejects.toMatchObject({ status: 404 });
});

test('PH-R1 · clocking out saves a report that nothing changes, with the settings of that day', async () => {
  const { id, owner, rep, query } = await business('Saved reports', { idleMinutes: 7 });
  await press(rep, id, 'start-shift');
  await later(id, rep, 90);
  const { id: shift } = await press(rep, id, 'end-shift');
  const saved = () => query('select * from report_snapshots order by created_at');
  const [first] = (await saved()) as Record<string, any>[];
  expect(first).toMatchObject({
    kind: 'shift',
    user_id: rep.id,
    shift_id: shift,
    correction_id: null,
    time_zone: evening(),
    // What the hours, the waits and the deals of the shift were counted from.
    rows: [{ kind: 'work', waits: [], deals: [], hours: [{ shift, staff: rep.id }] }],
    config: { attendance: { ...usual, idleMinutes: 7 }, replies: { escalationMinutes: expect.any(Number) } },
  });
  expect(inMinutes(first.totals.netSeconds)).toBe(90);
  await useShifts(owner, id, { idleMinutes: 30 });
  await press(rep, id, 'start-shift');
  expect(await saved()).toEqual([first]);
  for (const change of [
    "update report_snapshots set totals='{}'",
    'delete from report_snapshots',
    'truncate report_snapshots',
  ])
    await expect(query(change)).rejects.toThrow(/permission denied/);
  // One shift has one first report.
  await expect(
    query(
      `insert into report_snapshots (workspace_id,kind,user_id,shift_id,local_day,time_zone,starts_at,ends_at,config,rows,totals)
       select workspace_id,kind,user_id,shift_id,local_day,time_zone,starts_at,ends_at,config,rows,totals from report_snapshots`,
    ),
  ).rejects.toThrow(/report_snapshots_shift/);
});

test('PH-S1 · a business without shifts sees and keeps nothing of this, and may switch them off again', async () => {
  const [owner, rep] = await Promise.all(['Plain owner', 'Plain rep'].map(person));
  const { id, join, query } = await shop(owner, 'No shifts', 'retail');
  await join(rep, 'agent');
  const signIn = { id: crypto.randomUUID(), createdAt: new Date() };
  const open = await readWorkspace(rep.id, id, { signIn });
  expect(open.attendance).toBeNull();
  expect(open.colleagues!.map(({ shift }) => shift)).toEqual([null, null]);
  for (const attempt of [
    () => press(rep, id, 'start-shift'),
    () => beat(rep.id, id, { input: true }),
    () => readAttendance(rep.id, id, {}),
    () => readTeamAttendance(owner.id, id, {}),
  ])
    await expect(attempt()).rejects.toMatchObject({ status: 409, code: 'shiftsOff' });
  await act(rep, id, { action: 'away', away: true });
  await noteSignOut(rep.id, signIn);
  const kept = async () =>
    (await query<{ count: number }>('select count(*)::int count from attendance_events'))[0].count;
  expect(await kept()).toBe(0);

  await useShifts(owner, id);
  // Somebody who stayed signed in from before leaves no trace of that.
  await readWorkspace(rep.id, id, {
    signIn: { id: crypto.randomUUID(), createdAt: new Date(Date.now() - 3 * 86_400_000) },
  });
  expect(await kept()).toBe(0);
  await press(rep, id, 'start-shift');
  const before = await kept();
  await useShifts(owner, id, { shifts: false });
  // The open shift ends there, with its report, and nothing follows.
  expect(await kept()).toBe(before + 1);
  expect(await query('select 1 from report_snapshots')).toHaveLength(1);
  expect((await readWorkspace(rep.id, id)).attendance).toBeNull();
  await act(rep, id, { action: 'away', away: false });
  expect(await kept()).toBe(before + 1);
});
