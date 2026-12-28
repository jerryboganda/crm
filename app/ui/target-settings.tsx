'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { CommissionRules } from '../../src/commission';
import { basisPoints, currencyDigits, minorUnits } from '../../src/money';
import { mostTarget, periodOf, targetPeriods, type TargetPeriod } from '../../src/target-periods';
import type { SetTarget, TargetSettings as Settings } from '../../src/targets';
import type { en } from '../language';
import { useRecord } from './data';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { initials, Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { fill, usePreferences, useText } from './preferences';
import { useDays } from './reports/frame';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { periodNames } from './targets';
import { Segmented } from './toolbar';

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

function Whom({
  settings,
  whole,
  autoFocus,
}: {
  settings: Settings;
  whole: string | null;
  autoFocus?: boolean;
}) {
  const t = useText();
  const { people, teams } = settings;
  return (
    <label>
      {t.setTargetFor}
      <select name="for" autoFocus={autoFocus}>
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
  // Open while there is nothing yet, and it stays open after a save: targets are set one after another.
  const [open, setOpen] = useState<boolean>();
  const none = value?.targets.length === 0;
  const setting = open ?? none;
  const add = value && !setting && (
    <button className="primary" autoFocus={open === false} onClick={() => setOpen(true)}>
      <Icon name="plus" size={20} />
      {t.setTargetOpen}
    </button>
  );
  const groups = [
    ['targetBusiness', ({ user_id, team_id }: SetTarget) => !user_id && !team_id],
    ['targetTeams', ({ team_id }: SetTarget) => !!team_id],
    ['targetPeople', ({ user_id }: SetTarget) => !!user_id],
  ] as const;
  return (
    <Page
      title={t.setTargetsTitle}
      note={t.setTargetsHelp}
      actions={
        <div className="actions">
          {!none && add}
          <Link className="button quiet" href="/sales/targets">
            {t.targetsLink}
          </Link>
        </div>
      }
    >
      {error && <LoadFault label={error === 'missing' ? t.denied : t.targetsLoadError} onRetry={retry} />}
      {!value && !error && <Skeleton label={t.loading} />}
      {value && (
        <>
          {setting && (
            <section className="panel stack" aria-label={t.setTargetOpen}>
              <h2>{t.setTargetOpen}</h2>
              <TargetForm
                settings={value}
                done={() => {
                  setOpen(true);
                  retry();
                }}
                asked={!!open}
                onClose={() => setOpen(false)}
              />
            </section>
          )}
          {none && <Empty icon="chart" title={t.setTargetNone} action={add} />}
          {!none && (
            <section className="panel stack" aria-label={t.setTargetsTitle}>
              {groups.map(([label, belongs]) => {
                const targets = value.targets.filter(belongs);
                return (
                  targets.length > 0 && (
                    <div className="period-group" key={label}>
                      <h2>{t[label]}</h2>
                      <ul className="lines">
                        {targets.map((target) => (
                          <TargetLine key={target.id} target={target} settings={value} done={retry} />
                        ))}
                      </ul>
                    </div>
                  )
                );
              })}
            </section>
          )}
          {value.commission && <Rules settings={value} commission={value.commission} done={retry} />}
        </>
      )}
    </Page>
  );
}

function TargetForm({
  settings,
  done,
  asked,
  onClose,
}: {
  settings: Settings;
  done: () => void;
  /** Somebody pressed for this form, so it takes the focus. It does not when it stands there from the start. */
  asked: boolean;
  onClose: () => void;
}) {
  const t = useText();
  const { active, submit } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const save = useSave(done);
  const [period, setPeriod] = useState<TargetPeriod>('month');
  const [wrong, setWrong] = useState('');
  const { home, today } = settings;
  const digits = currencyDigits(home);
  return (
    <form
      className="stack"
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
      <div className="stack tight">
        <span className="choice-name" aria-hidden="true">
          {t.setTargetEvery}
        </span>
        <Segmented
          label={t.setTargetEvery}
          value={period}
          options={targetPeriods.map((value) => ({ value, label: t[periodNames[value]] }))}
          onChange={setPeriod}
        />
      </div>
      <div className="fields">
        <Whom
          settings={settings}
          whole={settings.wholeBusiness ? t.targetBusiness : null}
          autoFocus={asked}
        />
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
      <div className="row">
        <Save>{t.setTargetSave}</Save>
        <button type="button" className="quiet" onClick={onClose}>
          {t.close}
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
      <div className="member-who">
        <span className="avatar" aria-hidden="true">
          {person ? initials(name) : <Icon name={team ? 'users' : 'building'} size={20} />}
        </span>
        <div className="stack tight">
          <span>
            {/* The heading over the targets of the whole business has named it already. */}
            <strong>
              <bdi>{person || team ? name : t[periodNames[period]]}</bdi>
            </strong>{' '}
            {(person || team) && <span className="small muted">{t[periodNames[period]]}</span>}
          </span>
          <strong className="target-aim">
            {[deals && fill(t.targetDealCount, { count: count(deals) }), value && money(value, currency)]
              .filter(Boolean)
              .join(' · ') || t.targetNotSet}
          </strong>
          <span className="small muted">{fill(t.setTargetBy, { day: day(starts_on), name: by })}</span>
        </div>
      </div>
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
  const [open, setOpen] = useState<boolean>();
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 });
  const { today } = settings;
  return (
    <section className="panel stack" aria-labelledby="commission">
      <div>
        <h2 id="commission">{t.commissionTitle}</h2>
        <p className="small muted">{t.commissionHelp}</p>
      </div>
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
      <Fold icon="plus" label={t.commissionAdd} open={open ?? rules.length === 0} onToggle={setOpen}>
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
            <Save className="quiet">{t.commissionSave}</Save>
          </div>
        </form>
      </Fold>
    </section>
  );
}
