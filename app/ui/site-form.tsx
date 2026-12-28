'use client';

import { useId, useState } from 'react';
import type { Integration } from '../../src/integrations';
import type { en } from '../language';
import { Icon } from './icons';
import { fill, useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';

/** Where prices, orders and payments are kept, for a business that has such a place. */
export function SiteForm({
  site,
  busy,
  save,
}: {
  site?: Integration;
  busy: boolean;
  /** Answers with an error code, or nothing once saved. */
  save: (action: object) => Promise<string | undefined>;
}) {
  const t = useText();
  const { active, notify, run, post } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const [problem, setProblem] = useState<keyof typeof en>();
  const help = useId();
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const typed = (name: string) => String(fields.get(name)).trim() || null;
        const endpoint = typed('endpoint');
        setProblem(undefined);
        void save({ action: 'commerce-site', endpoint, paymentLink: typed('paymentLink') }).then((code) => {
          if (!code) return notify(endpoint ? 'siteStarts' : 'saved');
          setProblem(code === 'invalid' ? 'siteInvalid' : 'connectionsError');
        });
      }}
    >
      <label>
        {t.shopAddress}
        <input
          name="endpoint"
          type="url"
          maxLength={500}
          defaultValue={site?.endpoint ?? ''}
          dir="ltr"
          placeholder="https://"
          aria-describedby={`${help}-site`}
        />
      </label>
      <p id={`${help}-site`} className="hint">
        {t.shopAddressHelp}
      </p>
      <label>
        {t.paymentPage}
        <input
          name="paymentLink"
          maxLength={500}
          defaultValue={site?.payment_link ?? ''}
          dir="ltr"
          inputMode="url"
          placeholder="https://…/{ref}"
          aria-describedby={`${help}-page`}
        />
      </label>
      <p id={`${help}-page`} className="hint">
        {t.paymentPageHelp}
      </p>
      {problem && (
        <div role="alert">
          <p className="is-late">{t[problem]}</p>
        </div>
      )}
      {site?.endpoint && (
        <p className={`small ${site.sync_failure ? 'is-late' : 'muted'}`} role="status">
          {site.sync_failure
            ? t.compareFailed
            : site.synced_at
              ? fill(t.siteReached, { time: date(site.synced_at) })
              : t.neverCompared}
        </p>
      )}
      {site?.endpoint && site.confirmed_by && (
        <p className="small muted">
          {fill(t.siteApproved, { by: site.confirmed_by, time: date(site.confirmed_at!) })}
        </p>
      )}
      <div className="row">
        <Save className={site?.endpoint ? 'quiet' : 'primary'} working={busy} failed={!!problem}>
          {t.saveSite}
        </Save>
        {site?.endpoint && (
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await post('/api/sales', { action: 'reconcile' });
                notify('comparing');
              })
            }
          >
            <Icon name="refresh" size={20} />
            {t.checkSite}
          </button>
        )}
      </div>
    </form>
  );
}

export const units = { minutes: 1, hours: 60, days: 1440 };
export type Unit = keyof typeof units;
export const unitOf = (minutes: number): Unit =>
  minutes % 1440 === 0 ? 'days' : minutes % 60 === 0 ? 'hours' : 'minutes';

/** How long a customer who paid may wait before someone is told. */
export function DelayLimit() {
  const t = useText();
  const { active, busy, submit, write } = useWorkspace();
  const minutes = active.fulfil_minutes;
  const unit = unitOf(minutes);
  const [chosen, setChosen] = useState<Unit>(unit);
  const help = useId();
  return (
    <form
      className="section"
      onSubmit={(event) =>
        submit(event, (fields) =>
          write({ action: 'fulfil-limit', minutes: Number(fields.get('length')) * units[chosen] }),
        )
      }
    >
      <h2>{t.delayTitle}</h2>
      <div className="fields">
        <label>
          {t.delayLimit}
          <input
            key={minutes}
            name="length"
            type="number"
            required
            min={chosen === 'minutes' ? 5 : 1}
            max={Math.floor(43_200 / units[chosen])}
            defaultValue={minutes / units[unit]}
            aria-describedby={help}
          />
        </label>
        <label>
          {t.delayUnit}
          <select value={chosen} onChange={(event) => setChosen(event.target.value as Unit)}>
            {(Object.keys(units) as Unit[]).map((name) => (
              <option key={name} value={name}>
                {t[name]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p id={help} className="hint">
        {t.delayLimitHelp}
      </p>
      <div>
        <button className="quiet" disabled={busy}>
          {t.saveLimit}
        </button>
      </div>
    </form>
  );
}
