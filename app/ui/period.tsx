'use client';

import type { ReactNode } from 'react';
import { periodOf } from '../../src/target-periods';
import type { en } from '../language';
import { Icon } from './icons';
import { fill, useText } from './preferences';
import { useDays } from './reports/frame';
import { Segmented } from './toolbar';

export type Period = 'shift' | 'day' | 'week' | 'month' | 'own';
const names: Record<Period, keyof typeof en> = {
  shift: 'resShift',
  day: 'targetDay',
  week: 'targetWeek',
  month: 'targetMonth',
  own: 'repOwnDates',
};

/**
 * Which shift, day, week or month a page is about, and the way to the one before and after it. With `own` among its
 * periods it asks for two dates instead. `children` stand at the end of the line, such as a channel to choose.
 */
export function PeriodBar<Name extends Period>({
  label,
  periods,
  period,
  from,
  through,
  today,
  onPeriod,
  onDay,
  onDates,
  fault,
  children,
}: {
  /** What the choice is called for a screen reader. */
  label?: string;
  periods: readonly Name[];
  period: Name;
  /** The first and last day shown, as `2026-12-28`. */
  from: string;
  through: string;
  /** Today by the clock of the business. */
  today: string;
  onPeriod: (period: Name) => void;
  /** A day in the period to show, or nothing for the one that runs now. */
  onDay: (day: string) => void;
  onDates?: (dates: { from?: string; through?: string }) => void;
  /** Why the two dates of one's own cannot be shown. */
  fault?: string;
  children?: ReactNode;
}) {
  const t = useText();
  const span = useDays();
  const move = (by: number) =>
    onDay(periodOf(period === 'week' || period === 'month' ? period : 'day', from, by).from);
  const current = from <= today && today <= through;
  return (
    <div className="period-bar not-printed">
      <Segmented
        label={label ?? t.repPeriod}
        value={period}
        options={periods.map((name) => ({ value: name, label: t[names[name]] }))}
        onChange={onPeriod}
      />
      {period === 'own' ? (
        <DateRange from={from} through={through} onChange={onDates} fault={fault} />
      ) : (
        <div className="stepper">
          <button type="button" aria-label={t.targetBack} title={t.targetBack} onClick={() => move(-1)}>
            <Icon name="back" size={20} />
          </button>
          <p role="status">
            <strong key={from}>
              {from === through ? span(from) : fill(t.repSpan, { from: span(from), through: span(through) })}
            </strong>
            {current && <span className="small muted"> {t.targetRunning}</span>}
          </p>
          <button type="button" aria-label={t.targetOn} title={t.targetOn} onClick={() => move(1)}>
            <Icon name="chevron" size={20} />
          </button>
        </div>
      )}
      {period !== 'own' && !current && (
        <button type="button" className="text" onClick={() => onDay('')}>
          {t.targetNow}
        </button>
      )}
      {children}
    </div>
  );
}

/** Two dates that belong together, and in words what is wrong with them. */
export function DateRange({
  from,
  through,
  onChange,
  fault,
}: {
  from: string;
  through: string;
  onChange?: (dates: { from?: string; through?: string }) => void;
  fault?: string;
}) {
  const t = useText();
  return (
    <div className="date-range">
      <label>
        {t.repFrom}
        <input
          type="date"
          value={from}
          max={through || undefined}
          aria-describedby={fault ? 'period-error' : undefined}
          onChange={(event) => onChange?.({ from: event.target.value })}
        />
      </label>
      <label>
        {t.repThrough}
        <input
          type="date"
          value={through}
          min={from || undefined}
          aria-describedby={fault ? 'period-error' : undefined}
          onChange={(event) => onChange?.({ through: event.target.value })}
        />
      </label>
      {fault && (
        <p id="period-error" role="alert" className="date-fault">
          <Icon name="alert" size={18} />
          {fault}
        </p>
      )}
    </div>
  );
}
