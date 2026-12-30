import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const script = path.resolve('scripts/notices.mjs');
const run = (command: string, root = '.') => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [script, command, root], {
    encoding: 'utf8',
  });
  return { status, said: stdout + stderr };
};

test('PH-H7 · the licence notices fit what is installed, listed and deployed', () => {
  expect(run('check')).toEqual({ status: 0, said: expect.stringContaining('fit what is installed') });
});

test('PH-H7 · the notices name the parts that ask for something', async () => {
  const notices = await readFile('THIRD_PARTY_NOTICES.md', 'utf8');
  for (const part of [
    'OFL-1.1',
    'MPL-2.0',
    'LGPL-3.0-or-later',
    'CC-BY-4.0',
    'Redis',
    'SeaweedFS',
    'Chatwoot',
  ])
    expect(notices).toContain(part);
  expect(notices).not.toContain('uses installed system fonts');
  const texts = await readFile('THIRD_PARTY_LICENCES.txt', 'utf8');
  for (const part of ['web-push@', '@fontsource-variable/readex-pro@', 'next@', 'SIL OPEN FONT LICENSE'])
    expect(texts).toContain(part);
  // The server loads this one, and it brings no text of its licence.
  for (const part of [
    '@img/sharp-libvips-linux-x64@',
    'GNU LESSER GENERAL PUBLIC LICENSE',
    'GNU GENERAL PUBLIC LICENSE',
  ])
    expect(texts).toContain(part);
  // Both programs that are built carry them.
  expect(await readFile('deploy/Dockerfile', 'utf8')).toContain('/app/THIRD_PARTY_*');
  expect(await readFile('.dockerignore', 'utf8')).not.toMatch(/THIRD_PARTY/);
});

test('PH-H7 · a changed package, an unknown licence, a new image and a stale text are each found', async ({}, info) => {
  const root = info.outputPath('shop');
  const put = async (name: string, content: unknown) => {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(
      path.join(root, name),
      typeof content === 'string' ? content : JSON.stringify(content, null, 2),
    );
  };
  const digest = `sha256:${'a'.repeat(64)}`;
  const lock = (licence: string) => ({
    packages: {
      '': { name: 'shop' },
      'node_modules/bell': { version: '1.0.0', license: licence },
    },
  });
  const installed = (version: string, licence: string) =>
    put('node_modules/bell/package.json', { name: 'bell', version, license: licence });
  await put('package-lock.json', lock('MIT'));
  await put('docs/sbom.cdx.json', {
    components: [{ name: 'bell', version: '1.0.0', licenses: [{ license: { id: 'MIT' } }] }],
  });
  await put('docs/images.json', [
    { image: 'store:1', digest, part: 'Store', licence: 'MIT', source: 'https://example.com', use: 'Files' },
  ]);
  await put('deploy/compose.yml', `services:\n  store:\n    image: store:1@${digest}\n`);
  await installed('1.0.0', 'MIT');
  await put('node_modules/bell/LICENSE', 'The bell licence');
  await put('THIRD_PARTY_NOTICES.md', 'Words\n<!-- made:start -->\n<!-- made:end -->\n');
  expect(run('check', root).status).toBe(1);
  expect(run('generate', root).status).toBe(0);
  expect(run('check', root).status).toBe(0);
  expect(await readFile(path.join(root, 'THIRD_PARTY_LICENCES.txt'), 'utf8')).toContain('The bell licence');

  const finds = (words: string) =>
    expect(run('check', root)).toEqual({ status: 1, said: expect.stringContaining(words) });
  await installed('1.0.1', 'MIT');
  finds('bell is installed as 1.0.1');
  await installed('1.0.0', 'GPL-3.0-only');
  finds('bell says GPL-3.0-only');
  await installed('1.0.0', 'MIT');
  await put('package-lock.json', lock('Unheard-1.0'));
  finds('Unheard-1.0');
  await put('package-lock.json', lock('MIT'));
  await put('deploy/compose.yml', `services:\n  store:\n    image: other:2@${digest}\n`);
  finds('other:2');
  await put('deploy/compose.yml', 'services:\n  store:\n    image: store:1\n');
  finds('has no digest');
  // A stage that builds on an earlier stage of the same file is no image, and a later one is not known yet.
  await put('deploy/Dockerfile', `FROM store:1@${digest} AS base\nFROM base AS app\n`);
  expect(run('check', root).said).not.toContain('base has no digest');
  await put('deploy/Dockerfile', `FROM late AS app\nFROM store:1@${digest} AS late\n`);
  finds('late has no digest');
  await rm(path.join(root, 'deploy/Dockerfile'));
  await put('deploy/compose.yml', `services:\n  store:\n    image: store:1@${digest}\n`);
  await put('node_modules/bell/LICENSE', 'Another licence');
  finds('THIRD_PARTY_LICENCES.txt is out of date');

  // A part for one kind of machine, which brings no text of its licence.
  const both = lock('MIT');
  Object.assign(both.packages, {
    'node_modules/wing': {
      ...{ version: '2.0.0', license: 'LGPL-3.0-or-later' },
      ...{ optional: true, os: ['linux', 'win32', 'darwin'] },
    },
  });
  await put('package-lock.json', both);
  await put('docs/sbom.cdx.json', {
    components: ['bell@1.0.0', 'wing@2.0.0'].map((one) => {
      const [name, version] = one.split('@');
      return { name, version };
    }),
  });
  await put('node_modules/wing/package.json', {
    name: 'wing',
    version: '2.0.0',
    license: 'LGPL-3.0-or-later',
  });
  finds('wing@2.0.0 brings no text of its licence');
  await put('docs/licences/LGPL-3.0-or-later.txt', 'The words of the LGPL');
  expect(run('generate', root).status).toBe(0);
  expect(await readFile(path.join(root, 'THIRD_PARTY_LICENCES.txt'), 'utf8')).toMatch(
    /wing@2\.0\.0\n=+\n\nThe words of the LGPL/,
  );
});
