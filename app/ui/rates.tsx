'use client';

import { useState } from 'react';
import type { Rates } from '../../src/reports/spend';
import { CurrencyOptions } from './currency-options';
import { useRecord } from './data';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { fill, usePreferences, useText } from './preferences';
import { useDays } from './reports/frame';
import { Save } from './save';
import { useWorkspace } from './session';
import { State } from './toolbar';
import { localOf } from './clock';

type Rate = Rates['rates'][number];

export function ExchangeRates() {
  const t = useText();
  const { active, post, notify } = useWorkspace();
  const { value, error, retry } = useRecord<Rates>('/api/rates');
  const owner = active.role === 'owner';
  const save = async (action: object) => {
    await post('/api/rates', action);
    retry();
    notify('saved');
  };
  const missing = value?.used.filter((code) => !value.rates.some(({ currency }) => currency === code)) ?? [];
  const [adding, setAdding] = useState<boolean>();
  const today = localOf(Date.now(), active.time_zone).slice(0, 10);
  const groups = Object.entries(Object.groupBy(value?.rates ?? [], ({ currency }) => currency));
  // A saved rate can answer the missing currency, so the form starts again at the next one.
  const again = `${value?.rates.length} ${missing[0] ?? ''}`;
  return (
    <Page title={t.ratesTitle} note={t.ratesHelp}>
      {error && <LoadFault label={t.ratesLoadError} onRetry={retry} />}
      {!value && !error && <Skeleton label={t.loading} />}
      {value && (
        <>
          {!owner && <p className="muted">{t.ratesOwner}</p>}
          {missing.length > 0 ? (
            <section className="panel stack rates-missing">
              <div className="next-words">
                <span className="sign is-signal" aria-hidden="true">
                  <Icon name="exchange" />
                </span>
                <strong>{fill(t.ratesMissing, { currencies: missing.join(', ') })}</strong>
              </div>
              {owner && <RateForm key={again} value={value} missing={missing} today={today} save={save} />}
            </section>
          ) : value.rates.length > 0 ? (
            owner && (
              <Fold
                key={again}
                look={value.used.length ? 'primary' : 'quiet'}
                icon="plus"
                label={t.ratesAdd}
                className="opens-panel"
              >
                <RateForm value={value} missing={missing} today={today} save={save} />
              </Fold>
            )
          ) : adding ? (
            <section className="panel stack" aria-label={t.ratesAdd}>
              <h2>{t.ratesAdd}</h2>
              <RateForm
                value={value}
                missing={missing}
                today={today}
                save={save}
                onClose={() => setAdding(false)}
              />
            </section>
          ) : (
            <Empty
              icon="exchange"
              title={fill(t.ratesNotNeeded, { home: value.home })}
              action={
                owner && (
                  <button className="quiet" autoFocus={adding === false} onClick={() => setAdding(true)}>
                    <Icon name="plus" size={20} />
                    {t.ratesAdd}
                  </button>
                )
              }
            />
          )}
          {groups.length > 0 && (
            <div className="panel stack">
              {groups.map(([currency, rows]) => (
                <Currency
                  key={currency}
                  code={currency}
                  rows={rows!}
                  home={value.home}
                  today={today}
                  save={save}
                />
              ))}
            </div>
          )}
        </>
      )}
    </Page>
  );
}

function RateForm({
  value,
  missing,
  today,
  save,
  onClose,
}: {
  value: Rates;
  missing: string[];
  today: string;
  save: (action: object) => Promise<void>;
  onClose?: () => void;
}) {
  const t = useText();
  const { submit } = useWorkspace();
  const [currency, setCurrency] = useState(
    missing[0] ?? value.used[0] ?? (value.home === 'USD' ? 'EUR' : 'USD'),
  );
  const [rate, setRate] = useState('');
  const codes = [...new Set([...missing, ...value.used, ...Intl.supportedValuesOf('currency')])].filter(
    (code) => code !== value.home,
  );
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, (fields) =>
          save({ action: 'set', currency, day: fields.get('day'), rate: rate.trim() }),
        )
      }
    >
      <div className="fields">
        <label>
          {t.repCurrency}
          <select
            name="currency"
            required
            autoFocus={!!onClose}
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
          >
            <CurrencyOptions codes={codes} />
          </select>
        </label>
        <label>
          {t.ratesFrom}
          <input name="day" type="date" required defaultValue={today} />
        </label>
        <label>
          {fill(t.ratesValue, { home: value.home })}
          <input
            name="rate"
            required
            inputMode="decimal"
            dir="ltr"
            pattern="\s*[0-9]{1,9}(\.[0-9]{1,10})?\s*"
            autoComplete="off"
            value={rate}
            onChange={(event) => setRate(event.target.value)}
          />
        </label>
      </div>
      {/^\s*\d+(\.\d+)?\s*$/.test(rate) && (
        <p className="rate-live" dir="ltr">
          {fill(t.ratesLive, { from: currency, rate: rate.trim(), to: value.home })}
        </p>
      )}
      <div className="row">
        <Save>{t.ratesSave}</Save>
        {onClose && (
          <button type="button" className="quiet" onClick={onClose}>
            {t.cancel}
          </button>
        )}
      </div>
    </form>
  );
}

/** One currency and its rates, the newest first. The one that counts today is named, since a later one may wait. */
function Currency({
  code,
  rows,
  home,
  today,
  save,
}: {
  code: string;
  rows: Rate[];
  home: string;
  today: string;
  save: (action: object) => Promise<void>;
}) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, busy, run, ask } = useWorkspace();
  const day = useDays();
  const sorted = [...rows].sort((one, other) => other.day.localeCompare(one.day));
  const now = sorted.find((row) => row.day <= today);
  return (
    <section className="period-group" aria-label={code}>
      <h2 suppressHydrationWarning>
        {code} · {new Intl.DisplayNames(locale, { type: 'currency' }).of(code)}
      </h2>
      <ul className="lines">
        {sorted.map((row) => {
          const words = fill(t.ratesLine, { currency: row.currency, rate: row.rate, home });
          const set = fill(t.ratesSetBy, { day: day(row.day), name: row.by });
          return (
            <li className="line" key={row.day}>
              <span className="stack tight">
                <strong className="target-aim">{words}</strong>
                <span className="small muted">{set}</span>
              </span>
              <span className="row">
                {row === now && <State tone="good">{t.ratesNow}</State>}
                {active.role === 'owner' && (
                  <button
                    className="icon-button leaves"
                    disabled={busy}
                    title={t.remove}
                    aria-label={`${t.remove}: ${words}`}
                    onClick={() =>
                      void ask({ title: words, detail: set, confirm: t.remove }).then((agreed) => {
                        if (agreed)
                          void run(() => save({ action: 'remove', currency: row.currency, day: row.day }));
                      })
                    }
                  >
                    <Icon name="trash" size={20} />
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
