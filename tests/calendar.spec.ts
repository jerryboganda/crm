import { expect, test } from '@playwright/test';
import { followupInstant } from '../src/calendar.mjs';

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
