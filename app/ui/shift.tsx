'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Attendance, AttendanceDay, Correction, OwnShift, ShiftTimes } from '../../src/attendance';
import { asEvents, summarize } from '../../src/attendance-math.mjs';
import { instantOf, localOf } from './clock';
import { useList } from './data';
import { axisOf, DayLine, type LineSpan } from './day-line';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon, type IconName } from './icons';
import { LoadFault } from './load-fault';
import { Availability } from './notices';
import { serverNow } from './now';
import { fill, usePreferences, useText } from './preferences';
import { Prompt } from './prompt';
import { useDays } from './reports/frame';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { State } from './toolbar';

type Shift = AttendanceDay['shifts'][number];

/** Moments and lengths as attendance shows them: in the zone of the business, to the minute. */
export function useAttendanceFormats() {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { left, date } = useFormats(active.time_zone);
  const clock = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: active.time_zone });
  const dayOf = (at: string) => localOf(at, active.time_zone).slice(0, 10);
  /** Only the time on the day that is named above it, and the date as well on any other. */
  const time = (at: string, day: string) => (dayOf(at) === day ? clock.format(new Date(at)) : date(at));
  const span = (from: string, until: string, day: string) =>
    fill(t.shiftSpan, { from: time(from, day), until: time(until, dayOf(from)) });
  return { time, span, date, dayOf, length: (seconds: number) => left(Math.round(seconds / 60)) };
}

const beatEvery = 55_000;
const signs = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;

/**
 * Tells the service about once a minute during a shift that this screen is there, also behind other tabs, and whether
 * somebody used it since. What they did is not sent.
 */
export function useSignsOfLife() {
  const { active, snapshot, post } = useWorkspace();
  const shift = snapshot.attendance?.shift?.id;
  const send = useRef(post);
  send.current = post;
  useEffect(() => {
    if (!shift) return;
    let input = false;
    let last = 0;
    const used = () => void (input = true);
    const beat = () => {
      if (Date.now() - last < beatEvery) return;
      last = Date.now();
      const sent = { input };
      input = false;
      send.current('/api/attendance/beat', sent, active.id).catch(() => (input ||= sent.input));
    };
    beat();
    // A tab in the background gets a turn once a minute, so the limit is a little shorter than that.
    const timer = window.setInterval(beat, 5_000);
    for (const sign of signs) window.addEventListener(sign, used, { capture: true, passive: true });
    return () => {
      window.clearInterval(timer);
      for (const sign of signs) window.removeEventListener(sign, used, { capture: true });
    };
  }, [shift, active.id]);
}

/** How long somebody has worked by now, counted on by itself. */
function useWorked(shift: OwnShift | null) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!shift) return;
    const timer = window.setInterval(() => tick((count) => count + 1), 10_000);
    return () => window.clearInterval(timer);
  }, [shift]);
  if (!shift) return 0;
  const now = new Date(serverNow()).toISOString();
  return summarize(asEvents(shift), [], { idleMinutes: 1, now }).netSeconds;
}

function Taps({ shift }: { shift: OwnShift | null }) {
  const t = useText();
  const { busy, run, write } = useWorkspace();
  const tap = (action: string) => void run(() => write({ action }));
  const next = !shift
    ? (['start-shift', t.shiftStart, 'play'] as const)
    : shift.onBreakSince
      ? (['end-break', t.shiftReturn, 'play'] as const)
      : (['start-break', t.shiftBreak, 'pause'] as const);
  return (
    <div className="shift-taps">
      <button
        className={shift && !shift.onBreakSince ? 'quiet' : 'primary'}
        disabled={busy}
        onClick={() => tap(next[0])}
      >
        <m.span
          key={next[0]}
          className="tap-words"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.14 }}
        >
          <Icon name={next[2]} size={20} />
          {next[1]}
        </m.span>
      </button>
      {shift && (
        <button className="quiet" disabled={busy} onClick={() => tap('end-shift')}>
          <span className="tap-words">
            <Icon name="stop" size={20} />
            {t.shiftEnd}
          </span>
        </button>
      )}
    </div>
  );
}

const standingIcon = (shift: OwnShift | null): IconName =>
  !shift ? 'minus' : shift.onBreakSince ? 'pause' : 'clock';

