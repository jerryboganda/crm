'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Figure, ResultPeriod } from '../../../src/reports/results';
import { periodOf } from '../../../src/target-periods';
import type { en } from '../../language';
import { useChoices } from '../choices';
import { localOf } from '../clock';
import { Page } from '../frame';
import { fill, useChannelName, useText } from '../preferences';
import { useReadOnly } from '../support';
import { useFormats, useWorkspace } from '../session';
import { ReportTabs, useDays } from './frame';

const periods: Record<ResultPeriod, keyof typeof en> = {
  shift: 'resShift',
  day: 'targetDay',
  week: 'targetWeek',
  month: 'targetMonth',
  own: 'repOwnDates',
};
const isPeriod = (name: string): name is ResultPeriod => Object.hasOwn(periods, name);
const isDay = (day: string) => /^\d{4}-\d\d-\d\d$/.test(day) && !Number.isNaN(Date.parse(day));
const longest = 93;
const dayMs = 86_400_000;

/** The shift, day, week, month or own dates that the address asks for, and what the server and the links need of it. */
export function useResultPeriod() {
  const { active } = useWorkspace();
  const { chosen, choose } = useChoices(['period', 'day', 'from', 'through', 'channel']);
  const period: ResultPeriod = isPeriod(chosen.period) ? chosen.period : 'day';
  const own = period === 'own';
  const today = localOf(Date.now(), active.time_zone).slice(0, 10);
  const day = isDay(chosen.day) ? chosen.day : today;
  const { from, through } = own
    ? { from: chosen.from, through: chosen.through }
    : periodOf(period === 'shift' ? 'day' : period, day);
  const length = (Date.parse(through) - Date.parse(from)) / dayMs + 1;
  const valid = !own || (isDay(from) && isDay(through) && length >= 1 && length <= longest);
  const query = new URLSearchParams(own ? { period, from, through } : { period, day: from });
  if (chosen.channel) query.set('channel', chosen.channel);
  return { period, own, from, through, today, valid, query, chosen, choose };
}
export type Chosen = ReturnType<typeof useResultPeriod>;

/** Where the conversations, orders or follow-ups behind a figure are listed. */
export const listLink = (query: URLSearchParams, figure: Figure, more: Record<string, string> = {}) =>
  `/overview/results/list?${new URLSearchParams({ ...Object.fromEntries(query), figure, ...more })}`;

/** A figure that opens what it counts. A nought counts nothing, so it opens nothing. */
export function Opens({ to, on, children }: { to: string; on: boolean; children: ReactNode }) {
  return on ? (
    <Link href={to} prefetch={false}>
      {children}
    </Link>
  ) : (
    children
  );
}

/** The frame of every page here. Finance and support have no business with how people work, only finance with sales. */
export function ResultPage({
  title,
  note,
  actions,
  sales = false,
  children,
}: {
  title?: string;
  note?: string;
  actions?: ReactNode;
  /** Whether it lists the sales behind a target. */
  sales?: boolean;
  children: ReactNode;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const readOnly = useReadOnly();
  const leads = active.role === 'owner' || active.role === 'manager';
  if (readOnly || active.role === 'support' || (active.role === 'finance' && !sales))
    return (
      <section className="panel stack">
        <h1>{t.resTitle}</h1>
        <p>{t.denied}</p>
      </section>
    );
  return (
    <Page title={title ?? (leads ? t.overview : t.resMine)} note={note ?? active.name} actions={actions}>
      {leads && !title && <ReportTabs />}
      {children}
    </Page>
  );
}

export function PeriodChoice({ asked }: { asked: Chosen }) {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const span = useDays();
  const { period, own, from, through, today, valid, chosen, choose } = asked;
  const known = Object.keys(periods).filter(
    (name) => name !== 'shift' || snapshot.attendance || period === 'shift',
  ) as ResultPeriod[];
  const move = (by: number) =>
    choose({ day: periodOf(period === 'week' || period === 'month' ? period : 'day', from, by).from });
  const current = from <= today && today <= through;
  const week = periodOf('week', today);
  return (
    <div className="stack tight">
      <div className="switch is-fitted" role="group" aria-label={t.repPeriod}>
        {known.map((name) => (
          <button
            key={name}
            aria-pressed={period === name}
            onClick={() =>
              choose({
                period: name === 'day' ? '' : name,
                ...(name === 'own'
                  ? {
                      day: '',
                      from: isDay(from) ? from : week.from,
                      through: isDay(through) ? through : today,
                    }
                  : { day: own && isDay(from) && from !== today ? from : chosen.day, from: '', through: '' }),
              })
            }
          >
            {t[periods[name]]}
          </button>
        ))}
      </div>
      {own ? (
        <>
          <div className="fields">
            {(
              [
                ['from', t.repFrom, from, undefined, through],
                ['through', t.repThrough, through, from, undefined],
              ] as const
            ).map(([name, label, value, min, max]) => (
              <label key={name}>
                {label}
                <input
                  type="date"
                  value={value}
                  min={min || undefined}
                  max={max || undefined}
                  aria-describedby={valid ? undefined : 'result-period-error'}
                  onChange={(event) => choose({ [name]: event.target.value })}
                />
              </label>
            ))}
          </div>
          {!valid && (
            <p id="result-period-error" role="alert" className="is-late">
              {fill(t.resPeriodError, { count: count(longest) })}
            </p>
          )}
        </>
      ) : (
        <>
          <div className="row">
            <button className="quiet" onClick={() => move(-1)}>
              {t.targetBack}
            </button>
            <button className="quiet" onClick={() => move(1)}>
              {t.targetOn}
            </button>
            {!current && (
              <button className="quiet" onClick={() => choose({ day: '' })}>
                {t.targetNow}
              </button>
            )}
          </div>
          <p role="status">
            <strong>
              {from === through ? span(from) : fill(t.repSpan, { from: span(from), through: span(through) })}
            </strong>
            {current && <span className="muted"> {t.targetRunning}</span>}
          </p>
        </>
      )}
      <ChannelChoice chosen={chosen.channel} choose={(channel) => choose({ channel })} />
    </div>
  );
}

/** Nothing to choose in a business with a single channel. */
export function ChannelChoice({ chosen, choose }: { chosen: string; choose: (channel: string) => void }) {
  const t = useText();
  const { snapshot } = useWorkspace();
  const channelName = useChannelName();
  if (snapshot.channels.length < 2 && !chosen) return null;
  return (
    <label className="short">
      {t.channel}
      <select value={chosen} onChange={(event) => choose(event.target.value)}>
        <option value="">{t.repAllChannels}</option>
        {[...new Set([...snapshot.channels, ...(chosen ? [chosen] : [])])].map((name) => (
          <option key={name} value={name}>
            {channelName(name)}
          </option>
        ))}
      </select>
    </label>
  );
}
