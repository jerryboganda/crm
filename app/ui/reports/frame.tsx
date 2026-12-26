'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { can } from '../../../src/permissions';
import type { CampaignNames } from '../../../src/reports/campaigns';
import type { Journey } from '../../../src/reports/filters';
import type { Measure } from '../../../src/reports/records';
import { journeyLabels } from '../../../src/reports/words';
import type { en } from '../../language';
import { useChoices } from '../choices';
import { localOf, zoneName } from '../clock';
import { load, useRecord } from '../data';
import { Export } from '../export';
import { Page } from '../frame';
import { fill, useChannelName, usePreferences, useText } from '../preferences';
import { useFormats, useWorkspace } from '../session';
import { ThreadLoader } from '../thread-line';
import { Wordmark } from '../wordmark';

type Label = keyof typeof en;
export function useFamily() {
  const t = useText();
  return (family: string) =>
    Object.hasOwn(journeyLabels, family) ? t[journeyLabels[family as Journey]] : family;
}

const tabs = [
  { href: '/overview', label: 'repWhole', file: 'overview' },
  { href: '/overview/team', label: 'repTeam', file: 'staff' },
  { href: '/overview/results', label: 'resTitle' },
  { href: '/overview/campaigns', label: 'repCampaigns', file: 'campaigns' },
  { href: '/overview/stalled', label: 'repStalled', file: 'stalled' },
  { href: '/overview/losses', label: 'repLosses', file: 'losses' },
] as const satisfies { href: string; label: Label; file?: string }[];

const narrowing = ['channel', 'team', 'staff', 'product', 'source', 'campaign'] as const;
const known = ['days', 'from', 'through', 'compare', ...narrowing] as const;
const presets = [
  [7, 'rep7'],
  [30, 'rep30'],
  [90, 'rep90'],
] as const;
const dayMs = 86_400_000;
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

/** The chosen days and filters, for the server and for links that must keep them. */
export function useReportQuery() {
  const { active } = useWorkspace();
  const { chosen, choose } = useChoices(known);
  const own = chosen.days === 'own';
  const today = localOf(Date.now(), active.time_zone).slice(0, 10);
  const length = presets.find(([days]) => String(days) === chosen.days)?.[0] ?? 7;
  const from = own ? chosen.from : dayOf(Date.parse(today) - (length - 1) * dayMs);
  const through = own ? chosen.through : today;
  const days = (Date.parse(through) - Date.parse(from)) / dayMs + 1;
  const valid = days >= 1 && days <= 366;
  const grain = days > 31 ? 'week' : 'day';
  const query = new URLSearchParams({ from, through, grain });
  for (const name of narrowing) if (chosen[name]) query.set(name, chosen[name]);
  const kept = new URLSearchParams();
  for (const name of known) if (chosen[name]) kept.set(name, chosen[name]);
  return { chosen, choose, own, from, through, grain, valid, query, kept };
}
export type ReportQuery = ReturnType<typeof useReportQuery>;

/** Where the rows behind a number are listed, under the same filters. */
export function useRecordsLink({ query }: Pick<ReportQuery, 'query'>) {
  const path = usePathname();
  return (measure: Measure, more: Record<string, string> = {}) => {
    const link = new URLSearchParams(query);
    for (const [name, value] of Object.entries({ ...more, measure, back: path.split('/')[2] ?? '' }))
      if (value) link.set(name, value);
    return `/overview/records?${link}`;
  };
}

/** Loads a report once, then at most once a minute while messages keep arriving. */
export function useReport<T>(path: string | null) {
  const { active, version, cache } = useWorkspace();
  const [failed, setFailed] = useState<string>();
  const [, show] = useState(0);
  const request = useRef<AbortController>(undefined);
  const loaded = useRef(0);
  const last = useRef<T>(undefined);
  const look = useCallback(() => {
    if (!path) return;
    request.current?.abort();
    const mine = (request.current = new AbortController());
    load<T>(path, active.id, mine.signal)
      .then((fresh) => {
        if (mine.signal.aborted) return;
        loaded.current = Date.now();
        cache.set(path, fresh);
        setFailed(undefined);
      })
      .catch(() => {
        if (!mine.signal.aborted) setFailed(path);
      })
      .finally(() => {
        if (mine.signal.aborted) return;
        request.current = undefined;
        show((count) => count + 1);
      });
  }, [path, active.id, cache]);
  useEffect(() => {
    loaded.current = 0;
    look();
    return () => request.current?.abort();
  }, [look]);
  useEffect(() => {
    if (loaded.current && !request.current && Date.now() - loaded.current > 60_000) look();
  }, [version, look]);

  const value = path ? (cache.get(path) as T | undefined) : undefined;
  if (value) last.current = value;
  return {
    /** The last figures stay on screen while the next ones load, so the page does not jump. */
    value: value ?? last.current,
    current: !!value,
    failed: !!path && failed === path,
    look,
  };
}

