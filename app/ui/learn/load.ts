'use client';

import { createElement, type ComponentType } from 'react';
import type { Lesson } from '../../../src/learning/catalogue';
import { fill, usePreferences } from '../preferences';
import { contentOf, type Label, type LessonContent, type Shown } from './content';

/** Words in the language on screen, with the names of the buttons filled in. */
export function usePick() {
  const { locale, text } = usePreferences();
  return (words: Label) => (typeof words === 'string' ? (text[words] as string) : fill(words[locale], text));
}

export type Loaded = LessonContent & { Screen: ComponentType<{ shown: Shown }> };

/** A lesson with the screen it plays on. */
export async function loadLesson({ chapter, id }: Pick<Lesson, 'chapter' | 'id'>): Promise<Loaded> {
  const content = await contentOf(chapter, id);
  const { screen, pages } = content;
  if (screen) return { ...content, Screen: (await import('./screens')).screens[screen] };
  if (!pages) throw new Error(`The lesson ${id} has nothing to play on`);
  const { PageScreen } = await import('./page-screen');
  const Screen = ({ shown }: { shown: Shown }) => createElement(PageScreen, { pages, shown });
  return { ...content, Screen };
}
