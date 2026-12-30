'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { can } from '../../src/permissions';
import type { ContactRow } from '../../src/records';
import { load } from './data';
import { Dialog } from './dialog';
import { initials } from './frame';
import { Icon, type IconName } from './icons';
import { findLessons, titleOf, useLearning } from './learn/progress';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { finds, settingsPath, useSettingsMenu } from './settings-menu';
import { useThemeTurn } from './theme-choice';

type Entry = { key: string; name: string; note?: string; icon?: IconName; act: (from: Element) => void };

export const openJump = 'crm:jump';
export const useJump = () => () => void window.dispatchEvent(new Event(openJump));

/** Ctrl K, or the search button: every page this person may open, and customers by name. */
export function Jump({ pages }: { pages: { href: string; name: string; icon: IconName }[] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    const press = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey) || event.altKey) return;
      // Another dialog that is open waits for its own answer.
      if (document.querySelector('dialog[open]:not(.jump)')) return;
      event.preventDefault();
      setOpen((shown) => !shown);
    };
    window.addEventListener(openJump, show);
    window.addEventListener('keydown', press);
    return () => {
      window.removeEventListener(openJump, show);
      window.removeEventListener('keydown', press);
    };
  }, []);
  return open && <JumpBox pages={pages} close={() => setOpen(false)} />;
}

