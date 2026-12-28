'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { MorningEmail, useMorningEmail } from './care';
import Connections from './connections';
import { Empty } from './empty';
import { Page } from './frame';
import { Icon } from './icons';
import { usePreferences, useText, type Locale } from './preferences';
import { ManageReplies } from './saved-replies';
import { AuthenticatorSettings } from './security';
import { useWorkspace } from './session';
import { aboutPage, finds, type Section, settingsPath, troubleOf, useSettingsMenu } from './settings-menu';
import { MyLanguages } from './sharing';
import Teams from './teams';
import { ThemeChoice } from './theme-choice';
import { Segmented } from './toolbar';

export function SettingsFrame({ children }: { children: ReactNode }) {
  const t = useText();
  const path = usePathname();
  const router = useRouter();
  const { snapshot } = useWorkspace();
  const { groups, allowed, sectionAt } = useSettingsMenu();
  const [typed, setTyped] = useState('');
  const menu = useRef<HTMLElement>(null);
  const wasAt = useRef<number>(undefined);
  const attention = useId();
  const here = sectionAt(path);
  // Someone who may open a handful of pages needs no headings to find them.
  const named = groups.reduce((count, { sections }) => count + sections.length, 0) > 6;
  const looking = typed.trim() !== '';
  const found = groups
    .map((group) => ({
      ...group,
      sections: group.sections.filter((section) => !looking || finds(section, group.label, typed.trim())),
    }))
    .filter(({ sections }) => sections.length > 0);

  // The ground of the open page slides over from the one that was open before.
  useEffect(() => {
    const link = menu.current?.querySelector<HTMLElement>('a[aria-current]');
    if (!link) return;
    const from = wasAt.current;
    wasAt.current = link.offsetTop;
    if (from === undefined || from === link.offsetTop) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    link
      .querySelector('.settings-here')
      ?.animate(
        { transform: [`translateY(${from - link.offsetTop}px)`, 'none'] },
        { duration: 200, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
  }, [path]);

  // On a small screen the menu stands above the preferences, so the way to them leads past the menu.
  const wayTo = (slug: Section['slug']) => (slug ? settingsPath(slug) : '/settings#settings-page');
  const links = () => [...(menu.current?.querySelectorAll('a') ?? [])];
  return (
    <div className={`settings ${here?.slug ? 'has-open' : ''}`}>
      <nav aria-label={t.settings} ref={menu}>
        {here && !here.slug && <strong className="settings-title phone-only">{t.settings}</strong>}
        {named && (
          <label className="search">
            <span className="sr-only">{t.settingsFind}</span>
            <Icon name="search" size={18} />
            <input
              type="search"
              value={typed}
              placeholder={t.settingsFind}
              enterKeyHint="go"
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Escape') setTyped('');
                else if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  links()[0]?.focus();
                } else if (event.key === 'Enter' && looking && found[0]) {
                  setTyped('');
                  router.push(wayTo(found[0].sections[0].slug));
                }
              }}
            />
          </label>
        )}
        <div className="settings-list">
          {found.map(({ label: group, sections }) => (
            <div key={group} role="group" aria-label={t[group]}>
              {named && group !== 'settings' && <p aria-hidden="true">{t[group]}</p>}
              {sections.map(({ slug, icon, label }) => {
                const open = here?.slug === slug;
                const wrong = troubleOf(slug, snapshot.care?.troubles) !== undefined;
                return (
                  <Link
                    key={slug}
                    href={wayTo(slug)}
                    aria-current={open ? 'page' : undefined}
                    aria-describedby={wrong ? attention : undefined}
                    ref={open ? showOpen : undefined}
                    onClick={() => setTyped('')}
                    onKeyDown={(event) => {
                      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                      event.preventDefault();
                      const all = links();
                      const next = all.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1);
                      if (next < 0) menu.current?.querySelector('input')?.focus();
                      else all[next]?.focus();
                    }}
                  >
                    {open && <span className="settings-here" aria-hidden="true" />}
                    <Icon name={icon} size={19} />
                    <span className="settings-name">
                      {t[label]}
                      {looking && <small aria-hidden="true">{t[aboutPage(slug)]}</small>}
                    </span>
                    {wrong && <Icon name="alert" size={18} />}
                    <Icon name="chevron" size={18} />
                  </Link>
                );
              })}
            </div>
          ))}
          {found.length === 0 && (
            <p role="status" className="muted">
              {t.settingsNone}
            </p>
          )}
        </div>
        <span id={attention} hidden>
          {t.settingsAttention}
        </span>
      </nav>
      <div className="stack" id="settings-page">
        {here?.slug && (
          <Link className="back-link phone-only" href="/settings">
            <Icon name="back" size={18} />
            {t.settings}
          </Link>
        )}
        {here && !allowed(here) ? (
          <Page title={t[here.label]}>
            <Empty icon="lock" title={t.denied} />
          </Page>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

/** Brings the open page into the menu's own window, without moving the page itself. */
function showOpen(link: HTMLElement | null) {
  const menu = link?.closest('.settings-list');
  if (!link || !menu || menu.scrollHeight <= menu.clientHeight) return;
  const [own, box] = [link.getBoundingClientRect(), menu.getBoundingClientRect()];
  if (own.top < box.top || own.bottom > box.bottom)
    menu.scrollTop += own.top + own.height / 2 - (box.top + box.height / 2);
}

export function MyPreferences() {
  const t = useText();
  const { locale, setLocale } = usePreferences();
  const { active, snapshot, busy, run, post, notify } = useWorkspace();
  // Whoever works alone and reads no morning email has no choices of this kind.
  const languages = snapshot.colleagues.length > 1;
  const morning = useMorningEmail();
  return (
    <Page title={t.preferences} note={t.preferencesHelp}>
      <section className="panel stack" aria-labelledby="display">
        <h2 id="display">{t.displayTitle}</h2>
        <div className="display-choices">
          <div className="stack tight">
            <span className="choice-name" aria-hidden="true">
              {t.displayLanguage}
            </span>
            <Segmented<Locale>
              label={t.displayLanguage}
              value={locale}
              options={[
                { value: 'en', label: 'English' },
                { value: 'ar', label: 'العربية' },
              ]}
              onChange={setLocale}
            />
          </div>
          <ThemeChoice />
        </div>
      </section>
      {active.role !== 'support' && (languages || morning) && (
        <section className="panel stack rows-apart" aria-labelledby="my-work">
          <h2 id="my-work">{t.myWorkTitle}</h2>
          <MyLanguages />
          <MorningEmail />
        </section>
      )}
      <section className="panel stack" aria-labelledby="sign-in">
        <h2 id="sign-in">{t.security}</h2>
        <p className="muted">{t.securityHelp}</p>
        <div>
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await post('/api/auth/revoke-other-sessions', {});
                notify('otherSessionsRevoked');
              })
            }
          >
            <Icon name="device" size={20} />
            {t.signOutOthers}
          </button>
        </div>
      </section>
      <AuthenticatorSettings />
    </Page>
  );
}

export function TeamGroups() {
  return <Teams />;
}

export function Replies() {
  const t = useText();
  return (
    <Page title={t.manageReplies} note={t.manageRepliesHelp}>
      <ManageReplies />
    </Page>
  );
}

export function ConnectedSystems() {
  return <Connections />;
}
