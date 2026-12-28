'use client';

import { useEffect, useMemo, useState } from 'react';
import { serverNow } from './now';
import { Icon } from './icons';
import { fill, usePreferences, useText } from './preferences';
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

/** Draws again each minute, for a length of time that grows. */
export function useEachMinute() {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((count) => count + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);
}

/** A moment told briefly, where its day is already known or does not matter. The full date stands in a title. */
export function useClock(timeZone: string) {
  const { locale } = usePreferences();
  return useMemo(() => {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone });
    const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone });
    return {
      time: (at: string) => time.format(new Date(at)),
      /** The time for today, and otherwise the day. */
      brief(at: string) {
        const [then, now] = [day.format(new Date(at)), day.format(serverNow())];
        if (then === now) return time.format(new Date(at));
        return new Intl.DateTimeFormat(locale, {
          timeZone,
          day: 'numeric',
          month: 'short',
          ...(then.slice(0, 4) !== now.slice(0, 4) && { year: 'numeric' }),
        }).format(new Date(at));
      },
    };
  }, [locale, timeZone]);
}

/** How long the customer has waited for a person, and how much of the target is left. */
export function ReplyDue({ since, due }: { since: string; due: string }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date, left: lengthOf, since: sinceThen } = useFormats(active.time_zone);
  const { minutes, ended } = useMinutesLeft(due)!;
  useEachMinute();
  return (
    <span className={`small reply-due ${ended || minutes < 1 ? 'is-late' : ''}`}>
      <Icon name="clock" size={16} />
      <span>
        {fill(t.waitingFor, { time: sinceThen(since) })}
        {' · '}
        <time dateTime={due} title={date(due)}>
          {ended
            ? t.replyLate
            : minutes < 1
              ? t.replyDueNow
              : minutes < 1440
                ? fill(t.replyDueIn, { time: lengthOf(minutes) })
                : fill(t.replyDueAt, { time: date(due) })}
        </time>
      </span>
    </span>
  );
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