/** Moves the row sideways only, so coming back to a page keeps its place. */
function showTab(tab: HTMLElement | null) {
  if (!tab?.parentElement) return;
  const [own, row] = [tab.getBoundingClientRect(), tab.parentElement.getBoundingClientRect()];
  tab.parentElement.scrollLeft += own.left + own.width / 2 - (row.left + row.width / 2);
}

/** Every report of the business. The chosen days and filters come along to the next one. */
export function ReportTabs({ kept = '' }: { kept?: string }) {
  const t = useText();
  const { active } = useWorkspace();
  const path = usePathname();
  return (
    <nav className="tabs" aria-label={t.overview}>
      {tabs.map(({ href, label }) => (
        <Link
          key={href}
          // This one covers a period of its own.
          href={href === '/overview/results' ? href : `${href}${kept}`}
          aria-current={path === href ? 'page' : undefined}
          // On a phone the row of tabs scrolls, and the open one can start outside it.
          ref={path === href ? showTab : undefined}
        >
          {t[label]}
          {path === href && <m.span layoutId="report-tab" className="tab-line" />}
        </Link>
      ))}
      <Link href="/sales/targets">{t.targetsLink}</Link>
      {can(active, 'export_data') && <Link href="/downloads">{t.filesTitle}</Link>}
    </nav>
  );
}

export function ReportPage({ narrow, children }: { narrow: ReportQuery; children: ReactNode }) {
  const t = useText();
  const { active } = useWorkspace();
  const path = usePathname();
  if (active.role !== 'owner' && active.role !== 'manager')
    return (
      <section className="panel stack">
        <h1>{t.overview}</h1>
        <p>{t.denied}</p>
      </section>
    );
  const kept = narrow.kept.size ? `?${narrow.kept}` : '';
  const compares = path !== '/overview/team' && path !== '/overview/campaigns';
  const dated = path !== '/overview/stalled';
  const tab = tabs.find(({ href }) => href === path);
  const file = tab && 'file' in tab ? tab.file : undefined;
  const query = new URLSearchParams(narrow.query);
  if (!dated) for (const name of ['from', 'through', 'grain']) query.delete(name);
  else if (compares && narrow.chosen.compare) query.set('compare', 'previous');
  return (
    <Page
      title={t.overview}
      note={active.name}
      actions={
        <button className="quiet" onClick={() => window.print()}>
          {t.printReport}
        </button>
      }
    >
      <div className="print-only">
        <Wordmark business={active} />
        {active.logo_id && <span className="small">{t.brand}</span>}
      </div>
      <ReportTabs kept={kept} />
      <Narrow narrow={narrow} compares={compares} dated={dated} />
      {file && (narrow.valid || !dated) && (
        <div className="not-printed">
          <Export kind={file} query={query} />
        </div>
      )}
      {children}
    </Page>
  );
}

type FilterList = {
  name: (typeof narrowing)[number];
  label: Label;
  all: Label;
  options: [id: string, text: string][];
};

/** What each filter offers, and the words for a value the address already holds. */
export function useFilterLists(): FilterList[] {
  const t = useText();
  const { snapshot } = useWorkspace();
  const channelName = useChannelName();
  const { value } = useRecord<CampaignNames>('/api/reports/names');
  // Until the whole lists arrive, the people and teams of today are there.
  const people =
    value?.people ?? snapshot.colleagues.map(({ user_id: id, name }) => ({ id, name, left: false }));
  const teams = value?.teams ?? snapshot.teams.map(({ id, name }) => ({ id, name, archived: false }));
  return [
    {
      name: 'channel',
      label: 'channel',
      all: 'repAllChannels',
      options: snapshot.channels.map((name) => [name, channelName(name)]),
    },
    {
      name: 'team',
      label: 'assignedTeam',
      all: 'repAllTeams',
      options: teams.length
        ? [
            ...teams.map(({ id, name, archived }): [string, string] => [
              id,
              archived ? fill(t.repTeamArchived, { name }) : name,
            ]),
            ['none', t.noTeam],
          ]
        : [],
    },
    {
      name: 'staff',
      label: 'repPerson',
      all: 'anyone',
      options: [
        ...people.map(({ id, name, left }): [string, string] => [
          id,
          left ? fill(t.repPersonLeft, { name }) : name,
        ]),
        ['none', t.repNobody],
      ],
    },
    {
      name: 'product',
      label: 'repByItem',
      all: 'anyItem',
      options: snapshot.products.map(({ id, name }) => [id, name]),
    },
    {
      name: 'source',
      label: 'repSource',
      all: 'repAnySource',
      options: Object.entries(journeyLabels).map(([id, label]) => [id, t[label]]),
    },
    {
      name: 'campaign',
      label: 'repCampaign',
      all: 'repAnyCampaign',
      options: (value?.campaigns ?? []).map(({ id, name }) => [id, name]),
    },
  ];
}

