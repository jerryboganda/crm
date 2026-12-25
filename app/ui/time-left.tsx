'use client';

import { useEffect, useState } from 'react';
import { serverNow } from './data';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';

/** Whole minutes until a moment, counting down by itself. Null when there is no limit. */
export function useMinutesLeft(until: string | null) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!until) return;
    let timer: number;
    const next = () => {
      tick((count) => count + 1);
      const left = Date.parse(until) - serverNow();
      if (left > 0) timer = window.setTimeout(next, (left % 60_000) + 50);
    };
    next();
    return () => window.clearTimeout(timer);
  }, [until]);
  if (!until) return null;
  const left = Date.parse(until) - serverNow();
  return { minutes: Math.floor(left / 60_000), ended: left <= 0 };
}

/** How long this customer can still be answered here. */
export function TimeLeft({ until }: { until: string | null }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date, left: lengthOf } = useFormats(active.time_zone);
  const left = useMinutesLeft(until);
  if (!until || !left) return null;
  if (left.ended) return <span className="small muted">{t.windowEnded}</span>;
  return (
    <time
      className={`small ${left.minutes < 60 ? 'unowned' : 'muted'}`}
      dateTime={until}
      title={fill(t.windowUntil, { time: date(until) })}
    >
      {left.minutes < 1 ? t.windowLast : fill(t.windowLeft, { time: lengthOf(left.minutes) })}
    </time>
  );
}
