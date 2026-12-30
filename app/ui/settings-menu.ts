import type { Trouble } from '../../src/operators';
import { ar, en } from '../language';
import { useWorkspace } from './session';
import { groups, mayOpen, type Section, sections, settingsPath } from './settings-sections';
import { alsoCalled } from './settings-words';

export * from './settings-sections';

const named = (slug: Section['slug']) => slug || 'you';
export const aboutPage = (slug: Section['slug']) => `about_${named(slug)}` as const;

/** Where a problem of the business is put right, when that is one of these pages. */
const troubleAt: Partial<Record<Trouble, Section['slug']>> = {
  channel: 'channels',
  website: 'connections',
  updates: 'developers',
  ai: 'ai',
};
/** The trouble that a page puts right, while there is one. */
export const troubleOf = (slug: Section['slug'], troubles: Trouble[] = []) =>
  troubles.find((code) => troubleAt[code] === slug);
export const pageOfTrouble = (code: Trouble) => troubleAt[code];

/** Arabic is typed with and without vowel marks, and alef, ya and ta marbuta are often swapped. */
const plain = (text: string) =>
  text
    .toLocaleLowerCase()
    .replace(/[\u064b-\u0652\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه');
/** Whether a page answers to what was typed: its name, its line, its group and its other names, in both languages. */
export function finds({ slug, label }: Section, group: keyof typeof en, typed: string) {
  const text = plain(
    [en, ar].map((words) => `${words[label]} ${words[aboutPage(slug)]} ${words[group]}`).join(' ') +
      ` ${alsoCalled[named(slug)] ?? ''}`,
  );
  return plain(typed)
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** The pages this person may open, in their groups, and a test for any other page. */
export function useSettingsMenu() {
  const { active } = useWorkspace();
  const allowed = (section: Section) => mayOpen(section, active);
  return {
    allowed,
    sectionAt: (path: string) => sections.find(({ slug }) => path === settingsPath(slug)),
    groups: groups
      .map((group) => ({ ...group, sections: group.sections.filter(allowed) }))
      .filter(({ sections }) => sections.length > 0),
  };
}