function useStanding(shift: OwnShift | null) {
  const t = useText();
  const { time, dayOf } = useAttendanceFormats();
  if (!shift) return t.shiftOff;
  const today = dayOf(new Date(serverNow()).toISOString());
  return shift.onBreakSince
    ? fill(t.shiftOnBreak, { time: time(shift.onBreakSince, today) })
    : fill(t.shiftOn, { time: time(shift.startedAt, today) });
}

/** The same taps on every page of a computer. A phone has them on My shift, one tap from the bottom bar. */
export function ShiftStrip() {
  const t = useText();
  const { attendance } = useWorkspace().snapshot;
  const path = usePathname();
  const shift = attendance?.shift ?? null;
  const worked = useWorked(shift);
  const standing = useStanding(shift);
  const { length } = useAttendanceFormats();
  if (!attendance || path === '/shift') return null;
  return (
    <section className="shift-strip" aria-label={t.shift}>
      <p>
        <strong className="standing">
          <Icon name={standingIcon(shift)} size={18} />
          {standing}
        </strong>
        {shift && <span className="muted">{fill(t.shiftSoFar, { time: length(worked) })}</span>}
      </p>
      <Taps shift={shift} />
    </section>
  );
}

/** On Today, while a shift of one's own is still open from another day. */
export function ForgottenPrompt() {
  const t = useText();
  const { attendance } = useWorkspace().snapshot;
  const { dayOf } = useAttendanceFormats();
  const day = useDays();
  if (!attendance?.forgotten) return null;
  return (
    <Prompt
      href="/shift"
      icon="shift"
      title={fill(t.shiftForgottenYours, { day: day(dayOf(attendance.forgotten)) })}
    >
      <span>{t.shiftForgottenYoursHelp}</span>
    </Prompt>
  );
}

/** On Today, what waits for whoever leads the team. */
export function TeamShiftsPrompt() {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { toDecide = 0, leftOpen = 0 } = snapshot.attendance ?? {};
  if (!toDecide && !leftOpen) return null;
  return (
    <Prompt href="/shift/team" icon="shift" title={t.shiftTeamTitle}>
      {toDecide > 0 && <span>{`${t.shiftToDecide}: ${count(toDecide)}`}</span>}
      {leftOpen > 0 && <span>{`${t.shiftLeftOpen}: ${count(leftOpen)}`}</span>}
    </Prompt>
  );
}

const tabs = [
  { href: '/shift', label: 'shift' },
  { href: '/shift/team', label: 'shiftTeam' },
] as const;

/** Everything about shifts stands in here, so a business that does not use them sees one sentence instead. */
export function ShiftPage({
  title,
  lead = false,
  back,
  children,
}: {
  title: string;
  back?: { href: string; label: string };
  /** Only for those who lead others. */
  lead?: boolean;
  children: ReactNode;
}) {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const path = usePathname();
  const leads = active.role === 'owner' || active.role === 'manager';
  // Whoever keeps the books or gives support has no shifts, whatever the business does.
  const barred = active.role === 'finance' || active.role === 'support' || (lead && !leads);
  if (!snapshot.attendance || barred)
    return (
      <Page title={title}>
        <Empty
          icon={barred ? 'lock' : 'shift'}
          title={active.role === 'finance' ? t.financeToday : barred ? t.denied : t.shiftsOff}
          action={
            barred ? (
              <Link className="button quiet" href="/today">
                {t.goToday}
              </Link>
            ) : (
              active.role === 'owner' && (
                <Link className="button quiet" href="/settings/shifts">
                  {t.shiftSettings}
                </Link>
              )
            )
          }
        />
      </Page>
    );
  const { toDecide } = snapshot.attendance;
  return (
    <Page title={title} note={back ? t.shiftPersonNote : lead ? t.shiftTeamNote : t.shiftNote} back={back}>
      {leads && (
        <nav className="tabs" aria-label={t.shift}>
          {tabs.map(({ href, label }) => {
            const here = href === '/shift' ? path === href : path.startsWith(href);
            return (
              <Link key={href} href={href} aria-current={here ? 'page' : undefined}>
                <span>
                  {t[label]}
                  {label === 'shiftTeam' && toDecide > 0 && (
                    <span className="tab-count">
                      <span className="sr-only">{t.shiftToDecide}: </span>
                      {count(toDecide)}
                    </span>
                  )}
                </span>
                {here && <m.span layoutId="shift-tab" className="tab-line" />}
              </Link>
            );
          })}
        </nav>
      )}
      {children}
    </Page>
  );
}

