'use client';

import Link from 'next/link';
import type { AdAccount, AdAccounts as Read } from '../../src/ad-accounts';
import type { en } from '../language';
import { dayPlus, zoneName } from './clock';
import { useRecord } from './data';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { PanelHead } from './panel-head';
import { fill, usePreferences, useText } from './preferences';
import { adFailures } from './reports/costs';
import { useDays } from './reports/frame';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { State } from './toolbar';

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
      {error && <LoadFault label={t.cvError} onRetry={retry} />}
      {!value && !error && <Skeleton rows={3} label={t.loading} />}
      {value && (
        <>
          <section className="section" aria-label={t.adAccounts}>
            <h2>{t.adAccounts}</h2>
            {!value.accounts.length ? (
              <Empty icon="chart" title={t.adNone} text={t.adAddHelp} />
            ) : (
              <ul className="stack">
                {value.accounts.map((account) => (
                  <li key={account.id} className="panel stack rehearsal-row">
                    <Account account={account} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-label={t.adAdd}>
            {value.accounts.length ? (
              <Fold key={value.accounts.length} icon="plus" label={t.adAdd} className="opens-panel">
                <p className="muted">{t.adAddHelp}</p>
                <Connection today={value.today} />
              </Fold>
            ) : (
              <div className="panel stack">
                <PanelHead icon="plug" title={t.adAdd} />
                <Connection today={value.today} />
              </div>
            )}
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
      {action === 'refresh' && <Icon name="refresh" size={20} />}
      {t[label]}
      <span className="sr-only">: {name}</span>
    </button>
  );
  return (
    <>
      <PanelHead icon="chart" title={<bdi>{name}</bdi>} level="h3">
        <p role="status">
          <State tone={ended ? 'off' : failure ? 'bad' : account.busy || !syncedAt ? 'wait' : 'good'}>
            {ended
              ? t.costEnded
              : account.busy
                ? t.costReading
                : syncedAt
                  ? fill(t.costRead, { time: date(syncedAt) })
                  : t.adNever}
          </State>
        </p>
      </PanelHead>
      {failure && (
        <p className="notice warning" role="alert">
          {t[adFailures[failure]]}
        </p>
      )}
      {open > 0 && <p>{fill(t.adOpenDays, { count: count(open) })}</p>}
      <dl className="fact-row">
        <div>
          <dt>{t.adNumber}</dt>
          <dd>
            <bdi dir="ltr">{account.account}</bdi>
          </dd>
        </div>
        <div>
          <dt>{t.spendCurrency}</dt>
          <dd>
            <bdi>{account.currency}</bdi>
          </dd>
        </div>
        <div>
          <dt>{t.adZone}</dt>
          <dd>
            <bdi dir="ltr">{account.zone}</bdi>
          </dd>
        </div>
        <div>
          <dt>{t.adFrom}</dt>
          <dd>{day(account.from)}</dd>
        </div>
      </dl>
      {account.shifted && (
        <p className="small">{fill(t.adShifted, { zone: zoneName(active.time_zone, locale) })}</p>
      )}
      {account.currency !== active.currency && (
        <p className="small">
          {fill(t.adCurrency, { currency: account.currency, home: active.currency })}{' '}
          <Link href="/settings/rates">{t.ratesTitle}</Link>
        </p>
      )}
      <div className="actions">
        {!ended && act('refresh', 'adRefresh', 'adAsked')}
        {!ended && (
          // Meta refused the token, and the field for a new one is the repair, so it stands open.
          <Fold
            icon="key"
            open={failure === 'token'}
            label={
              <span>
                {t.adChange}
                <span className="sr-only">: {name}</span>
              </span>
            }
          >
            <Connection key={account.from} account={account} today="" />
          </Fold>
        )}
        <span className="at-end">
          {!ended && act('stop', 'adStop', 'adStopped', 'adStopAsk')}
          {ended && act('remove', 'adRemove', 'adRemoved', 'adRemoveAsk')}
        </span>
      </div>
    </>
  );
}

function Connection({ account, today }: { account?: AdAccount; today: string }) {
  const t = useText();
  const { submit } = useWorkspace();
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
          <input name="from" type="date" required defaultValue={account?.from ?? dayPlus(today, -90)} />
          <span className="hint">{t.adFromHelp}</span>
        </label>
      </div>
      <div>
        <Save className={account ? 'quiet' : 'primary'}>
          {t[account ? 'adSave' : 'adConnect']}
          {account && <span className="sr-only">: {account.name}</span>}
        </Save>
      </div>
    </form>
  );
}
