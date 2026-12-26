import { expect, test } from '@playwright/test';
import { failures, percentile, report, tally, withoutSecrets } from '../scripts/load-report.mjs';

const kept = (mark: string, times = 1) => Array.from({ length: times }, () => mark);

test('PH-H2 · half and 95 in 100 are read from the waits that were measured, and none at all is not zero', () => {
  const waits = Array.from({ length: 100 }, (_, index) => 100 - index);
  expect([percentile(waits, 0.5), percentile(waits, 0.95), percentile(waits, 1)]).toEqual([50, 95, 100]);
  expect(percentile([7], 0.95)).toBe(7);
  expect(percentile([], 0.5)).toBeNull();
});

test('PH-H2 · a message that is missing anywhere counts as lost, and one that stands twice as doubled', () => {
  const marks = ['whole', 'unstored', 'unshown', 'twice'];
  const places = {
    stored: [...kept('whole'), ...kept('unshown'), ...kept('twice')],
    shown: [...kept('whole'), ...kept('unstored'), ...kept('twice', 2)],
  };
  expect(tally(marks, places)).toEqual({ expected: 4, lost: ['unstored', 'unshown'], doubled: ['twice'] });
});

test('PH-H2 · a run passes only without losses, copies, errors and late messages', () => {
  const good = {
    received: { expected: 500, lost: [], doubled: [] },
    replies: { expected: 500, lost: [], doubled: [] },
    labels: { expected: 500, lost: [], doubled: [] },
    errors: [],
    breaks: 0,
    jobs: 0,
    late: { most: 640, drawn: 700 },
    problems: [],
  };
  expect(failures(good)).toEqual([]);
  expect(failures({ ...good, received: { expected: 500, lost: ['q-1'], doubled: [] } })).toEqual([
    '1 customer message lost',
  ]);
  expect(failures({ ...good, replies: { expected: 500, lost: [], doubled: ['r-1', 'r-2'] } })).toEqual([
    '2 replies doubled',
  ]);
  expect(failures({ ...good, errors: [{ route: 'GET /api/inbox', status: 500, count: 3 }] })).toEqual([
    '3 failed requests',
  ]);
  expect(failures({ ...good, breaks: 2, jobs: 1 })).toEqual([
    '2 live lines broken before their time',
    '1 job left over',
  ]);
  expect(failures({ ...good, late: { ...good.late, most: 2100 } })).toEqual([
    '95 in 100 messages took up to 2,100 ms',
  ]);
  // A run in which nothing was measured proves nothing.
  expect(failures({ ...good, late: { ...good.late, most: null } })).toEqual([
    'no message was seen on a screen',
  ]);
  expect(failures({ ...good, received: { expected: 0, lost: [], doubled: [] } })).toEqual([
    'no customer message was sent',
  ]);
  expect(failures({ ...good, replies: { expected: 0, lost: [], doubled: [] } })).toEqual([
    'no reply was sent',
  ]);
  expect(failures({ ...good, labels: { expected: 500, lost: [], doubled: ['l-1'] } })).toEqual([
    '1 label doubled',
  ]);
  // What a real browser draws is what a person sees. Without real browsers there is no such figure.
  expect(failures({ ...good, late: { ...good.late, drawn: 2300 } })).toEqual([
    '95 in 100 messages took up to 2,300 ms to be drawn',
  ]);
  expect(failures({ ...good, late: { ...good.late, drawn: null } })).toEqual([
    'no message was drawn on a page',
  ]);
  expect(failures({ ...good, late: { most: 640 } })).toEqual([]);
  // A browser that got an error, or a process that ended, is in no table.
  expect(failures({ ...good, problems: ['The worker stopped by itself'] })).toEqual([
    '1 problem seen during the run',
  ]);
});

test('PH-H2 · an address in a message of the app never carries its password into the report', () => {
  expect(withoutSecrets('The app wrote: postgresql://crm:p%40ss@127.0.0.1:5432/x and http://a.test/b')).toBe(
    'The app wrote: postgresql://127.0.0.1:5432/x and http://a.test/b',
  );
});

test('PH-H2 · a report says by itself when other work shared the machine and when the build was older', () => {
  const run = (busy: number, built: boolean) =>
    report({
      settings: { people: 50, minutes: 30, rounds: 10, customers: 2000, browsers: 2 },
      began: new Date('2026-01-05T08:00:00Z'),
      commit: 'abc1234',
      built,
      machine: { free: '20 of 32 GB', busy, name: 'A computer', software: 'Node' },
      waits: { screen: [500], others: [], drawn: [600], sent: [], delivered: [] },
      received: { expected: 1, lost: [], doubled: [] },
      replies: { expected: 1, lost: [], doubled: [] },
      labels: { expected: 1, lost: [], doubled: [] },
      late: { most: 500, drawn: 600 },
      errors: [],
      breaks: 0,
      jobs: 0,
      routes: [],
      use: { app: {}, worker: {}, connections: {}, active: {}, locked: {}, lag: 0 },
      counts: { recovered: 0 },
      problems: [],
    });
  expect(run(3, false)).toContain('**Result: passed.**\n');
  expect(run(21, false)).toContain('**Result: passed.** Other work shared the machine');
  expect(run(3, false)).toContain('| Commit | abc1234 |');
  expect(run(3, true)).toContain('| Commit | abc1234, with an app that was built before |');
});
