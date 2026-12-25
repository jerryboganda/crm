import { expect, test } from '@playwright/test';
import { asEvents, summarize } from '../src/attendance-math.mjs';

const clock = (timeZone: string) => (local: string) =>
  new Date(Temporal.PlainDateTime.from(local).toZonedDateTime(timeZone).epochMilliseconds).toISOString();
const hours = (count: number) => Math.round(count * 3600);
const minutes = (count: number) => count * 60;
const policy = { idleMinutes: 5 };

test('PH-S3 · signed in 08:52, started 09:00, broke 13:00 to 13:30, ended 17:00: 7 h 30 min', () => {
  const at = clock('Africa/Cairo');
  const day = summarize(
    [
      { kind: 'signed_in', at: at('2026-03-04T08:52') },
      { kind: 'shift_started', at: at('2026-03-04T09:00') },
      { kind: 'break_started', at: at('2026-03-04T13:00') },
      { kind: 'break_ended', at: at('2026-03-04T13:30') },
      { kind: 'shift_ended', at: at('2026-03-04T17:00') },
    ],
    [],
    policy,
  );
  expect(day).toEqual({
    startedAt: at('2026-03-04T09:00'),
    endedAt: at('2026-03-04T17:00'),
    breaks: [{ from: at('2026-03-04T13:00'), until: at('2026-03-04T13:30') }],
    onBreakSince: null,
    grossSeconds: hours(8),
    breakSeconds: minutes(30),
    // The eight minutes between signing in and starting are no part of it.
    netSeconds: hours(7.5),
    disconnected: [],
    disconnectedSeconds: 0,
    active: [],
    activeSeconds: 0,
  });
});

test('PH-S2 · a shift across midnight is one shift, and a clock change neither adds nor takes an hour', () => {
  const cairo = clock('Africa/Cairo');
  const night = summarize(
    [
      { kind: 'shift_started', at: cairo('2026-03-04T22:00') },
      { kind: 'break_started', at: cairo('2026-03-04T23:45') },
      { kind: 'break_ended', at: cairo('2026-03-05T00:15') },
      { kind: 'shift_ended', at: cairo('2026-03-05T06:00') },
    ],
    [],
    policy,
  );
  expect([night.grossSeconds, night.breakSeconds, night.netSeconds]).toEqual([
    hours(8),
    minutes(30),
    hours(7.5),
  ]);

  const berlin = clock('Europe/Berlin');
  const over = (from: string, until: string) =>
    summarize(
      [
        { kind: 'shift_started', at: berlin(from) },
        { kind: 'shift_ended', at: berlin(until) },
      ],
      [],
      policy,
    ).netSeconds;
  // The clocks went from 02:00 to 03:00 that night, and in autumn from 03:00 back to 02:00.
  expect(over('2026-03-28T22:00', '2026-03-29T06:00')).toBe(hours(7));
  expect(over('2026-10-24T22:00', '2026-10-25T06:00')).toBe(hours(9));
});

test('PH-S3 · a break that still runs counts up to now, and ending the shift ends the break', () => {
  const at = clock('UTC');
  const events = [
    { kind: 'shift_started', at: at('2026-03-04T09:00') },
    { kind: 'break_started', at: at('2026-03-04T12:00') },
  ];
  const running = summarize(events, [], { ...policy, now: at('2026-03-04T12:20') });
  expect(running).toMatchObject({
    endedAt: null,
    onBreakSince: at('2026-03-04T12:00'),
    netSeconds: hours(3),
  });
  expect(running.breakSeconds).toBe(minutes(20));
  const ended = summarize([...events, { kind: 'shift_ended', at: at('2026-03-04T12:40') }], [], policy);
  expect(ended).toMatchObject({ onBreakSince: null, netSeconds: hours(3), breakSeconds: minutes(40) });
  expect(ended.breaks).toEqual([{ from: at('2026-03-04T12:00'), until: at('2026-03-04T12:40') }]);
});

