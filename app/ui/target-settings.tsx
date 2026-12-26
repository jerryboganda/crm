'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { CommissionRules } from '../../src/commission';
import { basisPoints, currencyDigits, minorUnits } from '../../src/money';
import { mostTarget, periodOf, targetPeriods, type TargetPeriod } from '../../src/target-periods';
import type { SetTarget, TargetSettings as Settings } from '../../src/targets';
import type { en } from '../language';
import { useRecord } from './data';
import { Page } from './frame';
import { fill, usePreferences, useText } from './preferences';
import { useDays } from './reports/frame';
import { useFormats, useWorkspace } from './session';
import { periodNames } from './targets';
import { ThreadLoader } from './thread-line';

const inLine: Record<TargetPeriod, keyof typeof en> = {
  day: 'setTargetPerDay',
  week: 'setTargetPerWeek',
  month: 'setTargetPerMonth',
};

/** Saves about targets or commission, then shows what the server made of it. */
function useSave(done: () => void) {
  const { post, notify } = useWorkspace();
  return async (action: object) => {
    await post('/api/targets', action);
    done();
    notify('saved');
  };
}

/** The value names a person or a team, and is empty for everyone. */
const whomIn = (fields: FormData) => {
  const [kind, id] = String(fields.get('for')).split(/ (.*)/);
  return kind ? { [kind]: id } : {};
};