export function MyShift() {
  const t = useText();
  return (
    <ShiftPage title={t.shift}>
      <Now />
      <MyDays />
    </ShiftPage>
  );
}

const MyDays = () => <Days list={useAttendance()} own />;

function Now() {
  const t = useText();
  const shift = useWorkspace().snapshot.attendance!.shift;
  const worked = useWorked(shift);
  const standing = useStanding(shift);
  const { length } = useAttendanceFormats();
  return (
    <section className="panel stack shift-now" aria-label={standing}>
      <div className="stack tight">
        <m.h2
          key={shift ? (shift.onBreakSince ?? shift.startedAt) : 'off'}
          className="standing"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.16 }}
        >
          <Icon name={standingIcon(shift)} size={20} />
          {standing}
        </m.h2>
        {shift ? (
          <p className="figure">{fill(t.shiftSoFar, { time: length(worked) })}</p>
        ) : (
          <p className="muted">{t.shiftOffHelp}</p>
        )}
      </div>
      {shift && <DayLine spans={[{ ...shift, known: new Date(serverNow()).toISOString(), runs: true }]} />}
      <Taps shift={shift} />
      {shift && !shift.onBreakSince && <Availability />}
    </section>
  );
}

/** One person's days, newest first. Without `person` they are the reader's own. */
export const useAttendance = (person?: string) =>
  useList<AttendanceDay, Attendance>(`/api/attendance?${new URLSearchParams(person ? { person } : {})}`);

