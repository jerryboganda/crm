'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Figure, ResultPeriod } from '../../../src/reports/results';
import { periodOf } from '../../../src/target-periods';
import { useChoices } from '../choices';
import { localOf } from '../clock';
import { Page } from '../frame';
import { PeriodBar } from '../period';
import { fill, useChannelName, useText } from '../preferences';
import { useReadOnly } from '../support';
import { useFormats, useWorkspace } from '../session';
import { NotForYou, ReportTabs } from './frame';

const periods: ResultPeriod[] = ['shift', 'day', 'week', 'month', 'own'];
const isPeriod = (name: string): name is ResultPeriod => (periods as string[]).includes(name);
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
  back,
  sales = false,
  children,
}: {
  title?: string;
  note?: string;
  actions?: ReactNode;
  back?: { href: string; label: string };
  /** Whether it lists the sales behind a target. */
  sales?: boolean;
  children: ReactNode;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const readOnly = useReadOnly();
  const leads = active.role === 'owner' || active.role === 'manager';
  if (readOnly || active.role === 'support' || (active.role === 'finance' && !sales))
    return <NotForYou title={t.resTitle} />;
  return (
    <Page
      title={title ?? (leads ? t.overview : t.resMine)}
      note={note ?? (title ? undefined : leads ? t.repAskResults : t.repAskMine)}
      actions={actions && <div className="actions">{actions}</div>}
      back={back}
    >
      {leads && !title && <ReportTabs />}
      {children}
    </Page>
  );
}

export function PeriodChoice({ asked }: { asked: Chosen }) {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { period, own, from, through, today, valid, chosen, choose } = asked;
  const week = periodOf('week', today);
  return (
    <PeriodBar
      periods={periods.filter((name) => name !== 'shift' || snapshot.attendance || period === 'shift')}
      period={period}
      from={from}
      through={through}
      today={today}
      onPeriod={(name) =>
        choose({
          period: name === 'day' ? '' : name,
          ...(name === 'own'
            ? { day: '', from: isDay(from) ? from : week.from, through: isDay(through) ? through : today }
            : { day: own && isDay(from) && from !== today ? from : chosen.day, from: '', through: '' }),
        })
      }
      onDay={(day) => choose({ day })}
      onDates={choose}
      fault={valid ? undefined : fill(t.resPeriodError, { count: count(longest) })}
    >
      <ChannelChoice chosen={chosen.channel} choose={(channel) => choose({ channel })} />
    </PeriodBar>
  );
}

/** Nothing to choose in a business with a single channel. */
export function ChannelChoice({ chosen, choose }: { chosen: string; choose: (channel: string) => void }) {
  const t = useText();
  const { snapshot } = useWorkspace();
  const channelName = useChannelName();
  if (snapshot.channels.length < 2 && !chosen) return null;
  return (
    <label className="beside-label">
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
