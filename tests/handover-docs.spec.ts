import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { access, readdir, readFile } from 'node:fs/promises';
import { providers } from '../src/ai/providers';

const page = (name: string) => readFile(`docs/${name}`, 'utf8');
/** The rows of every table in a text, without the headings and the lines under them. */
const rows = (text: string) =>
  text
    .split(/\r?\n/)
    .filter(
      (line, at, all) => line.startsWith('|') && !/^\| ?-/.test(line) && !/^\| ?-/.test(all[at + 1] ?? ''),
    )
    .map((line) =>
      line
        .slice(1, line.lastIndexOf('|'))
        .split(/(?<!\\)\|/)
        .map((cell) => cell.trim()),
    );
const part = (text: string, heading: string) => {
  const from = text.indexOf(`## ${heading}`);
  expect(from, heading).toBeGreaterThan(-1);
  return text.slice(from).split(/\n## /)[0]!;
};

test('PH-H8 · the handover names every folder and script there is, and who takes over each account', async () => {
  const text = await page('HANDOVER.md');
  // Only what is handed over. Programs leave folders of their own beside it.
  const kept = execFileSync('git', ['ls-files'], { encoding: 'utf8', maxBuffer: 2 ** 26 }).split('\n');
  const folders = new Set(kept.filter((file) => file.includes('/')).map((file) => file.split('/')[0]!));
  expect(folders.size).toBeGreaterThan(8);
  for (const name of folders) expect(text, name).toContain(`\`${name}/\``);
  for (const name of await readdir('scripts')) expect(text, name).toContain(`\`${name}\``);
  for (const heading of [
    'What is in the repository',
    'The data',
    'How it runs',
    'The tests',
    'When something is lost',
    'Accounts and keys to hand over',
    'Installing it without the builder',
    'What was tried',
  ])
    part(text, heading);
  // Holders and dates belong in a private copy.
  for (const cells of rows(part(text, 'Accounts and keys to hand over')))
    expect(cells.slice(-3), cells[0]).toEqual(['', '', '']);
});

test('PH-B06 · every service that can cost money is listed, with an empty place for the approval', async () => {
  const text = await page('PAID_SERVICES.md');
  const table = rows(part(text, 'Services'));
  expect(table.length).toBeGreaterThan(12);
  for (const cells of table) expect(cells.slice(-3), cells[0]).toEqual(['', '', '']);
  for (const { name } of Object.values(providers)) expect(text, name).toContain(name.split(' ')[0]!);
  for (const { part: program } of JSON.parse(await page('images.json')) as { part: string }[])
    expect(text, program).toContain(program.split(' ')[0]!);
});

test('PH-H1 · the logs of tests, devices and approvals keep to what is known', async () => {
  const log = rows(part(await page('TEST_LOG.md'), 'Defects'));
  expect(log.length).toBeGreaterThan(30);
  for (const [date, , , fix, retest] of log) {
    expect(date).toMatch(/^2026-\d\d-\d\d$/);
    expect(fix).toMatch(/`[0-9a-f]{7}`/);
    for (const [, spec] of retest!.matchAll(/`([\w-]+\.spec\.ts)`/g)) await access(`tests/${spec}`);
    expect(retest).toMatch(/spec\.ts`|No test of its own/);
  }
  const devices = await page('DEVICE_TESTS.md');
  for (const heading of ['Devices', 'Steps'])
    for (const cells of rows(part(devices, heading))) expect(cells.at(-1), cells[0]).toBe('');
  const approvals = await page('APPROVALS.md');
  const channels = part(await page('PROVIDERS.md'), 'Channels and what each provider must grant');
  const asked = [...channels.matchAll(/`((?:whatsapp|instagram|pages)_\w+|business_management)`/g)];
  expect(asked.length).toBeGreaterThan(8);
  for (const [, permission] of asked) expect(approvals).toContain(`\`${permission}\``);
  for (const word of ['TikTok', 'Not sent', 'ads_read']) expect(approvals).toContain(word);
});

test('PH-B08 · calls are described apart from AI voices, which are not allowed, with a source for each figure', async () => {
  const text = await page('CALL_CENTRE.md');
  expect(text).toContain('AI never speaks to a customer');
  for (const kind of ['Human calls', 'Live AI calls', 'AI voice notes']) {
    const own = part(text, kind);
    expect(own).toContain(kind === 'Human calls' ? '**State: built for WhatsApp' : '**State: not allowed.**');
    for (const word of ['Interfaces', 'Providers', 'Effort', 'Running cost', 'What has to change'])
      expect(own, `${kind}: ${word}`).toContain(`### ${word}`);
    // A price stands only beside the page it was read on.
    for (const line of own.split('\n'))
      if (/\$\d/.test(line)) expect(line, line).toMatch(/\]\(https:\/\/[^)]+\)/);
  }
  expect(part(text, 'How a call finds the customer and the person')).toContain('contact_identities');
  expect(text).toMatch(/read on \d+ December 2026/);
});

test('PH-H7 · the transfer of rights is a form to fill in, and promises nothing', async () => {
  const text = await page('RIGHTS_TRANSFER.md');
  for (const right of ['Modify', 'Host', 'License', 'Resell']) expect(text).toContain(right);
  expect(text).toContain('not a contract');
  for (const cells of rows(part(text, 'What is decided'))) expect(cells.at(-1), cells[0]).toBe('');
});

test('PH-H8 · the new documents never use the old name of the service', async () => {
  for (const name of [
    'HANDOVER.md',
    'PAID_SERVICES.md',
    'APPROVALS.md',
    'DEVICE_TESTS.md',
    'TEST_LOG.md',
    'CALL_CENTRE.md',
    'RIGHTS_TRANSFER.md',
    'guides/admin.en.md',
    'guides/admin.ar.md',
  ])
    expect(await page(name), name).not.toMatch(/conversation.sales/i);
});
