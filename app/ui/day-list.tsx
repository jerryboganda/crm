'use client';

import type { ReactNode } from 'react';
import { usePreferences, useText } from './preferences';

/** Today, Yesterday, or the weekday and date, by the clock of the business. */
export function useDayName(timeZone: string) {
  const t = useText();
  const { locale } = usePreferences();
  const key = new Intl.DateTimeFormat('en-CA', { timeZone });
  return (at: string | number | Date) => {
    const date = new Date(at);
    const now = Date.now();
    const day = key.format(date);
    if (day === key.format(now)) return t.today;
    if (day === key.format(now - 86_400_000)) return t.yesterday;
    const sameYear = day.slice(0, 4) === key.format(now).slice(0, 4);
    return new Intl.DateTimeFormat(locale, {
      timeZone,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      ...(!sameYear && { year: 'numeric' }),
    }).format(date);
  };
}

/** Rows under the day they belong to. The name of the day stays in sight while its rows pass. */
export function DayList<Row>({
  rows,
  at,
  timeZone,
  children,
}: {
  rows: Row[];
  at: (row: Row) => string | number | Date;
  timeZone: string;
  /** One row, as an `li`. */
  children: (row: Row) => ReactNode;
}) {
  const dayName = useDayName(timeZone);
  const days: { name: string; rows: Row[] }[] = [];
  for (const row of rows) {
    const name = dayName(at(row));
    if (days.at(-1)?.name !== name) days.push({ name, rows: [] });
    days.at(-1)!.rows.push(row);
  }
  return (
    <div className="days">
      {days.map((day) => (
        <div key={day.name}>
          <h2>{day.name}</h2>
          <ul className="lines">{day.rows.map(children)}</ul>
        </div>
      ))}
    </div>
  );
}
