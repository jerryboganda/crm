'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Correction, TeamAttendance, TeamMemberDay } from '../../src/attendance';
import { useRecord } from './data';
import { Export } from './export';
import { NumberTable } from './number-table';
import { fill, useText } from './preferences';
import { useDays } from './reports/frame';
import { useFormats, useWorkspace } from './session';
import { Compared, Days, FiguresHelp, ShiftPage, useAttendance, useAttendanceFormats } from './shift';
import { ThreadLoader } from './thread-line';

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
  return (
    <>
      {error && (
        <div role="alert" className="stack tight">
          <p>{t.shiftError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {value && value.corrections.length > 0 && (
        <section className="section">
          <div className="stack tight">
            <h2>{t.shiftToDecide}</h2>
            <p className="muted">{t.shiftToDecideHelp}</p>
          </div>
          {value.corrections.map((correction) => (
            <Decide key={correction.id} correction={correction} />
          ))}
        </section>
      )}
      {value && value.leftOpen.length > 0 && (
        <section className="section">
          <div className="stack tight">
            <h2>{t.shiftLeftOpen}</h2>
            <p className="muted">{t.shiftLeftOpenHelp}</p>
          </div>
          <ul className="lines">
            {value.leftOpen.map(({ id, user_id, name, started_at }) => (
              <li key={id}>
                <Link className="line" href={personLink(user_id)}>
                  <strong>
                    <bdi>{name}</bdi>
                  </strong>
                  <span className="small muted">{fill(t.shiftUnfinished, { time: date(started_at) })}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="section">
        <div className="fields">
          <label className="short">
            {t.shiftDay}
            <input
              type="date"
              value={chosen || value?.today || ''}
              max={value?.today}
              onChange={(event) => setChosen(event.target.value)}
            />
          </label>
        </div>
        {!value && !error && <ThreadLoader label={t.loading} />}
        {value && <Export kind="attendance" query={new URLSearchParams({ day: value.day })} />}
        {value && <Hours value={value} />}
      </section>
    </>
  );
}

const personLink = (id: string) => `/shift/team/${encodeURIComponent(id)}`;

function Decide({ correction }: { correction: Correction }) {
  const t = useText();
  const { busy, submit, write } = useWorkspace();
  const { dayOf } = useAttendanceFormats();
  const day = useDays();
  const on = dayOf(correction.before.startedAt);
  return (
    <form
      className="panel stack"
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
      <h3>
        <bdi>{correction.person}</bdi> · {day(on)}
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
        <button className="primary" value="approve" disabled={busy}>
          {t.shiftApprove}
        </button>
        <button className="quiet" value="refuse" disabled={busy}>
          {t.shiftRefuse}
        </button>
      </div>
    </form>
  );
}

const states: Record<TeamMemberDay['state'], 'good' | 'muted' | 'late'> = {
  available: 'good',
  busy: 'muted',
  break: 'muted',
  disconnected: 'late',
  off: 'muted',
};

function Hours({ value: { day, today, people } }: { value: TeamAttendance }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { time, length } = useAttendanceFormats();
  const now = day === today;
  const shown = now ? people : people.filter(({ shifts }) => shifts.length);
  if (!shown.length) return <p className="muted">{t.shiftNobody}</p>;
  const sum = (
    shifts: TeamMemberDay['shifts'],
    part: 'netSeconds' | 'breakSeconds' | 'disconnectedSeconds' | 'activeSeconds',
  ) => (shifts.length ? length(shifts.reduce((total, { summary }) => total + summary[part], 0)) : '–');
  return (
    <>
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
                    <Link href={personLink(user_id)}>
                      <bdi>{name}</bdi>
                    </Link>
                    {shifts.length > 1 && (
                      <span className="hint">{fill(t.shiftCount, { count: count(shifts.length) })}</span>
                    )}
                  </th>
                  {now && <td className={`shift-is-${states[state]}`}>{t[`shiftIs_${state}`]}</td>}
                  <td>{first ? time(first.summary.startedAt, day) : '–'}</td>
                  <td>
                    {last?.summary.endedAt
                      ? time(last.summary.endedAt, day)
                      : last?.flaggedAt
                        ? t.shiftDid_shift_flagged
                        : '–'}
                  </td>
                  <td>{sum(shifts, 'netSeconds')}</td>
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
    <ShiftPage title={name ? fill(t.shiftOf, { name }) : t.shiftTeamTitle} lead>
      {!name && list.failed ? <p>{t.missing}</p> : <Days list={list} />}
    </ShiftPage>
  );
}
