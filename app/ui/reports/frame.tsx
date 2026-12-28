'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { can } from '../../../src/permissions';
import type { CampaignNames } from '../../../src/reports/campaigns';
import type { Journey } from '../../../src/reports/filters';
import type { Measure } from '../../../src/reports/records';
import { journeyLabels } from '../../../src/reports/words';
import type { en } from '../../language';
import { useChoices } from '../choices';
import { dayPlus, localOf, zoneName } from '../clock';
import { load, useRecord } from '../data';
import { Empty } from '../empty';
import { Export } from '../export';
import { Fold } from '../fold';
import { initials, Page } from '../frame';
import { Icon, type IconName } from '../icons';
import { LoadFault } from '../load-fault';
import { DateRange } from '../period';
import { fill, useChannelName, usePreferences, useText } from '../preferences';
import { useFormats, useWorkspace } from '../session';
import { ThreadLoader } from '../thread-line';
import { FilterChips, Segmented } from '../toolbar';
import { Wordmark } from '../wordmark';

type Label = keyof typeof en;
export function useFamily() {
  const t = useText();
  return (family: string) =>
    Object.hasOwn(journeyLabels, family) ? t[journeyLabels[family as Journey]] : family;
}

const tabs = [
  { href: '/overview', label: 'repWhole', ask: 'repAskWhole', file: 'overview' },
  { href: '/overview/team', label: 'repTeam', ask: 'repAskTeam', file: 'staff' },
  { href: '/overview/results', label: 'resTitle', ask: 'repAskResults' },
  { href: '/overview/campaigns', label: 'repCampaigns', ask: 'repAskCampaigns', file: 'campaigns' },
  { href: '/overview/stalled', label: 'repStalled', ask: 'repAskStalled', file: 'stalled' },
  { href: '/overview/losses', label: 'repLosses', ask: 'repAskLosses', file: 'losses' },
] as const satisfies { href: string; label: Label; ask: Label; file?: string }[];

const narrowing = ['channel', 'team', 'staff', 'product', 'source', 'campaign'] as const;
const known = ['days', 'from', 'through', 'compare', ...narrowing] as const;
const presets = [
  [7, 'rep7'],
  [30, 'rep30'],
  [90, 'rep90'],
] as const;
const dayMs = 86_400_000;

/** The chosen days and filters, for the server and for links that must keep them. */
export function useReportQuery() {
  const { active } = useWorkspace();
  const { chosen, choose } = useChoices(known);
  const own = chosen.days === 'own';
  const today = localOf(Date.now(), active.time_zone).slice(0, 10);
  const length = presets.find(([days]) => String(days) === chosen.days)?.[0] ?? 7;
  const from = own ? chosen.from : dayPlus(today, 1 - length);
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

/** Every report of the business. The chosen days and filters come along to the next one. */
export function ReportTabs({ kept = '' }: { kept?: string }) {
  const t = useText();
  const { active } = useWorkspace();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const here = tabs.find(({ href }) => href === path);
  return (
    <nav
      className={`tabs report-tabs ${open ? 'is-open' : ''}`}
      aria-label={t.overview}
      onKeyDown={(event) => event.key === 'Escape' && setOpen(false)}
    >
      {/* Eight names do not fit on a phone, so there they unfold under the one that is open. */}
      <button type="button" className="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>
          <span className="muted">{t.fileReport}: </span>
          {here && t[here.label]}
        </span>
        <Icon name="chevron" size={20} />
      </button>
      {tabs.map(({ href, label }) => (
        <Link
          key={href}
          // This one covers a period of its own.
          href={href === '/overview/results' ? href : `${href}${kept}`}
          aria-current={path === href ? 'page' : undefined}
          onClick={() => setOpen(false)}
        >
          {t[label]}
          {path === href && <m.span layoutId="report-tab" className="tab-line" />}
        </Link>
      ))}
      {/* These two leave the reports, so they stand apart from them. */}
      <Link href="/sales/targets" className="is-out">
        <Icon name="target" size={18} />
        {t.targetsLink}
      </Link>
      {can(active, 'export_data') && (
        <Link href="/downloads" className="is-out">
          <Icon name="download" size={18} />
          {t.filesTitle}
        </Link>
      )}
    </nav>
  );
}

/** A page that is not for this person. */
export function NotForYou({ title }: { title: string }) {
  const t = useText();
  return (
    <section className="panel stack">
      <h1>{title}</h1>
      <Empty icon="lock" title={t.denied} />
    </section>
  );
}

/** One question of a report and its answer, on a panel of its own. */
export function Block({
  title,
  label,
  icon,
  note,
  end,
  className = '',
  children,
}: {
  title?: ReactNode;
  /** The name of a panel without a heading. */
  label?: string;
  icon?: IconName;
  note?: ReactNode;
  /** What stands at the end of the heading, such as a choice of what is shown. */
  end?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`panel stack ${className}`} aria-label={label}>
      {title && (
        <div className="panel-head">
          <div className="block-title">
            <h2>
              {icon && <Icon name={icon} size={20} />}
              {title}
            </h2>
            {note && <p className="small muted">{note}</p>}
          </div>
          {end}
        </div>
      )}
      {children}
    </section>
  );
}

