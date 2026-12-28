'use client';

import * as m from 'motion/react-m';
import type { CSSProperties } from 'react';
import type { ShiftTimes } from '../../src/attendance';
import { localOf } from './clock';
import { usePreferences } from './preferences';

/** One shift on a line. What is not known about its end stays open: nothing here makes one up. */
export type LineSpan = ShiftTimes & {
  /** The last moment that is known of a shift without an end. */
  known?: string;
  /** It still goes on, so its open end is now. */
  runs?: boolean;
};
type Axis = { from: number; until: number };

const at = (time: string) => Date.parse(time);
const holesIn = ({ breaks, onBreakSince }: ShiftTimes) =>
  breaks.filter(({ from }) => from !== onBreakSince).map(({ from, until }) => [at(from), at(until)]);

/** Where the last thing that is known of this shift happened. */
function knownEnd(span: LineSpan) {
  return Math.max(
    at(span.endedAt ?? span.known ?? span.startedAt),
    ...(span.endedAt ? [] : [...holesIn(span).flat(), at(span.onBreakSince ?? span.startedAt)]),
  );
}

/** The ends that hold all of these shifts. */
export const axisOf = (spans: LineSpan[]): Axis => ({
  from: Math.min(...spans.map(({ startedAt }) => at(startedAt))),
  until: Math.max(...spans.map(knownEnd)),
});

/**
 * When somebody worked and when they paused, drawn along the time from `axis.from` to `axis.until`. The same times
 * always stand beside it in words, so a screen reader is spared it.
 */
export function DayLine({ spans, axis = axisOf(spans) }: { spans: LineSpan[]; axis?: Axis }) {
  const long = Math.max(axis.until - axis.from, 1);
  const place = (from: number, until: number) =>
    ({
      insetInlineStart: `${((from - axis.from) / long) * 100}%`,
      width: `${(Math.max(until - from, 0) / long) * 100}%`,
    }) as CSSProperties;
  return (
    <m.div
      className="day-line"
      aria-hidden="true"
      initial={{ scaleX: 0 }}
      animate={{ scaleX: 1 }}
      transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
    >
      {spans.map((span) => {
        const end = knownEnd(span);
        const paused = [
          ...holesIn(span),
          ...(span.onBreakSince && !span.endedAt ? [[at(span.onBreakSince), end]] : []),
        ].sort(([a], [b]) => a - b);
        let since = at(span.startedAt);
        const worked: number[][] = [];
        for (const [from, until] of paused) {
          worked.push([since, from]);
          since = Math.max(since, until);
        }
        worked.push([since, end]);
        return (
          <div key={span.startedAt}>
            {paused.map(([from, until]) => (
              <i key={from} className="is-break" style={place(from, until)} />
            ))}
            {worked.map(
              ([from, until]) =>
                until > from && <i key={from} className="is-work" style={place(from, until)} />,
            )}
            {span.runs && (
              <i className="is-now" style={{ insetInlineStart: place(end, end).insetInlineStart }} />
            )}
            {!span.endedAt && !span.runs && <i className="is-open" style={place(end, axis.until)} />}
          </div>
        );
      })}
    </m.div>
  );
}

const hour = 3_600_000;
/** The full hours of the business that hold this stretch of time, and the ones worth a word. */
export function useHours({ from, until }: Axis, timeZone: string) {
  const { locale } = usePreferences();
  // Some zones stand half an hour apart from the rest, so the hour is read from the clock there.
  const past = (time: number) => +localOf(time, timeZone).slice(14) * 60_000 + (time % 60_000);
  const first = from - past(from);
  const last = past(until) ? until - past(until) + hour : until;
  const count = Math.max(1, Math.round((last - first) / hour));
  const step = [1, 2, 3, 4, 6, 12].find((size) => count / size <= 6) ?? 24;
  const format = new Intl.DateTimeFormat(locale, { hour: 'numeric', timeZone });
  return {
    axis: { from: first, until: last },
    marks: Array.from({ length: count + 1 }, (_, index) => first + index * hour)
      .filter((time) => +localOf(time, timeZone).slice(11, 13) % step === 0)
      .map((time) => ({ time, part: (time - first) / (last - first), name: format.format(time) })),
  };
}
