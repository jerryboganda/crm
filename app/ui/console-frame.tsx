'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import type { en } from '../language';
import { useSignOut } from './device';
import { Empty } from './empty';
import { Page } from './frame';
import { Icon, type IconName } from './icons';
import { usePreferences, useText } from './preferences';
import { AuthenticatorSettings } from './security';
import { useSession } from './session';
import { ThemeChoice } from './theme-choice';
import { Wordmark } from './wordmark';

const pages: [href: string, name: keyof typeof en, icon: IconName][] = [
  ['/operator', 'operatorConsole', 'steps'],
  ['/operator/businesses', 'bizTitle', 'building'],
  ['/operator/plans', 'opsPlans', 'coins'],
  ['/operator/approvals', 'plApprovals', 'shield'],
  ['/operator/delivery', 'plDelivery', 'route'],
  ['/operator/assistants', 'plAssistants', 'plug'],
  ['/operator/policy', 'plPolicy', 'draft'],
  ['/operator/pages', 'pagesTitle', 'globe'],
  ['/operator/look', 'platformLook', 'palette'],
  ['/operator/examples', 'examplesTitle', 'check'],
  ['/operator/device', 'thisDevice', 'bell'],
  ['/operator/learn', 'learn', 'learn'],
];

/** A lesson has an address of its own below Learn. Every other page is one address. */
const isHere = (href: string, path: string) =>
  href === path || (href === '/operator/learn' && path.startsWith(`${href}/`));

/** The way between the pages of the console: a column beside them, and one button above them on a phone. */
function ConsoleNav() {
  const t = useText();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [, name, icon] = pages.find(([href]) => isHere(href, path)) ?? pages[0];
  return (
    <nav className="console-nav" aria-label={t.consolePages}>
      <button
        type="button"
        className="console-here"
        aria-expanded={open}
        aria-controls="console-pages"
        onClick={() => setOpen(!open)}
      >
        <Icon name={icon} />
        <span>{t[name] as string}</span>
        <Icon name="chevron" size={20} />
      </button>
      <ul id="console-pages" data-open={open || undefined}>
        {pages.map(([href, label, drawing]) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={isHere(href, path) ? 'page' : undefined}
              onClick={() => setOpen(false)}
            >
              {isHere(href, path) && <m.span layoutId="console-here" className="console-mark" />}
              <Icon name={drawing} />
              <span>{t[label] as string}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** What every page of the service console stands in. Someone who does not run the service sees no page behind it. */
export function ConsoleFrame({
  title,
  note,
  denied = false,
  bare = false,
  children,
}: {
  title?: string;
  note?: ReactNode;
  denied?: boolean;
  /** The content brings its own heading. */
  bare?: boolean;
  children: ReactNode;
}) {
  const t = useText();
  const { locale, setLocale } = usePreferences();
  const { flags, snapshot, notice, bad, notify, run, busy } = useSession();
  // Where accounts are real, the console opens only to somebody with an authenticator.
  const locked = (flags.emailRecovery || flags.links) && !!snapshot && !snapshot.rights.enrolled;
  const signOut = useSignOut();
  useEffect(() => {
    if (!notice || bad) return;
    const timer = window.setTimeout(() => notify(undefined), 6000);
    return () => window.clearTimeout(timer);
  }, [notice, bad, notify]);
  return (
    <div className={`console ${denied ? 'is-denied' : ''}`}>
      <header className="console-head">
        <Wordmark business={null} named />
        <div className="row">
          {snapshot?.active && (
            <Link className="button quiet with-icon" href="/today">
              <Icon name="back" size={20} />
              {t.backToWork}
            </Link>
          )}
          <ThemeChoice compact />
          <button className="quiet" onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}>
            {t.language}
          </button>
          <button className="text with-icon" disabled={busy} onClick={() => void run(signOut)}>
            <Icon name="leave" size={20} />
            {t.signOut}
          </button>
        </div>
      </header>
      {denied ? (
        <main id="main">
          <h1 className="sr-only">{t.operatorConsole}</h1>
          <Empty icon="lock" title={t.operatorDenied} />
        </main>
      ) : (
        <>
          <ConsoleNav />
          <main id="main">
            {locked ? (
              <Page title={t.operatorConsole}>
                <AuthenticatorSettings operator />
              </Page>
            ) : bare ? (
              children
            ) : (
              <Page title={title ?? t.operatorConsole} note={note}>
                {children}
              </Page>
            )}
          </main>
        </>
      )}
      <div className={`toast ${notice ? 'is-shown' : ''} ${bad ? 'is-bad' : ''}`}>
        <p role="status">{notice ? t[notice] : ''}</p>
        {notice && (
          <button className="text" aria-label={t.dismiss} onClick={() => notify(undefined)}>
            {t.close}
          </button>
        )}
      </div>
    </div>
  );
}
