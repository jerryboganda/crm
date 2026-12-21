import { expect, test } from '@playwright/test';
import { followupInstant, workingMinuteDeadline } from '../src/calendar.mjs';

test('3.01 · follow-up presets and entered dates use the business time zone', () => {
  expect(followupInstant('tomorrow', 'America/New_York', '2026-03-07T18:00:00Z')).toBe(
    '2026-03-08T13:00:00Z',
  );
  expect(followupInstant('later-today', 'Asia/Kolkata', '2026-12-13T17:55:00Z')).toBe('2026-12-13T18:29:00Z');
  expect(followupInstant('2026-03-08T03:30', 'America/New_York')).toBe('2026-03-08T07:30:00Z');
  expect(() => followupInstant('2026-03-08T02:30', 'America/New_York')).toThrow(RangeError);
  expect(() => followupInstant('2026-11-01T01:30', 'America/New_York')).toThrow(RangeError);
  expect(followupInstant('2026-11-01T05:30:00Z', 'America/New_York')).toBe('2026-11-01T05:30:00Z');
});

test('3.03 · escalation counts only open time across holidays, weekends and daylight-saving changes', () => {
  const weekday = [1, 2, 3, 4, 5].map((day) => ({ day, opens: '09:00', closes: '17:00' }));
  expect(workingMinuteDeadline('2026-03-06T21:58:00Z', 'America/New_York', weekday, ['2026-03-09'], 5)).toBe(
    '2026-03-10T13:03:00Z',
  );
  expect(workingMinuteDeadline('2026-03-06T21:58:00Z', 'America/New_York', weekday, [], 2)).toBe(
    '2026-03-06T22:00:00Z',
  );
  expect(
    workingMinuteDeadline(
      '2026-03-08T06:30:00Z',
      'America/New_York',
      [{ day: 7, opens: '01:30', closes: '04:00' }],
      [],
      60,
    ),
  ).toBe('2026-03-08T07:30:00Z');
});
