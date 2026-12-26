'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { CareBanner } from './care';
import { Checkout } from './checkout';
import { useClearRead, useSignOut } from './device';
import { Icon, type IconName } from './icons';
import { useKeyboardRoom } from './keyboard';
import { NewNotice } from './notices';
import { fill, usePreferences, useText } from './preferences';
import { Rolling } from './rolling';
import { inboxPlace, useWorkspace } from './session';
import { ShiftStrip, useSignsOfLife } from './shift';
import { SupportBanner } from './support';
import { ThemeChoice } from './theme-choice';
import { useAccent, Wordmark } from './wordmark';

export function Shell({ children }: { children: ReactNode }) {
  const t = useText();
  const { active, snapshot, flags, line, notify } = useWorkspace();
  const path = usePathname();
  const router = useRouter();
  const [inbox, setInbox] = useState('/inbox');
  useAccent(active.accent);
  useClearRead();
  useSignsOfLife();
  useKeyboardRoom();

  useEffect(() => {
    // Back at the inbox, its link clears the selection. Elsewhere it returns to the open conversation.
    setInbox(path.startsWith('/inbox') ? '/inbox' : (sessionStorage.getItem(inboxPlace) ?? '/inbox'));
  }, [path, active.id]);

  const sells = active.role !== 'finance';
  const leads = active.role === 'owner' || active.role === 'manager';
  const { attendance } = snapshot;
  const alerts = snapshot.notices.length + snapshot.linkNotices.length + snapshot.removals.length;
  const links: { href: string; name: IconName; count?: number }[] = [
    {
      href: '/today',
      name: 'today',
      count: alerts,
    },
    ...(sells
      ? ([
          { href: inbox, name: 'inbox', count: snapshot.counts?.unanswered },
          {
            href: '/tasks',
            name: 'tasks',
            count: snapshot.counts ? snapshot.counts.overdue + snapshot.counts.due : 0,
          },
          ...(snapshot.comments?.on
            ? [{ href: '/comments', name: 'comments', count: snapshot.comments.waiting } as const]
            : []),
          { href: '/customers', name: 'customers' },
          { href: '/cases', name: 'cases', count: snapshot.cases.count },
        ] as const)
      : []),
    { href: '/sales', name: 'sales' },
    ...(attendance
      ? ([
          {
            href: '/shift',
            name: 'shift',
            count: attendance.toDecide + (attendance.forgotten ? 1 : 0),
          },
        ] as const)
      : []),
    ...(leads ? ([{ href: '/overview', name: 'overview' }] as const) : []),
    { href: '/settings', name: 'settings' },
  ];

  const switcher = (id: string) => (
    <label>
      {t.workspace}
      <select
        id={id}
        value={active.id}
        onChange={(event) => {
          notify(undefined);
          sessionStorage.removeItem(inboxPlace);
          setInbox('/inbox');
          // The address names the business before it opens, so nothing asks it for a page of the other one.
          router.push(`/today?workspace=${encodeURIComponent(event.target.value)}`);
        }}
      >
        {snapshot.workspaces.map(({ id: key, name }) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="shell">
      <a className="skip" href="#main">
        {t.skip}
      </a>
      <aside className={`rail ${sells ? 'sells' : ''}`}>
        <Wordmark business={active} named={!!flags.place} />
        {!flags.place && switcher('rail-workspace')}
        <nav aria-label={t.mainNavigation}>
          {links.map(({ href, name, count }) => {
            const here =
              path.startsWith(`/${name}`) ||
              (name === 'overview' && path.startsWith('/review')) ||
              (name === (leads ? 'overview' : 'sales') && path.startsWith('/downloads'));
            return (
              <Link
                key={name}
                href={href}
                aria-current={here ? 'page' : undefined}
                className={`tab tab-${name}`}
                onClick={() => notify(undefined)}
              >
                {here && <m.span layoutId="here" className="tab-here" />}
                <Icon name={name} />
                <span>{t[name]}</span>
                {!!count && (
                  <span className="tab-count">
                    <span className="sr-only">
                      {name === 'today'
                        ? t.alerts
                        : name === 'tasks'
                          ? t.tasksDue
                          : name === 'cases'
                            ? t.casesMine
                            : name === 'comments'
                              ? t.commentsToAnswer
                              : name === 'shift'
                                ? t.shiftWaiting
                                : t.unread}
                      :{' '}
                    </span>
                    <Rolling value={count} />
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        <button className="tab tab-more" popoverTarget="account">
          <Icon name="more" />
          <span>{t.more}</span>
          {sells && alerts > 0 && (
            <span className="tab-count">
              <span className="sr-only">{t.alerts}: </span>
              <Rolling value={alerts} />
            </span>
          )}
        </button>
        <button className="rail-account" popoverTarget="account">
          {t.account}
        </button>
      </aside>
      <Account
        switcher={!flags.place && switcher('account-workspace')}
        sells={sells}
        leads={leads}
        alerts={alerts}
      />
      <main id="main" tabIndex={-1} className="content">
        <div className="line-place" role="status">
          {line !== 'ok' && (
            <p className="line-state">{line === 'offline' ? t.lineOffline : t.lineReconnecting}</p>
          )}
        </div>
        <SupportBanner />
        <CareBanner />
        <ShiftStrip />
        {flags.demo && <span className="demo">{t.demo}</span>}
        {children}
      </main>
      <Suspense>
        <Checkout />
      </Suspense>
      <NewNotice key={active.id} open={/^\/inbox\/([^/]+)/.exec(path)?.[1]} />
      <Toast />
    </div>
  );
}

function Account({
  switcher,
  sells,
  leads,
  alerts,
}: {
  switcher: ReactNode;
  sells: boolean;
  leads: boolean;
  alerts: number;
}) {
  const t = useText();
  const { locale, setLocale } = usePreferences();
  const { flags, snapshot, run, busy } = useWorkspace();
  const signOut = useSignOut();
  const box = useRef<HTMLDivElement>(null);
  const close = () => box.current?.hidePopover();
  return (
    <div id="account" popover="auto" ref={box} className="account stack" role="group" aria-label={t.account}>
      <div className="account-extra stack">
        {switcher}
        {sells && (
          <>
            <Link href="/today" className="line-link" onClick={close}>
              {t.today}
              {alerts > 0 && ` · ${t.alerts}: ${new Intl.NumberFormat(locale).format(alerts)}`}
            </Link>
            <Link href="/sales" className="line-link" onClick={close}>
              {t.sales}
            </Link>
            <Link href="/cases" className="line-link" onClick={close}>
              {t.cases}
            </Link>
          </>
        )}
        {snapshot.comments?.on && (
          <Link href="/comments" className="line-link" onClick={close}>
            {snapshot.comments.waiting
              ? fill(t.commentsWaiting, {
                  count: new Intl.NumberFormat(locale).format(snapshot.comments.waiting),
                })
              : t.comments}
          </Link>
        )}
        {leads && (
          <Link href="/overview" className="line-link" onClick={close}>
            {t.overview}
          </Link>
        )}
        <Link href="/settings" className="line-link" onClick={close}>
          {t.settings}
        </Link>
      </div>
      <Link href="/settings/device" className="line-link" onClick={close}>
        {t.thisDevice}
      </Link>
      <ThemeChoice />
      <button className="quiet" onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}>
        {t.language}
      </button>
      {!flags.place && (
        <Link href="/setup/new" className="line-link" onClick={close}>
          {t.newWorkspace}
        </Link>
      )}
      {!flags.place && snapshot.rights.operator && (
        <Link href="/operator" className="line-link" onClick={close}>
          {t.operatorConsole}
        </Link>
      )}
      <button className="text" disabled={busy} onClick={() => void run(signOut)}>
        {t.signOut}
      </button>
      {snapshot.attendance?.shift && <p className="hint">{t.shiftKeepsRunning}</p>}
    </div>
  );
}

function Toast() {
  const t = useText();
  const { notice, owner = '', bad, notify, undo, busy } = useWorkspace();
  useEffect(() => {
    if (!notice || bad) return;
    const timer = window.setTimeout(() => notify(undefined), undo ? 20_000 : 6_000);
    return () => window.clearTimeout(timer);
  }, [notice, bad, undo, notify]);
  return (
    <div className={`toast ${notice ? 'is-shown' : ''} ${bad ? 'is-bad' : ''}`}>
      <p role="status">{notice ? fill(t[notice], { name: owner }) : ''}</p>
      {undo && (
        <button className="text" disabled={busy} onClick={undo}>
          {t.undo}
        </button>
      )}
      {notice && (
        <button className="text" aria-label={t.dismiss} onClick={() => notify(undefined)}>
          {t.close}
        </button>
      )}
    </div>
  );
}
