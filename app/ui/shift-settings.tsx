'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Page } from './frame';
import { useText } from './preferences';
import { Save } from './save';
import { useWorkspace } from './session';

const limits = [
  { name: 'idleMinutes', label: 'shiftIdle', help: 'shiftIdleHelp', min: 1, max: 60 },
  { name: 'silenceMinutes', label: 'shiftSilence', help: 'shiftSilenceHelp', min: 3, max: 60 },
  { name: 'longestHours', label: 'shiftLongest', help: 'shiftLongestHelp', min: 4, max: 24 },
] as const;

export function ShiftSettings() {
  const t = useText();
  const { snapshot, run, write, ask } = useWorkspace();
  const policy = snapshot.attendancePolicy;
  const [on, setOn] = useState(!!policy?.shifts);
  if (!policy) return null;
  return (
    <Page
      title={t.shiftSettings}
      note={t.shiftSettingsHelp}
      actions={
        policy.shifts && (
          <Link className="button quiet" href="/shift/team">
            {t.shiftTeamTitle}
          </Link>
        )
      }
    >
      <form
        className="panel stack"
        key={JSON.stringify(policy)}
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const shifts = fields.has('shifts');
          const save = async () => {
            const stops = policy.shifts && !shifts;
            if (
              stops &&
              !(await ask({ title: t.shiftStopAsk, detail: t.shiftStopHelp, confirm: t.shiftStop }))
            )
              return;
            await run(() =>
              write({
                action: 'attendance-policy',
                policy: {
                  shifts,
                  // While shifts are off the numbers are not on the page, and stay as they were.
                  ...Object.fromEntries(
                    limits.map(({ name }) => [name, Number(fields.get(name) ?? policy[name])]),
                  ),
                },
              }),
            );
          };
          void save();
        }}
      >
        <label className="toggle is-switch">
          <input
            name="shifts"
            type="checkbox"
            checked={on}
            onChange={(event) => setOn(event.target.checked)}
          />
          <span className="stack tight">
            <strong>{t.shiftUse}</strong>
            <span className="hint">{t.shiftUseHelp}</span>
          </span>
        </label>
        {on ? (
          <div className="stack unfolds rows-apart is-led">
            {limits.map(({ name, label, help, min, max }) => (
              <label className="number-line" key={name}>
                <span>
                  {t[label]}
                  <span className="hint">{t[help]}</span>
                </span>
                <input name={name} type="number" min={min} max={max} required defaultValue={policy[name]} />
              </label>
            ))}
          </div>
        ) : (
          <p className="muted">{t.shiftsOffNow}</p>
        )}
        <div>
          <Save>{t.shiftSave}</Save>
        </div>
      </form>
    </Page>
  );
}
