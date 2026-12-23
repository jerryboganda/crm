'use client';

import type { Rates } from '../../src/reports/spend';
import { useRecord } from './data';
import { Page } from './frame';
import { fill, usePreferences, useText } from './preferences';
import { useDays } from './reports/frame';
import { useWorkspace } from './session';
import { ThreadLoader } from './thread-line';
import { localOf } from './clock';

export function ExchangeRates() {
  const t = useText();
  const { locale } = usePreferences();
  const { active, busy, run, post, submit, notify, ask } = useWorkspace();
  const { value, error, retry } = useRecord<Rates>('/api/rates');
  const day = useDays();
  const owner = active.role === 'owner';
  const save = async (action: object) => {
    await post('/api/rates', action);
    retry();
    notify('saved');
  };
  const missing = value?.used.filter((code) => !value.rates.some(({ currency }) => currency === code)) ?? [];
  const names = new Intl.DisplayNames(locale, { type: 'currency' });
  return (
    <Page title={t.ratesTitle} note={t.ratesHelp}>
      {error && (
        <div role="alert" className="row">
          <p>{t.ratesLoadError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          {missing.length > 0 ? (
            <p>
              <strong>{fill(t.ratesMissing, { currencies: missing.join(', ') })}</strong>
            </p>
          ) : (
            !value.used.length && <p className="muted">{fill(t.ratesNotNeeded, { home: value.home })}</p>
          )}
          {!owner && <p className="muted">{t.ratesOwner}</p>}
          {owner && (
            <form
              // A saved rate can answer the missing currency, so the form starts again at the next one.
              key={`${value.rates.length} ${missing[0] ?? ''}`}
              className="section"
              onSubmit={(event) =>
                submit(event, (fields) =>
                  save({
                    action: 'set',
                    currency: fields.get('currency'),
                    day: fields.get('day'),
                    rate: String(fields.get('rate')).trim(),
                  }),
                )
              }
            >
              <div className="fields">
                <label>
                  {t.repCurrency}
                  <select name="currency" required defaultValue={missing[0] ?? value.used[0] ?? 'USD'}>
                    {[...new Set([...missing, ...value.used, ...Intl.supportedValuesOf('currency')])]
                      .filter((code) => code !== value.home)
                      .map((code) => (
                        <option key={code} value={code}>
                          {code} · {names.of(code)}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  {t.ratesFrom}
                  <input
                    name="day"
                    type="date"
                    required
                    defaultValue={localOf(Date.now(), active.time_zone).slice(0, 10)}
                  />
                </label>
                <label>
                  {fill(t.ratesValue, { home: value.home })}
                  <input
                    name="rate"
                    required
                    inputMode="decimal"
                    dir="ltr"
                    pattern="\s*[0-9]{1,9}(\.[0-9]{1,10})?\s*"
                    placeholder="0.79"
                    autoComplete="off"
                  />
                </label>
              </div>
              <div>
                <button className="primary" disabled={busy}>
                  {t.ratesSave}
                </button>
              </div>
            </form>
          )}
          {value.rates.length > 0 && (
            <ul className="lines">
              {value.rates.map((row) => {
                const words = fill(t.ratesLine, { currency: row.currency, rate: row.rate, home: value.home });
                return (
                  <li className="line line-wraps" key={`${row.currency} ${row.day}`}>
                    <span className="stack tight">
                      <strong>{words}</strong>
                      <span className="small muted">
                        {fill(t.ratesSetBy, { day: day(row.day), name: row.by })}
                      </span>
                    </span>
                    {owner && (
                      <button
                        className="quiet"
                        disabled={busy}
                        aria-label={`${t.remove}: ${words}`}
                        onClick={() =>
                          void ask({
                            title: words,
                            detail: fill(t.ratesSetBy, { day: day(row.day), name: row.by }),
                            confirm: t.remove,
                          }).then((agreed) => {
                            if (agreed)
                              void run(() =>
                                save({ action: 'remove', currency: row.currency, day: row.day }),
                              );
                          })
                        }
                      >
                        {t.remove}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Page>
  );
}
