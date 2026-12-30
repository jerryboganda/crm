import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { ar, en } from '../app/language';
import {
  contentOf,
  type LessonContent,
  pageShown,
  partsOf,
  seen,
  type Shown,
  withChange,
  type Words,
} from '../app/ui/learn/content';
import { type Lesson, lessons, questioned } from '../src/learning/catalogue';

const gaps = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(([, key]) => key).sort();
const app = en as Record<string, string>;

/** Every text of a lesson, wherever it stands. */
function wordsIn(value: unknown): Words[] {
  if (!value || typeof value !== 'object') return [];
  const { en: english, ar: arabic } = value as Partial<Words>;
  if (typeof english === 'string' || typeof arabic === 'string') return [value as Words];
  return Object.values(value).flatMap(wordsIn);
}

type Pages = NonNullable<LessonContent['pages']>;
const pressed = ['rows', 'figures', 'bars', 'options', 'cards'];
/** The controls of a drawn page that answer to a press. */
function controls(pages: Pages, shown: Shown) {
  const names = new Set<string>();
  const visit = (value: unknown, inside: boolean): void => {
    if (Array.isArray(value)) return value.forEach((one) => visit(one, inside));
    if (!value || typeof value !== 'object' || !seen(value, shown)) return;
    const { at } = value as { at?: string };
    if (at && (inside || 'button' in value || 'toggle' in value)) names.add(at);
    for (const [key, one] of Object.entries(value)) visit(one, pressed.includes(key));
  };
  visit(pageShown(pages, shown).blocks, false);
  return names;
}
/** Plays the scenes and the tasks as the person does. Every part they name is there at that moment. */
function play(pages: Pages, { start, scenes, practice }: LessonContent) {
  const present = (shown: Shown) =>
    shown.page === undefined || expect(Object.keys(pages)).toContain(shown.page);
  let shown = start;
  for (const [index, { look, show, press, then }] of scenes.entries()) {
    shown = withChange(shown, show);
    present(shown);
    const scene = `scene ${index + 1}`;
    if (look) expect([...partsOf(pages, shown)], scene).toContain(look);
    if (press) expect([...controls(pages, shown)], scene).toContain(press);
    const after = withChange(shown, then);
    if (press) expect(after, `${scene}: the press changes something`).not.toEqual(shown);
    shown = after;
    present(shown);
  }
  shown = practice.start;
  for (const [index, { press, writes, into, then }] of practice.tasks.entries()) {
    const task = `task ${index + 1}`;
    expect([...controls(pages, shown)], task).toContain(press);
    if (writes) expect(into, `${task} names the box it writes in`).toBeTruthy();
    if (into) expect(JSON.stringify(pages), task).toContain(`"fill":"${into}"`);
    const after = withChange({ ...shown, ...(into && { [into]: 'words' }) }, then);
    expect(after, `${task}: the press changes something`).not.toEqual(shown);
    shown = after;
    present(shown);
  }
}

const source = readdirSync('app/ui', { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.tsx'))
  .map((file) => readFileSync(`app/ui/${file}`, 'utf8'))
  .join('\n');

for (const lesson of lessons as readonly Lesson[])
  test(`LEARN-11 · the lesson ${lesson.id} is complete`, async () => {
    const content = await contentOf(lesson.chapter, lesson.id);
    const { pages, screen, scenes, practice, check, real } = content;
    for (const words of [en, ar] as Record<string, string>[]) {
      expect(words[`learn_${lesson.id}`]).toBeTruthy();
      expect(words[`learnWhy_${lesson.id}`]).toBeTruthy();
    }
    expect(scenes.length).toBeGreaterThanOrEqual(3);
    expect(scenes.length).toBeLessThanOrEqual(5);
    expect(practice.tasks.length).toBeGreaterThanOrEqual(1);
    expect(practice.tasks.length).toBeLessThanOrEqual(5);
    expect(real.stops.length).toBeGreaterThanOrEqual(1);
    expect(real.stops.length).toBeLessThanOrEqual(3);
    expect(real.href).toMatch(/^\/[a-z]/);
    expect(!!pages).toBe(!screen);
    if (pages) play(pages, content);
    // Only a lesson with a question can come back with one.
    expect(questioned.includes(lesson.id)).toBe(!!check);
    if (check) {
      expect(check.answers.length).toBeGreaterThanOrEqual(2);
      expect(check.answers.filter(({ right }) => right)).toHaveLength(1);
    }

    const texts = wordsIn(content);
    expect(texts.length).toBeGreaterThan(6);
    for (const text of texts) {
      expect(text.en?.trim(), JSON.stringify(text)).toBeTruthy();
      expect(text.ar?.trim(), JSON.stringify(text)).toBeTruthy();
      // A button is named by its key, and the same buttons are named in both languages.
      expect(gaps(text.ar), text.en).toEqual(gaps(text.en));
      for (const key of gaps(text.en)) {
        expect(app[key], `${key} in “${text.en}”`).toBeTruthy();
        expect(app[key], `${key} has no gap of its own`).not.toMatch(/\{\w+\}/);
      }
    }
    for (const { say } of scenes)
      for (const text of [say.en, say.ar]) expect(text.length, text).toBeLessThanOrEqual(190);
    for (const { at } of real.stops) {
      const key = /^\{(\w+)\}$/.exec(at)?.[1];
      if (key) expect(app[key], `${at} is a word of the app`).toBeTruthy();
      else expect(source, `no control is named ${at}`).toContain(`data-learn="${at}"`);
    }
  });