function Whom({ settings, whole }: { settings: Settings; whole: string | null }) {
  const t = useText();
  const { people, teams } = settings;
  return (
    <label>
      {t.setTargetFor}
      <select name="for">
        {whole && <option value="">{whole}</option>}
        <optgroup label={t.targetPeople}>
          {people.map(({ id, name }) => (
            <option key={id} value={`person ${id}`}>
              {name}
            </option>
          ))}
        </optgroup>
        {teams.length > 0 && (
          <optgroup label={t.targetTeams}>
            {teams.map(({ id, name }) => (
              <option key={id} value={`team ${id}`}>
                {name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </label>
  );
}

export function TargetSettings() {
  const t = useText();
  const { value, error, retry } = useRecord<Settings>('/api/targets?view=settings');
  return (
    <Page
      title={t.setTargetsTitle}
      note={t.setTargetsHelp}
      actions={
        <Link className="line-link" href="/sales/targets">
          {t.targetsLink}
        </Link>
      }
    >
      {error && (
        <div role="alert" className="row">
          <p>{error === 'missing' ? t.denied : t.targetsLoadError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          <TargetForm settings={value} done={retry} />
          {value.targets.length ? (
            <ul className="lines">
              {value.targets.map((target) => (
                <TargetLine key={target.id} target={target} settings={value} done={retry} />
              ))}
            </ul>
          ) : (
            <p className="muted">{t.setTargetNone}</p>
          )}
          {value.commission && <Rules settings={value} commission={value.commission} done={retry} />}
        </>
      )}
    </Page>
  );
}

function TargetForm({ settings, done }: { settings: Settings; done: () => void }) {
  const t = useText();
  const { active, busy, submit } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const save = useSave(done);
  const [period, setPeriod] = useState<TargetPeriod>('month');
  const [wrong, setWrong] = useState('');
  const { home, today } = settings;
  const digits = currencyDigits(home);
  return (
    <form
      className="section"
      onChange={() => setWrong('')}
      onSubmit={(event) => {
        const form = event.currentTarget;
        const fields = new FormData(form);
        const [typedDeals, typedValue] = ['deals', 'value'].map((name) => String(fields.get(name)).trim());
        const deals = typedDeals ? minorUnits(typedDeals, 0) : null;
        const value = typedValue ? minorUnits(typedValue, digits, mostTarget) : null;
        const problem =
          !typedDeals && !typedValue
            ? t.setTargetNeed
            : deals === undefined || (deals ?? 0) > 1_000_000
              ? t.setTargetNeed
              : value === undefined
                ? fill(t.amountInvalid, { digits: count(digits) })
                : '';
        setWrong(problem);
        if (problem) return event.preventDefault();
        submit(event, async () => {
          await save({
            action: 'set-target',
            ...whomIn(fields),
            period,
            day: fields.get('day'),
            deals,
            value,
          });
          for (const name of ['deals', 'value'])
            (form.elements.namedItem(name) as HTMLInputElement).value = '';
        });
      }}
    >
      <div className="fields">
        <Whom settings={settings} whole={settings.wholeBusiness ? t.targetBusiness : null} />
        <label>
          {t.setTargetEvery}
          <select value={period} onChange={(event) => setPeriod(event.target.value as TargetPeriod)}>
            {targetPeriods.map((name) => (
              <option key={name} value={name}>
                {t[periodNames[name]]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t.setTargetFrom}
          <input
            name="day"
            type="date"
            required
            defaultValue={today}
            min={periodOf(period, today).from}
            aria-describedby="target-snap"
          />
        </label>
        <label>
          {t.setTargetDeals}
          <input
            name="deals"
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={!!wrong}
            aria-describedby={wrong ? 'target-wrong' : undefined}
          />
        </label>
        <label>
          {fill(t.setTargetMoney, { currency: home })}
          <input
            name="value"
            inputMode="decimal"
            autoComplete="off"
            aria-invalid={!!wrong}
            aria-describedby={wrong ? 'target-wrong' : undefined}
          />
        </label>
      </div>
      <p className="hint" id="target-snap">
        {t.setTargetSnap}
      </p>
      {wrong && (
        <p id="target-wrong" className="notice warning" role="alert">
          {wrong}
        </p>
      )}
      <div>
        <button className="primary" disabled={busy}>
          {t.setTargetSave}
        </button>
      </div>
    </form>
  );
}

function TargetLine({ target, settings, done }: { target: SetTarget; settings: Settings; done: () => void }) {
  const t = useText();
  const { active, busy, run, ask } = useWorkspace();
  const { count, money } = useFormats(active.time_zone);
  const day = useDays();
  const save = useSave(done);
  const { user_id: person, team_id: team, period, starts_on, deals, value, currency, by } = target;
  const name =
    [...settings.people, ...settings.teams].find(({ id }) => id === (person ?? team))?.name ??
    t.targetBusiness;
  const words = fill(t.setTargetLine, { name, period: t[inLine[period]] });
  const later = starts_on > settings.today;
  return (
    <li className="line line-wraps">
      <span className="stack tight">
        <strong>{words}</strong>
        <span>
          {[deals && fill(t.targetDealCount, { count: count(deals) }), value && money(value, currency)]
            .filter(Boolean)
            .join(' · ') || t.targetNotSet}
        </span>
        <span className="small muted">{fill(t.setTargetBy, { day: day(starts_on), name: by })}</span>
      </span>
      {(deals || value) && (
        <button
          className="quiet"
          disabled={busy}
          aria-label={`${t.setTargetRemove}: ${words}`}
          onClick={() =>
            void ask({
              title: words,
              detail: later
                ? t.setTargetRemoveLater
                : fill(t.setTargetRemoveHelp, { period: t[inLine[period]] }),
              confirm: t.setTargetRemove,
            }).then((agreed) => {
              if (agreed)
                void run(() =>
                  save({
                    action: 'set-target',
                    ...(person && { person }),
                    ...(team && { team }),
                    period,
                    day: later ? starts_on : settings.today,
                    deals: null,
                    value: null,
                  }),
                );
            })
          }
        >
          {t.setTargetRemove}
        </button>
      )}
    </li>
  );
}

function Rules({
  settings,
  commission: { rules, closedThrough },
  done,
}: {
  settings: Settings;
  commission: CommissionRules;
  done: () => void;
}) {
  const t = useText();
  const { locale } = usePreferences();
  const { busy, submit, run, ask } = useWorkspace();
  const day = useDays();
  const save = useSave(done);
  const [wrong, setWrong] = useState(false);
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 });
  const { today } = settings;
  return (
    <section className="section" aria-labelledby="commission">
      <h2 id="commission">{t.commissionTitle}</h2>
      <p className="muted">{t.commissionHelp}</p>
      {closedThrough && <p className="muted">{fill(t.commissionAfter, { day: day(closedThrough) })}</p>}
      {!rules.some(({ through }) => !through) && <p>{t.commissionOff}</p>}
      {rules.length > 0 && (
        <ul className="lines">
          {rules.map(({ id, who, kind, subject, starts_on, rate_bps: rate, through, by }) => {
            const name = kind === 'everyone' ? t.commissionEveryone : (who ?? '');
            const words =
              rate === null
                ? fill(t.commissionEnds, { name })
                : fill(t.commissionLine, { name, rate: percent.format(rate / 10_000) });
            return (
              <li className="line line-wraps" key={id}>
                <span className="stack tight">
                  <strong>{words}</strong>
                  <span className="small muted">
                    {fill(t.setTargetBy, { day: day(starts_on), name: by })}
                    {through && <> · {fill(t.commissionUntil, { day: day(through) })}</>}
                  </span>
                </span>
                {rate !== null && !through && (
                  <button
                    className="quiet"
                    disabled={busy}
                    aria-label={`${t.commissionEnd}: ${words}`}
                    onClick={() =>
                      void ask({
                        title: words,
                        detail: starts_on > today ? t.commissionEndLater : t.commissionEndHelp,
                        confirm: t.commissionEnd,
                      }).then((agreed) => {
                        if (agreed)
                          void run(() =>
                            save({
                              action: 'set-commission',
                              ...(kind !== 'everyone' && { [kind]: subject }),
                              from: starts_on > today ? starts_on : today,
                              rate: null,
                            }),
                          );
                      })
                    }
                  >
                    {t.commissionEnd}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <form
        className="stack"
        onChange={() => setWrong(false)}
        onSubmit={(event) => {
          const fields = new FormData(event.currentTarget);
          const rate = basisPoints(String(fields.get('rate')));
          setWrong(rate === undefined);
          if (rate === undefined) return event.preventDefault();
          submit(event, () =>
            save({ action: 'set-commission', ...whomIn(fields), from: fields.get('from'), rate }),
          );
        }}
      >
        <div className="fields">
          <Whom settings={settings} whole={t.commissionEveryone} />
          <label>
            {t.setTargetFrom}
            <input name="from" type="date" required defaultValue={today} />
          </label>
          <label>
            {t.commissionRate}
            <input
              name="rate"
              required
              inputMode="decimal"
              autoComplete="off"
              aria-invalid={wrong}
              aria-describedby={wrong ? 'rate-wrong' : undefined}
            />
          </label>
        </div>
        {wrong && (
          <p id="rate-wrong" className="notice warning" role="alert">
            {t.commissionRateWrong}
          </p>
        )}
        <div>
          <button className="quiet" disabled={busy}>
            {t.commissionSave}
          </button>
        </div>
      </form>
    </section>
  );
}