test('PH-S3 · time without a connection is listed apart and never taken off, and a break is not one', () => {
  const at = clock('UTC');
  const day = summarize(
    [
      { kind: 'shift_started', at: at('2026-03-04T09:00') },
      // Written later than it happened, so the list is not in the order of time.
      { kind: 'connected', at: at('2026-03-04T10:25') },
      { kind: 'disconnected', at: at('2026-03-04T10:05') },
      { kind: 'break_started', at: at('2026-03-04T13:00') },
      { kind: 'disconnected', at: at('2026-03-04T12:50') },
      { kind: 'connected', at: at('2026-03-04T13:31') },
      { kind: 'break_ended', at: at('2026-03-04T13:30') },
      { kind: 'disconnected', at: at('2026-03-04T16:45') },
      { kind: 'shift_ended', at: at('2026-03-04T17:00') },
    ],
    [],
    policy,
  );
  expect(day.disconnected).toEqual([
    { from: at('2026-03-04T10:05'), until: at('2026-03-04T10:25') },
    { from: at('2026-03-04T12:50'), until: at('2026-03-04T13:00') },
    { from: at('2026-03-04T13:30'), until: at('2026-03-04T13:31') },
    { from: at('2026-03-04T16:45'), until: at('2026-03-04T17:00') },
  ]);
  expect(day.disconnectedSeconds).toBe(minutes(46));
  expect(day.netSeconds).toBe(hours(7.5));
});

test('PH-S4 · use on two devices at once counts once, and a pause up to the idle limit still counts', () => {
  const at = clock('UTC');
  const shift = [
    { kind: 'shift_started', at: at('2026-03-04T09:00') },
    { kind: 'break_started', at: at('2026-03-04T11:00') },
    { kind: 'break_ended', at: at('2026-03-04T11:03') },
    { kind: 'shift_ended', at: at('2026-03-04T12:00') },
  ];
  const use = [
    // The computer and, inside the same hour, the phone.
    { from: at('2026-03-04T09:00'), until: at('2026-03-04T09:40') },
    { from: at('2026-03-04T09:20'), until: at('2026-03-04T09:50') },
    { from: at('2026-03-04T09:25'), until: at('2026-03-04T09:30') },
    // Four minutes later, which joins at five and not at three.
    { from: at('2026-03-04T09:54'), until: at('2026-03-04T10:00') },
    // Over the break, whose three minutes are no work, and past the end.
    { from: at('2026-03-04T10:59'), until: at('2026-03-04T11:05') },
    { from: at('2026-03-04T11:50'), until: at('2026-03-04T12:30') },
  ];
  const day = summarize(shift, use, { idleMinutes: 5 });
  expect(day.activeSeconds).toBe(minutes(60 + 3 + 10));
  expect(day.active).toEqual([
    { from: at('2026-03-04T09:00'), until: at('2026-03-04T10:00') },
    { from: at('2026-03-04T10:59'), until: at('2026-03-04T11:00') },
    { from: at('2026-03-04T11:03'), until: at('2026-03-04T11:05') },
    { from: at('2026-03-04T11:50'), until: at('2026-03-04T12:00') },
  ]);
  expect(summarize(shift, use, { idleMinutes: 3 }).activeSeconds).toBe(minutes(56 + 3 + 10));
  // It is an estimate that stands beside the shift, and changes nothing in it.
  expect(day.netSeconds).toBe(summarize(shift, [], { idleMinutes: 5 }).netSeconds);
});

test('PH-S8 · corrected times read the same way as the ones that were pressed', () => {
  const at = clock('UTC');
  const events = asEvents({
    startedAt: at('2026-03-04T09:00'),
    endedAt: at('2026-03-04T17:00'),
    breaks: [{ from: at('2026-03-04T13:00'), until: at('2026-03-04T13:30') }],
    onBreakSince: null,
  });
  expect(summarize(events, [], policy).netSeconds).toBe(hours(7.5));
  expect(events.map(({ kind }) => kind)).toEqual([
    'shift_started',
    'break_started',
    'break_ended',
    'shift_ended',
  ]);
});
