import { expect, test } from '@playwright/test';
import { access, readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ar, en } from '../app/language';

test('5.10 · every screen word in the guides is on the screen, in both languages', async () => {
  for (const [language, words] of [
    ['en', en],
    ['ar', ar],
  ] as const) {
    const known = new Set(Object.values(words).filter((value) => typeof value === 'string'));
    for (const guide of ['staff', 'owner', 'admin']) {
      const text = await readFile(`docs/guides/${guide}.${language}.md`, 'utf8');
      const used = [...text.matchAll(/\*\*([^*]+)\*\*/g)].map(([, word]) => word);
      const explained = language === 'en' ? 'bold' : 'بالخط العريض';
      expect(used.length).toBeGreaterThan(20);
      expect(
        used.filter((word) => word !== explained && !known.has(word as never)),
        `${guide}.${language}`,
      ).toEqual([]);
    }
  }
});

test('PH-H8 · a guide tells nobody to press a heading', async () => {
  const screens = await readdir('app', { recursive: true });
  const code = (
    await Promise.all(
      screens.filter((name) => name.endsWith('.tsx')).map((name) => readFile(join('app', name), 'utf8')),
    )
  ).join('\n');
  const outside = code.replace(/<h[1-3][^>]*>\{t\.\w+\}<\/h[1-3]>/g, '');
  for (const [language, words, press] of [
    ['en', en, /press \*\*([^*]+)\*\*/gi],
    ['ar', ar, /اضغط \*\*([^*]+)\*\*/g],
  ] as const) {
    const headings = Object.entries(words)
      .filter(([key]) => code.includes(`{t.${key}}</h`) && !outside.includes(`t.${key}`))
      .map(([, word]) => word);
    expect(headings.length).toBeGreaterThan(50);
    for (const guide of ['staff', 'owner', 'admin']) {
      const text = await readFile(`docs/guides/${guide}.${language}.md`, 'utf8');
      const pressed = [...text.matchAll(press)].map(([, word]) => word);
      expect(
        pressed.filter((word) => headings.includes(word as never)),
        `${guide}.${language}`,
      ).toEqual([]);
    }
  }
});

test('B.106 · the demo script names real buttons, and no document links to a missing file', async () => {
  const known = new Set<unknown>([...Object.values(en), ar.brand, 'العربية', 'Demo Shop', 'Demo College']);
  const demo = await readFile('docs/DEMO.md', 'utf8');
  const spoken = /^- \*\*.+\*\*/gm;
  const used = [...demo.replace(spoken, '').matchAll(/\*\*([^*]+)\*\*/g)].map(([, word]) => word);
  expect(used.length).toBeGreaterThan(15);
  expect(used.filter((word) => !known.has(word))).toEqual([]);

  const pages = ['README.md', 'DESIGN.md', 'AGENTS.md'];
  for (const folder of ['docs', 'docs/guides', 'docs/evidence', 'anti-slop'])
    pages.push(
      ...(await readdir(folder)).filter((name) => name.endsWith('.md')).map((name) => `${folder}/${name}`),
    );
  const missing: string[] = [];
  for (const page of pages)
    for (const [, target] of (await readFile(page, 'utf8')).matchAll(
      /\]\((?!https?:|#|mailto:)([^)#\s]+)[^)]*\)/g,
    ))
      await access(join(dirname(page), decodeURI(target))).catch(() => missing.push(`${page}: ${target}`));
  expect(missing).toEqual([]);
});
