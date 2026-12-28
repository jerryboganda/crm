'use client';

import { useState, type CSSProperties } from 'react';
import { Page } from './frame';
import { Icon } from './icons';
import { fill, usePreferences, useText } from './preferences';
import { useDays } from './reports/frame';
import { Save } from './save';
import { useWorkspace } from './session';
import { DelayLimit } from './site-form';

type Times = { opens: string; closes: string };
type Day = Times & { on: boolean };
const weekdays = [1, 2, 3, 4, 5, 6, 7];
const usual: Times = { opens: '09:00', closes: '17:00' };

export function WorkingHours() {
  const t = useText();
  const { snapshot } = useWorkspace();
  const policy = snapshot.escalationPolicy;
  if (!policy) return null;
  return (
    <Page title={t.escalationSettings} note={t.workHourHelp}>
      <Policy key={JSON.stringify(policy)} policy={policy} />
      <div className="panel">
        <DelayLimit />
      </div>
    </Page>
  );
}

function Policy({
  policy,
}: {
  policy: NonNullable<ReturnType<typeof useWorkspace>['snapshot']['escalationPolicy']>;
}) {
  const t = useText();
  const { submit, write } = useWorkspace();
  const [days, setDays] = useState(() =>
    weekdays.map((day): Day => {
      const open = policy.hours.find((item) => item.day === day);
      return { ...usual, ...open, on: !!open };
    }),
  );
  const [warn, setWarn] = useState(policy.warningMinutes);
  // The day whose times were typed last, which can hand them to the rest of the week.
  const [typed, setTyped] = useState<number>();
  const set = (at: number, part: Partial<Day>) =>
    setDays((all) => all.map((day, index) => (index === at ? { ...day, ...part } : day)));
  const from = typed === undefined ? undefined : days[typed];
  const differs =
    from?.on && days.some(({ on, opens, closes }) => on && (opens !== from.opens || closes !== from.closes));

  return (
    <form
      className="stack hours-form"
      onSubmit={(event) =>
        submit(event, (fields) =>
          write({
            action: 'escalation-policy',
            policy: {
              hours: days.flatMap(({ on, opens, closes }, at) =>
                on ? [{ day: at + 1, opens, closes }] : [],
              ),
              // A day that was picked and not added yet counts too.
              holidays: [...new Set(fields.getAll('holidays').map(String).filter(Boolean))].sort(),
              warningMinutes: Number(fields.get('warningMinutes')),
              escalationMinutes: Number(fields.get('escalationMinutes')),
              ...(fields.has('reassign') && { reassign: true }),
            },
          }),
        )
      }
    >
      <section className="panel stack tight" aria-labelledby="hours-week">
        <h2 id="hours-week">{t.hoursWeek}</h2>
        <div className="week">
          {days.map((day, at) => (
            <WorkDay
              key={at}
              at={at}
              day={day}
              onChange={(part) => {
                set(at, part);
                if (part.on === undefined) setTyped(at);
              }}
              onCopy={
                typed === at && differs
                  ? () => {
                      setDays((all) =>
                        all.map((one) => (one.on ? { ...one, opens: day.opens, closes: day.closes } : one)),
                      );
                      setTyped(undefined);
                    }
                  : undefined
              }
            />
          ))}
        </div>
      </section>
      <section className="panel stack" aria-labelledby="hours-reply">
        <h2 id="hours-reply">{t.hoursReply}</h2>
        <div className="fields">
          <label>
            {t.warningMinutes}
            <input
              name="warningMinutes"
              type="number"
              min={1}
              max={1439}
              required
              defaultValue={policy.warningMinutes}
              onChange={(event) => setWarn(Number(event.target.value))}
            />
          </label>
          <label>
            {t.escalationMinutes}
            <input
              name="escalationMinutes"
              type="number"
              // The warning is of no use at the moment when the target has already passed.
              min={Math.max(2, warn + 1)}
              max={1440}
              required
              defaultValue={policy.escalationMinutes}
            />
          </label>
        </div>
        <p className="small muted">{t.replyTargetHelp}</p>
        <label className="toggle is-switch">
          <input name="reassign" type="checkbox" defaultChecked={!!policy.reassign} />
          {t.replyReassign}
        </label>
      </section>
      <Holidays saved={policy.holidays} />
      <div className="foot-bar">
        <Save>{t.saveEscalationSettings}</Save>
      </div>
    </form>
  );
}

const share = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  return (hours + minutes / 60) / 24 || 0;
};

function WorkDay({
  at,
  day: { on, opens, closes },
  onChange,
  onCopy,
}: {
  at: number;
  day: Day;
  onChange: (part: Partial<Day>) => void;
  onCopy?: () => void;
}) {
  const t = useText();
  const { locale } = usePreferences();
  const name = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2026, 0, at + 5)),
  );
  return (
    <div className={`week-day ${on ? 'is-open' : ''}`} role="group" aria-label={name}>
      <label className="toggle is-switch">
        <input
          name={`working-${at + 1}`}
          type="checkbox"
          checked={on}
          onChange={(event) => onChange({ on: event.target.checked })}
        />
        {name}
      </label>
      {on ? (
        <div className="day-times">
          <label>
            <span className="day-label">{t.opensAt}</span>
            <input
              name={`opens-${at + 1}`}
              type="time"
              dir="ltr"
              required
              value={opens}
              onChange={(event) => onChange({ opens: event.target.value })}
            />
          </label>
          <label>
            <span className="day-label">{t.closesAt}</span>
            <input
              name={`closes-${at + 1}`}
              type="time"
              dir="ltr"
              required
              value={closes}
              onChange={(event) => onChange({ closes: event.target.value })}
            />
          </label>
        </div>
      ) : (
        <span className="muted day-closed">{t.dayClosed}</span>
      )}
      <span
        className="day-track"
        aria-hidden="true"
        style={{ '--from': share(opens), '--to': closes === '00:00' ? 1 : share(closes) } as CSSProperties}
      >
        <i />
      </span>
      {onCopy && (
        <button type="button" className="text unfolds day-copy" onClick={onCopy}>
          <Icon name="copy" size={20} />
          {t.hoursCopy}
        </button>
      )}
    </div>
  );
}

function Holidays({ saved }: { saved: string[] }) {
  const t = useText();
  const show = useDays();
  const [days, setDays] = useState(() => [...saved].sort());
  const [day, setDay] = useState('');
  const add = () => {
    if (day) setDays((all) => [...new Set([...all, day])].sort());
    setDay('');
  };
  return (
    <section className="panel stack" aria-labelledby="hours-holidays">
      <h2 id="hours-holidays">{t.holidays}</h2>
      {days.length === 0 && <p className="muted">{t.holidaysNone}</p>}
      {days.length > 0 && (
        <ul className="filter-chips">
          {days.map((one) => (
            <li key={one}>
              <input type="hidden" name="holidays" value={one} />
              <button
                type="button"
                className="filter-chip"
                aria-label={fill(t.holidayRemove, { day: show(one) })}
                onClick={() => setDays((all) => all.filter((other) => other !== one))}
              >
                {show(one)}
                <Icon name="close" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="row holiday-add">
        <label>
          {t.holidayDay}
          <input
            type="date"
            name="holidays"
            value={day}
            onChange={(event) => setDay(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              add();
            }}
          />
        </label>
        <button type="button" className="quiet" disabled={!day} onClick={add}>
          <Icon name="plus" size={20} />
          {t.holidayAdd}
        </button>
      </div>
    </section>
  );
}
