'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Calls } from './calls';
import { CareBanner } from './care';
import { Checkout } from './checkout';
import { useClearRead, useSignOut } from './device';
import { Icon, type IconName } from './icons';
import { Jump, useJump } from './jump';
import { useLearning } from './learn/progress';
import { Spotlight } from './learn/spotlight';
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
  const jump = useJump();
  const { slim, setSlim, locale } = usePreferences();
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
  const teaches = useLearning().all.length > 0;
  const alerts = snapshot.notices.length + snapshot.linkNotices.length + snapshot.removals.length;
  /** `first` starts a new group. */
  const links: { href: string; name: RailName; count?: number; first?: boolean }[] = [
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
    { href: '/sales', name: 'sales', first: sells },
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
    ...(teaches ? ([{ href: '/learn', name: 'learn', first: true }] as const) : []),
    { href: '/settings', name: 'settings', first: !teaches },
  ];
  const pages = [
    ...links.map(({ href, name }) => ({ href, name: t[name], icon: name })),
    ...(leads
      ? ([
          { href: '/overview/team', name: t.repTeam, icon: 'chart' },
          { href: '/overview/results', name: t.resTitle, icon: 'target' },
          { href: '/overview/campaigns', name: t.repCampaigns, icon: 'megaphone' },
          { href: '/overview/stalled', name: t.repStalled, icon: 'clock' },
          { href: '/overview/losses', name: t.repLosses, icon: 'chart' },
          { href: '/review', name: t.reviewTitle, icon: 'star' },
        ] as const)
      : []),
  ];

  const switcher = (id: string) => (
    <label>
      <span>{t.workspace}</span>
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

  const section = links.find(
    ({ name }) =>
      path.startsWith(`/${name}`) ||
      (name === 'overview' && path.startsWith('/review')) ||
      (name === (leads ? 'overview' : 'sales') && path.startsWith('/downloads')),
  )?.name;
  /** On a phone these stand under More, which then speaks for them. */
  const folded = new Set<RailName>([
    ...(sells ? (['today', 'sales'] as const) : []),
    ...(['cases', 'comments', 'overview', 'learn', 'settings'] as const),
  ]);
  const waiting = links.filter(({ name, count }) => !!count && folded.has(name));

  return (
    <div className="shell">
      <a className="skip" href="#main">
        {t.skip}
      </a>
      <aside className={`rail ${sells ? 'sells' : ''}`}>
        <Wordmark business={active} named={!!flags.place} />
        {!flags.place && switcher('rail-workspace')}
        <button className="jump-open" onClick={jump} title={slim ? t.jumpOpen : undefined}>
          <Icon name="search" size={20} />
          <span>{t.jumpOpen}</span>
          <kbd aria-hidden="true">Ctrl K</kbd>
        </button>
        <nav aria-label={t.mainNavigation}>
          {links.map(({ href, name, count, first }) => {
            const here = name === section;
            return (
              <Link
                key={name}
                href={href}
                aria-current={here ? 'page' : undefined}
                className={`tab tab-${name}`}
                data-first={first || undefined}
                title={slim ? t[name] : undefined}
                onClick={() => notify(undefined)}
              >
                {here && <m.span layoutId="here" className="tab-here" />}
                <Icon name={name} />
                <span>{t[name]}</span>
                {!!count && (
                  <span className="tab-count">
                    <span className="sr-only">{t[counted[name] ?? 'unread']}: </span>
                    <Rolling value={count} />
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        <button
          className="tab tab-more"
          popoverTarget="account"
          aria-current={section && folded.has(section) ? 'true' : undefined}
        >
          {section && folded.has(section) && <span className="tab-here" />}
          <Icon name="more" />
          <span>{t.more}</span>
          {waiting.length > 0 && (
            <span className="tab-count">
              {/* One number for the eye, and what it is made of for the ear. */}
              <span className="sr-only">
                {waiting
                  .map(({ name, count }) => `${t[name]}: ${new Intl.NumberFormat(locale).format(count!)}`)
                  .join(', ')}
              </span>
              <span aria-hidden="true">
                <Rolling value={waiting.reduce((sum, { count }) => sum + count!, 0)} />
              </span>
            </span>
          )}
        </button>
        <div className="rail-foot">
          <button className="rail-account" popoverTarget="account" aria-label={t.account} title={t.account}>
            <Icon name="user" />
            <span aria-hidden="true">{t.accountShort}</span>
          </button>
          <button
            className="icon-button rail-width"
            aria-label={slim ? t.railWide : t.railNarrow}
            title={slim ? t.railWide : t.railNarrow}
            onClick={() => setSlim(!slim)}
          >
            <Icon name="rail" size={20} />
          </button>
        </div>
      </aside>
      <Account
        switcher={!flags.place && switcher('account-workspace')}
        sells={sells}
        leads={leads}
        teaches={teaches}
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
      <Jump pages={pages} />
      <Spotlight />
      <NewNotice key={active.id} open={/^\/inbox\/([^/]+)/.exec(path)?.[1]} />
      <Calls key={`calls-${active.id}`} />
      <Toast />
    </div>
  );
}

type RailName = Extract<
  IconName,
  | 'today'
  | 'inbox'
  | 'tasks'
  | 'comments'
  | 'customers'
  | 'cases'
  | 'sales'
  | 'shift'
  | 'overview'
  | 'learn'
  | 'settings'
>;

/** What the number beside a page counts, for a screen reader. */
const counted = {
  today: 'alerts',
  tasks: 'tasksDue',
  cases: 'casesMine',
  comments: 'commentsToAnswer',
  shift: 'shiftWaiting',
} as Partial<Record<RailName, 'alerts' | 'tasksDue' | 'casesMine' | 'commentsToAnswer' | 'shiftWaiting'>>;

function Account({
  switcher,
  sells,
  leads,
  teaches,
  alerts,
}: {
  switcher: ReactNode;
  sells: boolean;
  leads: boolean;
  teaches: boolean;
  alerts: number;
}) {
  const t = useText();
  const { locale, setLocale } = usePreferences();
  const { flags, snapshot, run, busy } = useWorkspace();
  const signOut = useSignOut();
  const jump = useJump();
  const box = useRef<HTMLDivElement>(null);
  const close = () => box.current?.hidePopover();
  return (
    <div id="account" popover="auto" ref={box} className="account stack" role="group" aria-label={t.account}>
      {switcher && <div className="account-switcher">{switcher}</div>}
      <div className="account-extra">
        <button
          className="menu-action"
          onClick={() => {
            close();
            jump();
          }}
        >
          <Icon name="search" size={20} />
          {t.jumpOpen}
        </button>
        {sells && (
          <>
            <Link href="/today" className="line-link" onClick={close}>
              <Icon name="today" size={20} />
              <span>
                {t.today}
                {alerts > 0 && ` · ${t.alerts}: ${new Intl.NumberFormat(locale).format(alerts)}`}
              </span>
            </Link>
            <Link href="/sales" className="line-link" onClick={close}>
              <Icon name="sales" size={20} />
              {t.sales}
            </Link>
            <Link href="/cases" className="line-link" onClick={close}>
              <Icon name="cases" size={20} />
              <span>
                {t.cases}
                {!!snapshot.cases.count &&
                  ` · ${t.casesMine}: ${new Intl.NumberFormat(locale).format(snapshot.cases.count)}`}
              </span>
            </Link>
          </>
        )}
        {snapshot.comments?.on && (
          <Link href="/comments" className="line-link" onClick={close}>
            <Icon name="comments" size={20} />
            {snapshot.comments.waiting
              ? fill(t.commentsWaiting, {
                  count: new Intl.NumberFormat(locale).format(snapshot.comments.waiting),
                })
              : t.comments}
          </Link>
        )}
        {leads && (
          <Link href="/overview" className="line-link" onClick={close}>
            <Icon name="overview" size={20} />
            {t.overview}
          </Link>
        )}
        {teaches && (
          <Link href="/learn" className="line-link" onClick={close}>
            <Icon name="learn" size={20} />
            {t.learn}
          </Link>
        )}
        <Link href="/settings" className="line-link" onClick={close}>
          <Icon name="settings" size={20} />
          {t.settings}
        </Link>
      </div>
      <Link href="/settings/device" className="line-link" onClick={close}>
        <Icon name="device" size={20} />
        {t.thisDevice}
      </Link>
      <ThemeChoice />
      <button className="menu-action" onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}>
        <Icon name="language" size={20} />
        {t.language}
      </button>
      {!flags.place && (
        <Link href="/setup/new" className="line-link" onClick={close}>
          <Icon name="plus" size={20} />
          {t.newWorkspace}
        </Link>
      )}
      {!flags.place && snapshot.rights.operator && (
        <Link href="/operator" className="line-link" onClick={close}>
          <Icon name="shield" size={20} />
          {t.operatorConsole}
        </Link>
      )}
      <button className="menu-action" disabled={busy} onClick={() => void run(signOut)}>
        <Icon name="leave" size={20} />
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
      <Icon key={notice} name={bad ? 'alert' : 'check'} />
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
