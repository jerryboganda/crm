'use client';

import Link from 'next/link';
import type { AdAccount, AdAccounts as Read } from '../../src/ad-accounts';
import type { en } from '../language';
import { zoneName } from './clock';
import { useRecord } from './data';
import { Page } from './frame';
import { fill, usePreferences, useText } from './preferences';
import { adFailures } from './reports/costs';
import { useDays } from './reports/frame';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

type Label = keyof typeof en;
const path = '/api/ad-accounts';

function useSend() {
  const { post, refresh, notify } = useWorkspace();
  return async (action: object, said: Label) => {
    await post(path, action);
    await refresh();
    notify(said);
  };
}

export function AdAccounts() {
  const t = useText();
  const { value, error, retry } = useRecord<Read>(path);
  return (
    <Page
      title={t.adTitle}
      note={t.adHelp}
      actions={
        <Link className="line-link" href="/overview/campaigns">
          {t.adReport}
        </Link>
      }
    >
      {error && (
        <div role="alert" className="stack tight">
          <p>{t.cvError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          <section className="section" aria-label={t.adAccounts}>
            <h2>{t.adAccounts}</h2>
            {!value.accounts.length ? (
              <p>{t.adNone}</p>
            ) : (
              <ul className="lines">
                {value.accounts.map((account) => (
                  <li key={account.id} className="stack tight rehearsal-row">
                    <Account account={account} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="section" aria-label={t.adAdd}>
            <h2>{t.adAdd}</h2>
            <p className="muted">{t.adAddHelp}</p>
            <Connection key={value.accounts.length} today={value.today} />
          </section>
        </>
      )}
    </Page>
  );
}

function Account({ account }: { account: AdAccount }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, busy, run, ask } = useWorkspace();
  const { count, date } = useFormats(active.time_zone);
  const day = useDays();
  const send = useSend();
  const { id, name, failure, ended, syncedAt, open } = account;
  const act = (action: 'refresh' | 'stop' | 'remove', label: Label, said: Label, question?: Label) => (
    <button
      className={action === 'refresh' ? 'quiet' : 'danger'}
      disabled={busy || (action === 'refresh' && account.busy)}
      onClick={() =>
        void (
          question ? ask({ title: t[label], detail: t[question], confirm: t[label] }) : Promise.resolve(true)
        ).then((agreed) => {
          if (agreed) void run(() => send({ action, id }, said));
        })
      }
    >
      {t[label]}
      <span className="sr-only">: {name}</span>
    </button>
  );
  return (
    <>
      <h3>
        <bdi>{name}</bdi>
      </h3>
      {failure && (
        <p className="notice warning" role="alert">
          {t[adFailures[failure]]}
        </p>
      )}
      <p role="status">
        {ended
          ? t.costEnded
          : account.busy
            ? t.costReading
            : syncedAt
              ? fill(t.costRead, { time: date(syncedAt) })
              : t.adNever}
      </p>
      {open > 0 && <p>{fill(t.adOpenDays, { count: count(open) })}</p>}
      <dl className="facts">
        <dt>{t.adNumber}</dt>
        <dd>
          <bdi dir="ltr">{account.account}</bdi>
        </dd>
        <dt>{t.spendCurrency}</dt>
        <dd>
          <bdi>{account.currency}</bdi>
        </dd>
        <dt>{t.adZone}</dt>
        <dd>
          <bdi dir="ltr">{account.zone}</bdi>
        </dd>
        <dt>{t.adFrom}</dt>
        <dd>{day(account.from)}</dd>
      </dl>
      {account.shifted && (
        <p className="small">{fill(t.adShifted, { zone: zoneName(active.time_zone, locale) })}</p>
      )}
      {account.currency !== active.currency && (
        <p className="small">
          {fill(t.adCurrency, { currency: account.currency, home: active.currency })}{' '}
          <Link className="line-link" href="/settings/rates">
            {t.ratesTitle}
          </Link>
        </p>
      )}
      <div className="row">
        {!ended && act('refresh', 'adRefresh', 'adAsked')}
        {!ended && act('stop', 'adStop', 'adStopped', 'adStopAsk')}
        {ended && act('remove', 'adRemove', 'adRemoved', 'adRemoveAsk')}
      </div>
      {!ended && (
        <details>
          <summary>
            {t.adChange}
            <span className="sr-only">: {name}</span>
          </summary>
          <Connection key={account.from} account={account} today="" />
        </details>
      )}
    </>
  );
}

const before = (today: string, days: number) =>
  new Date(Date.parse(today) - days * 86_400_000).toISOString().slice(0, 10);

function Connection({ account, today }: { account?: AdAccount; today: string }) {
  const t = useText();
  const { busy, submit } = useWorkspace();
  const send = useSend();
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        const form = event.currentTarget;
        submit(event, async (fields) => {
          const token = String(fields.get('token')).trim();
          await send(
            {
              action: 'save',
              account: account?.account ?? String(fields.get('account')).trim(),
              from: fields.get('from'),
              ...(token && { token }),
            },
            'adSaved',
          );
          form.reset();
        });
      }}
    >
      <div className="fields">
        {!account && (
          <label>
            {t.adNumber}
            <input
              name="account"
              required
              dir="ltr"
              autoComplete="off"
              pattern="(act_)?\d{5,30}"
              aria-describedby="ad-number-help"
            />
            <span className="hint" id="ad-number-help">
              {t.adNumberHelp}
            </span>
          </label>
        )}
        <label>
          {t.cvToken}
          <input
            name="token"
            type="password"
            required={!account}
            dir="ltr"
            autoComplete="new-password"
            minLength={20}
            maxLength={1000}
          />
          <span className="hint">{t[account ? 'cvTokenKept' : 'adTokenHelp']}</span>
        </label>
        <label>
          {t.adFrom}
          <input name="from" type="date" required defaultValue={account?.from ?? before(today, 90)} />
          <span className="hint">{t.adFromHelp}</span>
        </label>
      </div>
      <div>
        <button className={account ? 'quiet' : 'primary'} disabled={busy}>
          {t[account ? 'adSave' : 'adConnect']}
          {account && <span className="sr-only">: {account.name}</span>}
        </button>
      </div>
    </form>
  );
}
