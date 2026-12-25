'use client';

import { Page } from './frame';
import { useText } from './preferences';
import { useWorkspace } from './session';

const limits = [
  { name: 'idleMinutes', label: 'shiftIdle', help: 'shiftIdleHelp', min: 1, max: 60 },
  { name: 'silenceMinutes', label: 'shiftSilence', help: 'shiftSilenceHelp', min: 3, max: 60 },
  { name: 'longestHours', label: 'shiftLongest', help: 'shiftLongestHelp', min: 4, max: 24 },
] as const;

export function ShiftSettings() {
  const t = useText();
  const { snapshot, busy, run, write, ask } = useWorkspace();
  const policy = snapshot.attendancePolicy;
  if (!policy) return null;
  return (
    <Page title={t.shiftSettings} note={t.shiftSettingsHelp}>
      <form
        className="stack"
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
                  ...Object.fromEntries(limits.map(({ name }) => [name, Number(fields.get(name))])),
                },
              }),
            );
          };
          void save();
        }}
      >
        <label className="toggle">
          <input name="shifts" type="checkbox" defaultChecked={policy.shifts} />
          <span className="stack tight">
            {t.shiftUse}
            <span className="hint">{t.shiftUseHelp}</span>
          </span>
        </label>
        {limits.map(({ name, label, help, min, max }) => (
          <label key={name}>
            {t[label]}
            <input
              className="short"
              name={name}
              type="number"
              min={min}
              max={max}
              required
              defaultValue={policy[name]}
            />
            <span className="hint">{t[help]}</span>
          </label>
        ))}
        <div>
          <button className="primary" disabled={busy}>
            {t.shiftSave}
          </button>
        </div>
      </form>
    </Page>
  );
}
