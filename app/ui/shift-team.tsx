'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { useRef, useState } from 'react';
import type { Correction, TeamAttendance, TeamMemberDay } from '../../src/attendance';
import { dayPlus } from './clock';
import { useRecord } from './data';
import { axisOf, DayLine, useHours } from './day-line';
import { Empty, Skeleton } from './empty';
import { Export } from './export';
import { Person } from './frame';
import { Icon, type IconName } from './icons';
import { LoadFault } from './load-fault';
import { NumberTable } from './number-table';
import { fill, useText } from './preferences';
import { useDays } from './reports/frame';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { Compared, Days, FiguresHelp, lineOf, ShiftPage, useAttendance, useAttendanceFormats } from './shift';
import { State } from './toolbar';

export function TeamShifts() {
  const t = useText();
  return (
    <ShiftPage title={t.shiftTeamTitle} lead>
      <Team />
    </ShiftPage>
  );
}

function Team() {
  const t = useText();
  const [chosen, setChosen] = useState('');
  const { value, error, retry } = useRecord<TeamAttendance>(
    `/api/attendance/team${chosen && `?day=${chosen}`}`,
  );
  const { date } = useAttendanceFormats();
  // The day before stays in sight until the next one is here, so the page does not jump.
  const kept = useRef<TeamAttendance>(undefined);
  if (value) kept.current = value;
  const shown = value ?? (error ? undefined : kept.current);
  const today = kept.current?.today;
  const day = chosen || value?.day || '';
  return (
    <>
      {error && <LoadFault label={t.shiftError} onRetry={retry} />}
      {value && value.corrections.length > 0 && (
        <section className="section">
          <div className="stack tight">
            <h2>{t.shiftToDecide}</h2>
            <p className="muted">{t.shiftToDecideHelp}</p>
          </div>
          <AnimatePresence initial={false}>
            {value.corrections.map((correction) => (
              <m.div
                key={correction.id}
                layout="position"
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
              >
                <Decide correction={correction} />
              </m.div>
            ))}
          </AnimatePresence>
        </section>
      )}
      {value && value.leftOpen.length > 0 && (
        <section className="panel stack">
          <div className="stack tight">
            <h2>{t.shiftLeftOpen}</h2>
            <p className="muted">{t.shiftLeftOpenHelp}</p>
          </div>
          <ul className="lines">
            {value.leftOpen.map(({ id, user_id, name, started_at }) => (
              <li key={id}>
                <Link className="line line-wraps" href={personLink(user_id)}>
                  <Person id={user_id} name={name} travels={false} />
                  <span className="small muted">{fill(t.shiftUnfinished, { time: date(started_at) })}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="stack">
        <div className="toolbar team-day">
          <button className="quiet" disabled={!day} onClick={() => setChosen(dayPlus(day, -1))}>
            <Icon name="back" size={20} />
            {t.shiftEarlier}
          </button>
          <label>
            <span className="sr-only">{t.shiftDay}</span>
            <input type="date" value={day} max={today} onChange={(event) => setChosen(event.target.value)} />
          </label>
          <button
            className="quiet"
            disabled={!day || !today || day >= today}
            onClick={() => setChosen(dayPlus(day, 1))}
          >
            {t.shiftLater}
            <Icon name="chevron" size={20} />
          </button>
          {today && day !== today && (
            <button className="text" onClick={() => setChosen('')}>
              {t.today}
            </button>
          )}
          {value && (
            <div className="at-end">
              <Export kind="attendance" query={new URLSearchParams({ day: value.day })} />
            </div>
          )}
        </div>
        {!shown && !error && <Skeleton rows={5} label={t.loading} />}
        {shown && (
          <m.div
            key={shown.day}
            className="panel stack"
            aria-busy={!value}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.16 }}
          >
            <Hours value={shown} />
          </m.div>
        )}
      </section>
    </>
  );
}

const personLink = (id: string) => `/shift/team/${encodeURIComponent(id)}`;

function Decide({ correction }: { correction: Correction }) {
  const t = useText();
  const { submit, write } = useWorkspace();
  const { dayOf } = useAttendanceFormats();
  const day = useDays();
  const on = dayOf(correction.before.startedAt);
  return (
    <form
      className="panel stack decision"
      aria-label={correction.person}
      onSubmit={(event) => {
        const pressed = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
        submit(event, (fields) =>
          write({
            action: 'decide-correction',
            correction: correction.id,
            approve: pressed.value === 'approve',
            reason: fields.get('reason'),
          }),
        );
      }}
    >
      <h3 className="decide-head">
        <Person id={correction.user_id} name={correction.person} travels={false} />
        <span className="muted">{day(on)}</span>
      </h3>
      <div className="stack tight">
        <Compared correction={correction} day={on} />
      </div>
      <label>
        {t.shiftDecision}
        <textarea name="reason" dir="auto" rows={2} maxLength={500} required />
        <span className="hint">{fill(t.shiftDecisionHelp, { name: correction.person })}</span>
      </label>
      <div className="row">
        <Save value="approve">
          <Icon name="check" size={20} />
          {t.shiftApprove}
        </Save>
        <Save className="quiet" value="refuse">
          <Icon name="close" size={20} />
          {t.shiftRefuse}
        </Save>
      </div>
    </form>
  );
}

const states: Record<TeamMemberDay['state'], { tone: 'good' | 'wait' | 'bad' | 'off'; icon: IconName }> = {
  available: { tone: 'good', icon: 'check' },
  busy: { tone: 'off', icon: 'clock' },
  break: { tone: 'off', icon: 'pause' },
  disconnected: { tone: 'bad', icon: 'plug' },
  off: { tone: 'off', icon: 'minus' },
};

/** The team on one scale of hours, which shows at a glance who covered what. The table below says it in words. */
function WhoWhen({ people }: { people: TeamMemberDay[] }) {
  const { active } = useWorkspace();
  const here = people.filter(({ shifts }) => shifts.length);
  const lines = here.map(({ shifts }) => shifts.map(lineOf));
  const { axis, marks } = useHours(axisOf(lines.flat()), active.time_zone);
  return (
    <div className="who-when" aria-hidden="true">
      <div className="hour-marks">
        {marks.map(({ time, part, name }) => (
          <span
            key={time}
            className={part < 0.05 ? 'is-first' : part > 0.95 ? 'is-last' : undefined}
            style={{ insetInlineStart: `${part * 100}%` }}
          >
            {name}
          </span>
        ))}
      </div>
      {here.map(({ user_id, name }, index) => (
        <div key={user_id}>
          <strong>
            <bdi>{name}</bdi>
          </strong>
          <div className="on-hours">
            {marks.map(({ time, part }) => (
              <i key={time} style={{ insetInlineStart: `${part * 100}%` }} />
            ))}
            <DayLine spans={lines[index]} axis={axis} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Hours({ value: { day, today, people } }: { value: TeamAttendance }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { time, length } = useAttendanceFormats();
  const now = day === today;
  const shown = now ? people : people.filter(({ shifts }) => shifts.length);
  if (!shown.length) return <Empty icon="shift" title={t.shiftNobody} />;
  const sum = (
    shifts: TeamMemberDay['shifts'],
    part: 'netSeconds' | 'breakSeconds' | 'disconnectedSeconds' | 'activeSeconds',
  ) => (shifts.length ? length(shifts.reduce((total, { summary }) => total + summary[part], 0)) : '–');
  return (
    <>
      <h2>{t.shiftWhoWhen}</h2>
      {shown.some(({ shifts }) => shifts.length) && <WhoWhen people={shown} />}
      <NumberTable role="group" aria-label={t.shiftTeamTitle}>
        <table className="numbers is-pinned">
          <thead>
            <tr>
              <th scope="col">{t.repPerson}</th>
              {now && <th scope="col">{t.shiftNow}</th>}
              <th scope="col">{t.shiftStarts}</th>
              <th scope="col">{t.shiftEnds}</th>
              <th scope="col">{t.shiftNet}</th>
              <th scope="col">{t.shiftBreaks}</th>
              <th scope="col">{t.shiftLost}</th>
              <th scope="col">{t.shiftActive}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ user_id, name, state, shifts }) => {
              const [first, last] = [shifts[0], shifts.at(-1)];
              return (
                <tr key={user_id}>
                  <th scope="row">
                    <Link className="with-face" href={personLink(user_id)}>
                      <Person id={user_id} name={name} travels={false} />
                    </Link>
                    {shifts.length > 1 && (
                      <span className="hint">{fill(t.shiftCount, { count: count(shifts.length) })}</span>
                    )}
                  </th>
                  {now && (
                    <td>
                      <State {...states[state]}>{t[`shiftIs_${state}`]}</State>
                    </td>
                  )}
                  <td>{first ? time(first.summary.startedAt, day) : '–'}</td>
                  <td>
                    {last?.summary.endedAt
                      ? time(last.summary.endedAt, day)
                      : last?.flaggedAt
                        ? t.shiftDid_shift_flagged
                        : '–'}
                  </td>
                  <td>
                    <strong>{sum(shifts, 'netSeconds')}</strong>
                  </td>
                  <td>{sum(shifts, 'breakSeconds')}</td>
                  <td>{sum(shifts, 'disconnectedSeconds')}</td>
                  <td>{sum(shifts, 'activeSeconds')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </NumberTable>
      <FiguresHelp />
    </>
  );
}

/** The days of one person, for whoever leads them. */
export function PersonShifts({ person }: { person: string }) {
  const t = useText();
  const { colleagues } = useWorkspace().snapshot;
  const list = useAttendance(person);
  const name = list.page?.person.name ?? colleagues.find(({ user_id }) => user_id === person)?.name;
  return (
    <ShiftPage
      title={name ? fill(t.shiftOf, { name }) : t.shiftTeamTitle}
      back={{ href: '/shift/team', label: t.shiftTeamBack }}
      lead
    >
      {!name && list.failed ? <Empty icon="user" title={t.missing} /> : <Days list={list} />}
    </ShiftPage>
  );
}