export function Days({ list, own = false }: { list: ReturnType<typeof useAttendance>; own?: boolean }) {
  const t = useText();
  const day = useDays();
  const { rows, more, busy, failed, retry, showMore } = list;
  return (
    <div className="split-frame">
      <div className="split">
        <div className="stack">
          {failed && <LoadFault label={t.shiftError} onRetry={retry} />}
          {!rows && !failed && <Skeleton rows={5} label={t.loading} />}
          {rows?.length === 0 && <Empty icon="shift" title={t.shiftNone} />}
          {rows?.map((row) => (
            <section className="panel section shift-day" key={row.day} aria-label={day(row.day)}>
              <h2>{day(row.day)}</h2>
              {row.shifts.map((shift) => (
                <OneShift key={shift.id} shift={shift} day={row.day} own={own} />
              ))}
              <Recorded row={row} />
            </section>
          ))}
          {more && (
            <div>
              <button className="quiet" disabled={busy} onClick={() => void showMore()}>
                {t.showMore}
              </button>
            </div>
          )}
        </div>
        {(own || !!rows?.length) && (
          <aside className="stack">
            {!!rows?.length && <FiguresHelp />}
            {own && (
              <Fold look="text" icon="info" label={t.shiftWhat}>
                <div className="stack tight">
                  <p>{t.shiftWhatHelp}</p>
                  <p>{t.shiftWhatNot}</p>
                </div>
              </Fold>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

/** A shift as its line needs it. Its hours count up to the last contact, which is as far as anything is known. */
export const lineOf = ({ summary, flaggedAt }: Shift): LineSpan => ({
  ...summary,
  known: new Date(Date.parse(summary.startedAt) + summary.grossSeconds * 1000).toISOString(),
  runs: !summary.endedAt && !flaggedAt,
});

/** Two figures stand beside the hours and change nothing in them, which has to be said once. */
export function FiguresHelp() {
  const t = useText();
  return (
    <dl className="hint shift-help">
      <div>
        <dt>{t.shiftLost}</dt>
        <dd>{t.shiftLostHelp}</dd>
      </div>
      <div>
        <dt>{t.shiftActive}</dt>
        <dd>{t.shiftActiveHelp}</dd>
      </div>
      <div>
        <dt>{t.shiftClock}</dt>
        <dd>{t.shiftHelp}</dd>
      </div>
    </dl>
  );
}

const roomy = ({ from, until }: { from: number; until: number }) => ({
  from,
  until: until + Math.max(until - from, 60_000) / 5,
});

function OneShift({ shift, day, own }: { shift: Shift; day: string; own: boolean }) {
  const t = useText();
  const { time, span, length } = useAttendanceFormats();
  const [asks, setAsks] = useState(false);
  const ask = useRef<HTMLButtonElement>(null);
  const { summary, corrections, flaggedAt } = shift;
  const { startedAt, endedAt } = summary;
  const waits = corrections.some(({ state }) => state === 'waiting');
  const runs = !endedAt && !flaggedAt;
  return (
    <div className="stack">
      <div className="line line-wraps">
        <strong>
          {endedAt
            ? span(startedAt, endedAt, day)
            : fill(runs ? t.shiftRunning : t.shiftUnfinished, { time: time(startedAt, day) })}
        </strong>
        {own && !runs && !waits && (
          <button ref={ask} className="quiet" aria-expanded={asks} onClick={() => setAsks(!asks)}>
            <Icon name="edit" size={20} />
            {t.shiftAsk}
          </button>
        )}
      </div>
      {flaggedAt && !endedAt && (
        <p className="is-late standing">
          <Icon name="alert" size={18} />
          <span>{t.shiftForgotten}</span>
        </p>
      )}
      {/* An open end needs room on the line, or it would look like one that was recorded. */}
      <DayLine
        spans={[lineOf(shift)]}
        axis={flaggedAt && !endedAt ? roomy(axisOf([lineOf(shift)])) : undefined}
      />
      <dl className="tally">
        {/* The figure at the top of the page counts on, and two that differ by a minute would look like a mistake. */}
        {!(own && runs) && (
          <div className="is-main">
            <dt>{t.shiftNet}</dt>
            <dd>{length(summary.netSeconds)}</dd>
          </div>
        )}
        <div>
          <dt>{t.shiftBreaks}</dt>
          <dd>{length(summary.breakSeconds)}</dd>
          {summary.breaks.map(({ from, until }) => (
            <dd className="hint" key={from}>
              {span(from, until, day)}
            </dd>
          ))}
        </div>
        <div>
          <dt>{t.shiftLost}</dt>
          <dd>{length(summary.disconnectedSeconds)}</dd>
        </div>
        <div>
          <dt>{t.shiftActive}</dt>
          <dd>{length(summary.activeSeconds)}</dd>
        </div>
      </dl>
      {asks && !waits && (
        <AskCorrection
          shift={shift}
          onDone={(sent) => {
            setAsks(false);
            if (!sent) ask.current?.focus();
          }}
        />
      )}
      {corrections.length > 0 && (
        <ul className="lines">
          {corrections.map((correction) => (
            <li key={correction.id} className="stack tight shift-change">
              <Decision correction={correction} />
              <Compared correction={correction} day={day} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Decision({ correction }: { correction: Correction }) {
  const t = useText();
  const { date } = useAttendanceFormats();
  const { state, decider, decided_at, decision_reason } = correction;
  if (state === 'waiting') return <State tone="wait">{t.shiftStillWaiting}</State>;
  return (
    <>
      <State tone={state === 'approved' ? 'good' : 'bad'} icon={state === 'approved' ? 'check' : 'close'}>
        {fill(state === 'approved' ? t.shiftApprovedBy : t.shiftRefusedBy, {
          name: decider ?? '',
          time: date(decided_at!),
        })}
      </State>
      <p dir="auto">{decision_reason}</p>
    </>
  );
}

/** What was recorded and what was asked for, one under the other, with the reason. */
export function Compared({ correction, day }: { correction: Correction; day: string }) {
  const t = useText();
  const { time, span, date, dayOf } = useAttendanceFormats();
  const { locale } = usePreferences();
  const { before, after, person, requested_at, reason } = correction;
  // On one scale, so what moved is seen before it is read.
  const axis = axisOf([before, after]);
  const open = (from: string, on: string) => fill(t.shiftNoEnd, { from: time(from, on) });
  const say = ({ startedAt, endedAt, breaks, onBreakSince }: ShiftTimes) => {
    const on = dayOf(startedAt);
    const spans = breaks.map(({ from, until }) => span(from, until, on));
    if (onBreakSince) spans.push(open(onBreakSince, on));
    const list = new Intl.ListFormat(locale, { type: 'unit' }).format(spans);
    return [
      endedAt ? span(startedAt, endedAt, day) : open(startedAt, day),
      spans.length ? fill(t.shiftWithBreaks, { breaks: list }) : t.shiftNoBreaks,
    ].join(' · ');
  };
  return (
    <>
      <dl className="facts">
        <dt>{t.shiftBefore}</dt>
        <dd>
          {say(before)}
          <DayLine spans={[before]} axis={axis} />
        </dd>
        <dt>{t.shiftAfter}</dt>
        <dd>
          {say(after)}
          <DayLine spans={[after]} axis={axis} />
        </dd>
      </dl>
      <p dir="auto">{reason}</p>
      <p className="small muted">{fill(t.shiftAskedBy, { name: person, time: date(requested_at) })}</p>
    </>
  );
}

/** The recorded times above the ones in the fields, which shows a slip while it is typed. */
function TwoLines({ before, after }: { before: ShiftTimes; after: ShiftTimes }) {
  const t = useText();
  const axis = axisOf([before, after]);
  return (
    <div className="two-lines" aria-hidden="true">
      <span>{t.shiftBefore}</span>
      <DayLine spans={[before]} axis={axis} />
      <span>{t.shiftAfter}</span>
      <DayLine spans={[after]} axis={axis} />
    </div>
  );
}

type Typed = { key: number; from: string; until: string; pressed?: { from: string; until: string | null } };

function AskCorrection({
  shift: { id, summary },
  onDone,
}: {
  shift: Shift;
  onDone: (sent?: boolean) => void;
}) {
  const t = useText();
  const { active, submit, post, refresh, notify } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const zone = active.time_zone;
  const shown = (at: string | null) => (at ? localOf(at, zone) : '');
  const { onBreakSince } = summary;
  const [breaks, setBreaks] = useState<Typed[]>(() =>
    [
      ...summary.breaks.filter(({ from }) => from !== onBreakSince),
      // A break that was running when the app went silent has no known end either.
      ...(onBreakSince ? [{ from: onBreakSince, until: null }] : []),
    ].map((pressed, key) => ({ key, from: shown(pressed.from), until: shown(pressed.until), pressed })),
  );
  const next = useRef(breaks.length);
  const [ends, setEnds] = useState({ from: shown(summary.startedAt), until: shown(summary.endedAt) });
  const known = [
    summary.startedAt,
    summary.endedAt,
    ...summary.breaks.flatMap(({ from, until }) => [from, until]),
  ];
  /** A field shows whole minutes. One that nobody changed keeps its own seconds, or those of a tap in that minute. */
  const meant = (typed: string, own?: string | null) =>
    [own, ...known].find((at) => at && shown(at) === typed) ?? instantOf(typed, zone);
  /** The times as they stand in the fields, once they make a shift. */
  const typed = (() => {
    if (!ends.from || !ends.until || !(ends.from < ends.until)) return null;
    if (
      breaks.some(
        ({ from, until }) => !from || !until || from > until || from < ends.from || until > ends.until,
      )
    )
      return null;
    return {
      startedAt: meant(ends.from, summary.startedAt),
      endedAt: meant(ends.until, summary.endedAt),
      breaks: breaks.map(({ from, until, pressed }) => ({
        from: meant(from, pressed?.from),
        until: meant(until, pressed?.until),
      })),
    };
  })();
  const change = (key: number, part: Partial<Typed>) =>
    setBreaks((held) => held.map((one) => (one.key === key ? { ...one, ...part } : one)));
  return (
    <form
      className="stack ask-correction"
      aria-label={t.shiftAsk}
      onSubmit={(event) =>
        submit(event, async (fields) => {
          await post('/api/workspace', {
            action: 'ask-correction',
            shift: id,
            startedAt: meant(String(fields.get('startedAt')), summary.startedAt),
            endedAt: meant(String(fields.get('endedAt')), summary.endedAt),
            breaks: breaks.map(({ from, until, pressed }) => ({
              from: meant(from, pressed?.from),
              until: meant(until, pressed?.until),
            })),
            reason: fields.get('reason'),
          });
          onDone(true);
          await refresh();
          notify('shiftAsked');
        })
      }
    >
      <p className="muted">{t.shiftAskHelp}</p>
      <div className="fields">
        <label>
          {t.shiftAskStart}
          <input
            name="startedAt"
            type="datetime-local"
            dir="ltr"
            required
            autoFocus
            value={ends.from}
            onChange={(event) => setEnds({ ...ends, from: event.target.value })}
          />
        </label>
        <label>
          {t.shiftAskEnd}
          <input
            name="endedAt"
            type="datetime-local"
            dir="ltr"
            required
            value={ends.until}
            onChange={(event) => setEnds({ ...ends, until: event.target.value })}
          />
        </label>
      </div>
      {breaks.map(({ key, from, until }, index) => (
        <fieldset className="stack tight" key={key}>
          <legend>{fill(t.shiftAskBreak, { number: count(index + 1) })}</legend>
          <div className="fields">
            <label>
              {t.shiftFrom}
              <input
                type="datetime-local"
                dir="ltr"
                required
                value={from}
                onChange={(event) => change(key, { from: event.target.value })}
              />
            </label>
            <label>
              {t.shiftUntil}
              <input
                type="datetime-local"
                dir="ltr"
                required
                value={until}
                onChange={(event) => change(key, { until: event.target.value })}
              />
            </label>
          </div>
          <div>
            <button
              type="button"
              className="text"
              aria-label={fill(t.shiftDropBreak, { number: count(index + 1) })}
              onClick={() => setBreaks((held) => held.filter((one) => one.key !== key))}
            >
              {t.remove}
            </button>
          </div>
        </fieldset>
      ))}
      {breaks.length < 20 && (
        <div>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              const day = shown(summary.breaks.at(-1)?.until ?? summary.startedAt);
              setBreaks((held) => [...held, { key: next.current++, from: day, until: day }]);
            }}
          >
            <Icon name="plus" size={20} />
            {t.shiftAddBreak}
          </button>
        </div>
      )}
      {typed && <TwoLines before={summary} after={typed} />}
      <label>
        {t.shiftAskReason}
        <textarea name="reason" dir="auto" rows={2} maxLength={500} required />
      </label>
      <div className="row">
        <Save>{t.shiftAskSend}</Save>
        <button type="button" className="text" onClick={() => onDone()}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}

const logIcons: Record<AttendanceDay['events'][number]['kind'], IconName> = {
  signed_in: 'user',
  signed_out: 'leave',
  shift_started: 'play',
  shift_ended: 'stop',
  shift_flagged: 'alert',
  break_started: 'pause',
  break_ended: 'play',
  busy: 'minus',
  available: 'check',
  disconnected: 'plug',
  connected: 'plug',
};

/** The whole log of a day, the times the app was in use, and the reports that were saved. Nothing is left out. */
function Recorded({ row: { day, events, shifts } }: { row: AttendanceDay }) {
  const t = useText();
  const { time, span, length } = useAttendanceFormats();
  const { locale } = usePreferences();
  const used = shifts.flatMap(({ summary }) => summary.active);
  const reports = shifts.flatMap(({ reports }) => reports);
  return (
    <Fold look="text" icon="history" label={t.shiftKept}>
      <ol className="lines">
        {events.map(({ kind, at }, index) => (
          <li className="line" key={index}>
            <span className="standing">
              <Icon name={logIcons[kind]} size={18} />
              {t[`shiftDid_${kind}`]}
            </span>
            <time dateTime={at}>{time(at, day)}</time>
          </li>
        ))}
        {used.length > 0 && (
          <li className="line line-wraps">
            <span>
              {t.shiftUsed} · <span className="muted">{t.shiftActive}</span>
            </span>
            <span className="shift-spans">
              {new Intl.ListFormat(locale, { type: 'unit' }).format(
                used.map(({ from, until }) => span(from, until, day)),
              )}
            </span>
          </li>
        )}
        {reports.map(({ id, correction_id, totals, created_at }) => (
          <li className="line line-wraps" key={id}>
            <span>
              {fill(correction_id ? t.shiftSavedAgain : t.shiftSaved, { time: length(totals.netSeconds) })}
            </span>
            <time dateTime={created_at}>{time(created_at, day)}</time>
          </li>
        ))}
      </ol>
    </Fold>
  );
}
