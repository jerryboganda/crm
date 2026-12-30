import { expect, test } from '@playwright/test';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { legalText } from '../app/legal-text';
import { sendTrouble } from '../src/mail';
import { blankPages, missingFrom } from '../src/pages-fields';
import { backupDue, look, outdated, stampOf, troubles, type Trouble, type Watch } from '../src/watch';

const quiet: Watch = { seen: [], told: [], toldAt: 0 };
const minute = 60_000;

function story(looks: Trouble[][], every = 5 * minute) {
  let watch = quiet;
  return looks.map((now, index) => {
    const result = look(watch, now, (index + 1) * every);
    watch = result.watch;
    return result.tell?.problems ?? null;
  });
}

test('S2.09 · the operator hears of a lasting problem once, of its end, and daily while it lasts', () => {
  expect(story([['app'], [], [], []])).toEqual([null, null, null, null]);
  expect(story([['worker'], ['worker'], ['worker'], [], [], []])).toEqual([
    null,
    ['worker'],
    null,
    null,
    [],
    null,
  ]);
  expect(story([['worker'], ['worker'], ['worker', 'disk'], ['worker', 'disk'], ['disk'], ['disk']])).toEqual(
    [null, ['worker'], null, ['worker', 'disk'], null, ['disk']],
  );
  const hour = 60 * minute;
  const days = story(
    Array.from({ length: 50 }, () => ['backup' as const]),
    hour,
  );
  expect(days.filter(Boolean)).toHaveLength(3);
});

test('S2.09 · old copies go by their date, the newest always stays, and a failed night is tried again', () => {
  const at = new Date('2026-12-23T01:00:00Z');
  expect(stampOf(at)).toBe('20261223T0100Z');
  expect(outdated(['20261101T0100Z/', '20261120T0100Z/', '20261222T0100Z/', 'notes/', ''], 30, at)).toEqual([
    '20261101T0100Z',
    '20261120T0100Z',
  ]);
  expect(outdated(['20260101T0100Z/'], 30, at)).toEqual([]);

  const last = { day: '2026-12-22', triedAt: 0 };
  expect(backupDue(last, 1, new Date('2026-12-23T00:59:00Z'))).toBe(false);
  expect(backupDue(last, 1, at)).toBe(true);
  expect(backupDue({ ...last, triedAt: at.getTime() - 30 * minute }, 1, at)).toBe(false);
  expect(backupDue({ day: '2026-12-23', triedAt: 0 }, 1, new Date('2026-12-23T23:00:00Z'))).toBe(false);
});

test('S2.09 · every problem has its own words in both languages', async () => {
  const mail = await mkdtemp(join(tmpdir(), 'crm-watch-'));
  const before = process.env.CRM_LOCAL_AUTH_MAIL_DIR;
  process.env.CRM_LOCAL_AUTH_MAIL_DIR = mail;
  try {
    await sendTrouble('operator@example.test', 'https://crm.example.test/operator', {
      problems: [...troubles],
      ended: [],
    });
    await sendTrouble('operator@example.test', 'https://crm.example.test/operator', {
      problems: [],
      ended: ['worker', 'chat'],
    });
  } finally {
    if (before === undefined) delete process.env.CRM_LOCAL_AUTH_MAIL_DIR;
    else process.env.CRM_LOCAL_AUTH_MAIL_DIR = before;
  }
  const sent = await Promise.all(
    (await readdir(mail)).map(async (file) => JSON.parse(await readFile(join(mail, file), 'utf8'))),
  );
  expect(sent).toHaveLength(2);
  const full = sent.find(({ text }) => text.includes('•'));
  expect(new Set(full.text.match(/•.*/g)).size).toBe(troubles.length);
  const well = sent.find((one) => one !== full);
  expect(well.text).toContain('Working again: the worker, the message server.');
});

test('DEC-017 · with no backups kept, the public pages promise none and ask for no number of days', () => {
  const none = { ...blankPages, backupDays: 0 };
  for (const kind of ['privacy', 'terms', 'deletion'] as const) {
    expect(JSON.stringify(legalText(kind, 'en', none))).not.toMatch(/backup/i);
    expect(JSON.stringify(legalText(kind, 'ar', none))).not.toContain('احتياط');
  }
  expect(missingFrom(none)).not.toContain('backupDays');
  expect(missingFrom(blankPages)).toContain('backupDays');
  expect(JSON.stringify(legalText('privacy', 'en', { ...blankPages, backupDays: 30 }))).toContain(
    'leaves our backups within 30 days',
  );
});