/** The ground of a cell in a grid of counts: the more, the darker. The number itself always stands in it. */
export const shade = (value: number, most: number) =>
  ({ '--share': most ? value / most : 0 }) as CSSProperties;

/** What a list was narrowed to, in one line of names and values. */
export function Applied({
  facts,
  children,
}: {
  facts: (readonly [label: string, value: string])[];
  children?: ReactNode;
}) {
  if (!facts.length && !children) return null;
  return (
    <div className="applied">
      {children}
      {facts.length > 0 && (
        <dl className="facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <bdi>{value}</bdi>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** The first letters of a customer, or a lock for one whose chat the reader may not open. */
export function Face({ name }: { name: string | null }) {
  return (
    <span className="avatar" aria-hidden="true">
      {name === null ? <Icon name="lock" size={18} /> : initials(name)}
    </span>
  );
}

export function PrintButton() {
  const t = useText();
  return (
    <button type="button" className="quiet not-printed" onClick={() => window.print()}>
      <Icon name="print" size={20} />
      {t.printReport}
    </button>
  );
}

export function ReportPage({ narrow, children }: { narrow: ReportQuery; children: ReactNode }) {
  const t = useText();
  const { active } = useWorkspace();
  const path = usePathname();
  if (active.role !== 'owner' && active.role !== 'manager') return <NotForYou title={t.overview} />;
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
      note={tab && t[tab.ask]}
      actions={
        <div className="actions">
          {file && (narrow.valid || !dated) && <Export kind={file} query={query} />}
          <PrintButton />
        </div>
      }
    >
      <div className="print-only">
        <Wordmark business={active} />
        {active.logo_id && <span className="small">{t.brand}</span>}
        {/* Whose figures these are, when the mark above is the service's own. */}
        {!active.logo_id && <strong>{active.name}</strong>}
      </div>
      <ReportTabs kept={kept} />
      <Narrow narrow={narrow} compares={compares} dated={dated} />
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
  const days = chosen.days || '7';
  // The buttons and lists stay off the paper, which says in words what the figures were narrowed to.
  const picked = lists.flatMap(({ name, label, options }) => {
    if (!chosen[name]) return [];
    // An old link may name something that has left the list. It still narrows, so it still has to be seen.
    const found = options.find(([id]) => id === chosen[name]);
    return [
      {
        id: name,
        name: found ? `${t[label]}: ${found[1]}` : t[label],
        onRemove: () => choose({ [name]: '' }),
      },
    ];
  });
  return (
    <>
      {picked.length > 0 && <p className="print-only">{picked.map(({ name }) => name).join(' · ')}</p>}
      <div className="stack tight not-printed">
        <div className="report-bar">
          {dated && (
            <Segmented
              label={t.repPeriod}
              value={own ? 'own' : days}
              options={[
                ...presets.map(([length, label]) => ({ value: String(length), label: t[label] })),
                { value: 'own', label: t.repOwnDates },
              ]}
              onChange={(next) =>
                choose(
                  next === 'own'
                    ? { days: 'own', from, through }
                    : { days: next === '7' ? '' : next, from: '', through: '' },
                )
              }
            />
          )}
          {dated && own && (
            <DateRange
              from={from}
              through={through}
              onChange={choose}
              fault={valid ? undefined : t.repPeriodError}
            />
          )}
          {dated && compares && (
            <label className="toggle is-switch">
              <input
                type="checkbox"
                checked={!!chosen.compare}
                onChange={(event) => choose({ compare: event.target.checked ? 'previous' : '' })}
              />
              {t.repCompare}
            </label>
          )}
          <Fold
            icon="filter"
            className="filters"
            label={
              <>
                <span>{t.repMore}</span>
                {picked.length > 0 && (
                  <span className="count" aria-hidden="true">
                    {count(picked.length)}
                  </span>
                )}
              </>
            }
          >
            <div className="fields">
              {lists
                .filter(({ options }) => options.length)
                .map(({ name, label, all, options }) => (
                  <label key={name}>
                    {t[label]}
                    <select value={chosen[name]} onChange={(event) => choose({ [name]: event.target.value })}>
                      <option value="">{t[all]}</option>
                      {chosen[name] && !options.some(([id]) => id === chosen[name]) && (
                        <option value={chosen[name]}>{t.repGone}</option>
                      )}
                      {options.map(([id, text]) => (
                        <option key={id} value={id}>
                          {text}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
            </div>
          </Fold>
        </div>
        <FilterChips items={picked}>
          <button
            type="button"
            className="text"
            onClick={() => choose(Object.fromEntries(narrowing.map((name) => [name, ''])))}
          >
            {t.clearChoices}
          </button>
        </FilterChips>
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
      {failed && <LoadFault label={t.repLoadError} onRetry={retry} />}
      {!report && !failed && <ThreadLoader label={t.loading} />}
      {report?.from && report.through && (
        <p className="muted small as-of">
          <Icon name="clock" size={16} />
          <span>
            {report.from === report.through
              ? day(report.from)
              : fill(t.repSpan, { from: day(report.from), through: day(report.through) })}
            {' · '}
            {fill(t.repAsOf, { time: date(report.generatedAt), zone: zoneName(report.timeZone, locale) })}
          </span>
        </p>
      )}
    </>
  );
}

/** Below this many answers, one more could move a share by several points. */
export const enough = 30;
