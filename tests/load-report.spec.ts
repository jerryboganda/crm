import { expect, test } from '@playwright/test';
import { failures, percentile, tally } from '../scripts/load-report.mjs';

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
    late: { most: 640 },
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
  expect(failures({ ...good, late: { most: 2100 } })).toEqual(['95 in 100 messages took up to 2,100 ms']);
  // A run in which nothing was measured proves nothing.
  expect(failures({ ...good, late: { most: null } })).toEqual(['no message was seen on a screen']);
  expect(failures({ ...good, received: { expected: 0, lost: [], doubled: [] } })).toEqual([
    'no customer message was sent',
  ]);
});