function Narrow({
  narrow,
  compares,
  dated,
}: {
  narrow: ReportQuery;
  compares: boolean;
  /** Whether the report covers the chosen days, and not only what stands now. */
  dated: boolean;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const lists = useFilterLists();
  const { chosen, choose, own, from, through, valid } = narrow;
  const used = narrowing.filter((name) => chosen[name]).length;
  const days = chosen.days || '7';
  // The buttons and lists stay off the paper, which says in words what the figures were narrowed to.
  const picked = lists.flatMap(({ name, label, options }) => {
    const found = options.find(([id]) => id === chosen[name]);
    return found ? [`${t[label]}: ${found[1]}`] : [];
  });
  return (
    <>
      {picked.length > 0 && <p className="print-only">{picked.join(' · ')}</p>}
      <div className="stack tight not-printed">
        {dated && (
          <div className="narrow">
            <div className="switch" role="group" aria-label={t.repPeriod}>
              {presets.map(([length, label]) => (
                <button
                  key={length}
                  aria-pressed={days === String(length)}
                  onClick={() => choose({ days: length === 7 ? '' : String(length), from: '', through: '' })}
                >
                  {t[label]}
                </button>
              ))}
              <button aria-pressed={own} onClick={() => choose({ days: 'own', from, through })}>
                {t.repOwnDates}
              </button>
            </div>
            {compares && (
              <label>
                <input
                  type="checkbox"
                  checked={!!chosen.compare}
                  onChange={(event) => choose({ compare: event.target.checked ? 'previous' : '' })}
                />
                {t.repCompare}
              </label>
            )}
          </div>
        )}
        {dated && own && (
          <div className="fields">
            <label>
              {t.repFrom}
              <input
                type="date"
                value={from}
                max={through || undefined}
                aria-describedby={valid ? undefined : 'period-error'}
                onChange={(event) => choose({ from: event.target.value })}
              />
            </label>
            <label>
              {t.repThrough}
              <input
                type="date"
                value={through}
                min={from || undefined}
                aria-describedby={valid ? undefined : 'period-error'}
                onChange={(event) => choose({ through: event.target.value })}
              />
            </label>
          </div>
        )}
        {dated && !valid && (
          <p id="period-error" role="alert" className="is-late">
            {t.repPeriodError}
          </p>
        )}
        <details>
          <summary>
            {t.repMore}
            {used > 0 && ` (${count(used)})`}
          </summary>
          <div className="fields">
            {lists
              .filter(({ options }) => options.length)
              .map(({ name, label, all, options }) => (
                <label key={name}>
                  {t[label]}
                  <select value={chosen[name]} onChange={(event) => choose({ [name]: event.target.value })}>
                    <option value="">{t[all]}</option>
                    {options.map(([id, text]) => (
                      <option key={id} value={id}>
                        {text}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
          </div>
        </details>
        {used > 0 && (
          <div>
            <button
              className="text"
              onClick={() => choose(Object.fromEntries(narrowing.map((name) => [name, ''])))}
            >
              {t.clearChoices}
            </button>
          </div>
        )}
      </div>
    </>
  );
}

export function useDays() {
  const { locale } = usePreferences();
  // These are days on a calendar, not moments, so the reader's own zone must not move them.
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  return (day: string) => format.format(new Date(`${day}T00:00:00Z`));
}

/** A share of people or replies, rounded down so that 99.9% never reads as all of them. */
export function useShare() {
  const { locale } = usePreferences();
  const format = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
  return (part: number, whole: number) => format.format(Math.floor((part * 1000) / whole) / 1000);
}

export function ReportStatus({
  report,
  failed,
  retry,
}: {
  /** Without days it is a report of what stands now, which says so itself. */
  report?: { from?: string; through?: string; generatedAt: string; timeZone: string };
  failed: boolean;
  retry: () => void;
}) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const day = useDays();
  return (
    <>
      {failed && (
        <div role="alert" className="row">
          <p>{t.repLoadError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!report && !failed && <ThreadLoader label={t.loading} />}
      {report?.from && report.through && (
        <p className="muted small">
          {report.from === report.through
            ? day(report.from)
            : fill(t.repSpan, { from: day(report.from), through: day(report.through) })}
          {' · '}
          {fill(t.repAsOf, { time: date(report.generatedAt), zone: zoneName(report.timeZone, locale) })}
        </p>
      )}
    </>
  );
}

/** Below this many answers, one more could move a share by several points. */
export const enough = 30;