function JumpBox({
  pages,
  close,
}: {
  pages: { href: string; name: string; icon: IconName }[];
  close: () => void;
}) {
  const t = useText();
  const { locale, setLocale } = usePreferences();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const router = useRouter();
  const turn = useThemeTurn();
  const { groups } = useSettingsMenu();
  const { all: lessons } = useLearning();
  const [typed, setTyped] = useState('');
  const [people, setPeople] = useState<{ for: string; rows?: ContactRow[] }>({ for: '', rows: [] });
  const [at, setAt] = useState(0);
  const list = useId();
  const box = useRef<HTMLDivElement>(null);
  const wanted = typed.trim();
  const sells = active.role !== 'finance';
  const asks = sells && wanted.length > 1;

  useEffect(() => {
    if (!asks) return;
    const gone = new AbortController();
    const timer = window.setTimeout(() => {
      load<{ rows: ContactRow[] }>(
        `/api/contacts?${new URLSearchParams({ q: wanted })}`,
        active.id,
        gone.signal,
      ).then(
        ({ rows }) => setPeople({ for: wanted, rows: rows.slice(0, 6) }),
        () => !gone.signal.aborted && setPeople({ for: wanted }),
      );
    }, 180);
    return () => {
      window.clearTimeout(timer);
      gone.abort();
    };
  }, [asks, wanted, active.id]);

  const go = (href: string) => () => {
    close();
    router.push(href);
  };
  const words = wanted.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = ({ name, note = '' }: Entry) => {
    const text = `${name} ${note}`.toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  };
  const places: Entry[] = [
    ...[
      ...pages.map(({ href, name, icon }) => ({ key: href, name, icon, act: go(href) })),
      ...(can(active, 'export_data')
        ? [{ key: '/downloads', name: t.filesTitle, icon: 'download' as const, act: go('/downloads') }]
        : []),
    ].filter(matches),
    // Before anything is typed, the few pages of the daily work say enough.
    ...(wanted
      ? groups.flatMap(({ label: group, sections }) =>
          sections
            .filter((section) => finds(section, group, wanted))
            .map(({ slug, icon, label }) => ({
              key: `settings/${slug}`,
              name: t[label],
              note: t[group],
              icon,
              act: go(settingsPath(slug)),
            })),
        )
      : []),
  ];
  const taught: Entry[] = findLessons(lessons, wanted)
    .slice(0, 6)
    .map(({ id }) => ({
      key: `learn/${id}`,
      name: t[titleOf(id)],
      icon: 'learn',
      act: go(`/learn/${id}`),
    }));
  const actions: Entry[] = [
    { key: 'light', name: t.jumpLight, icon: 'sun' as const, act: (from: Element) => turn('light', from) },
    { key: 'dark', name: t.jumpDark, icon: 'moon' as const, act: (from: Element) => turn('dark', from) },
    {
      key: 'language',
      name: t.language,
      icon: 'language' as const,
      act: () => setLocale(locale === 'en' ? 'ar' : 'en'),
    },
  ]
    .map((entry) => ({
      ...entry,
      act(from: Element) {
        entry.act(from);
        close();
      },
    }))
    .filter(matches);
  // Those of the words before would stand in the first row, and Enter would open one of them.
  const found: Entry[] =
    asks && people.for === wanted
      ? (people.rows ?? []).map(({ id, name, phone }) => ({
          key: id,
          name,
          note: phone ?? undefined,
          act: go(`/customers/${id}`),
        }))
      : [];
  const parts = [
    { name: t.jumpPeople, entries: found, people: true },
    { name: t.jumpPages, entries: places },
    { name: t.learnJump, entries: taught },
    { name: t.jumpActions, entries: actions },
  ].filter(({ entries }) => entries.length > 0);
  const all = parts.flatMap(({ entries }) => entries);
  const chosen = Math.min(at, all.length - 1);
  const looking = asks && people.for !== wanted;
  const optionOf = (index: number) => `${list}-${index}`;

  const move = (next: number) => {
    const index = (next + all.length) % all.length;
    setAt(index);
    document.getElementById(optionOf(index))?.scrollIntoView({ block: 'nearest' });
  };

  let index = -1;
  return (
    <Dialog title={t.jumpTitle} className="jump" onClose={close}>
      <div className="search">
        <Icon name="search" />
        <input
          autoFocus
          role="combobox"
          aria-label={t.jumpTitle}
          aria-expanded={all.length > 0}
          aria-controls={list}
          aria-activedescendant={all.length > 0 ? optionOf(chosen) : undefined}
          autoComplete="off"
          enterKeyHint="go"
          maxLength={140}
          placeholder={t.jumpHint}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setAt(0);
          }}
          onKeyDown={(event) => {
            // The Enter that ends a word in an input method is not a choice.
            if (event.nativeEvent.isComposing || !all.length) return;
            if (event.key === 'ArrowDown') move(chosen + 1);
            else if (event.key === 'ArrowUp') move(chosen - 1);
            else if (event.key === 'Enter') all[chosen].act(event.currentTarget);
            else return;
            event.preventDefault();
          }}
        />
      </div>
      <p className="sr-only" role="status">
        {looking ? t.jumpLooking : wanted && fill(t.jumpFound, { count: count(all.length) })}
      </p>
      <div className="jump-list" ref={box}>
        <div role="listbox" id={list} aria-label={t.jumpTitle}>
          {parts.map((part) => (
            <div key={part.name} role="group" aria-label={part.name}>
              <span aria-hidden="true">{part.name}</span>
              {part.entries.map((entry) => {
                const mine = ++index;
                return (
                  <div
                    key={entry.key}
                    id={optionOf(mine)}
                    role="option"
                    aria-selected={mine === chosen}
                    onPointerMove={() => mine !== chosen && setAt(mine)}
                    onClick={(event) => entry.act(event.currentTarget)}
                  >
                    {part.people ? (
                      <span className="avatar" aria-hidden="true">
                        {initials(entry.name)}
                      </span>
                    ) : (
                      <Icon name={entry.icon!} size={20} />
                    )}
                    <bdi>{entry.name}</bdi>
                    {entry.note && (
                      <bdi className="muted" dir={part.people ? 'ltr' : undefined}>
                        {entry.note}
                      </bdi>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        {all.length === 0 && !looking && <p className="muted">{t.jumpNone}</p>}
        {asks && !looking && !people.rows && <p className="muted">{t.jumpFailed}</p>}
      </div>
    </Dialog>
  );
}
