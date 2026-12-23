'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { Console } from '../../src/operators';
import type { en } from '../language';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useSession } from './session';
import { useHours } from './support';
import { ThreadLoader } from './thread-line';
import { Wordmark } from './wordmark';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const jobNames: Record<string, keyof typeof en> = {
  'invitation.send': 'jobInvitation',
  'chatwoot.provision': 'jobMessaging',
  'address.check': 'jobAddress',
  'support.notify': 'jobSupport',
  'voice.transcribe': 'useTranscript',
  'reply.check': 'useCheck',
  'ai.calibrate': 'useCalibration',
};
/** The worker reports every few seconds. Two silent minutes mean it stopped, not that it is slow. */
const silence = 120_000;

export function OperatorConsole() {
  const t = useText();
  const { notify, run, post } = useSession();
  const [seen, setSeen] = useState<Console>();
  const [failed, setFailed] = useState<'operatorDenied' | 'operatorFailed'>();

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/operator', { cache: 'no-store' });
      if (!response.ok) return setFailed(response.status === 404 ? 'operatorDenied' : 'operatorFailed');
      setSeen(await response.json());
      setFailed(undefined);
    } catch {
      setFailed('operatorFailed');
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const act = (action: object, done?: () => void) =>
    void run(async () => {
      try {
        await post('/api/operator', action);
        notify('saved');
        done?.();
      } finally {
        await load();
      }
    });

  return (
    <ConsoleFrame title={t.operatorConsole}>
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t[failed]}</p>
          {failed === 'operatorFailed' && (
            <button className="quiet" onClick={() => void load()}>
              {t.retry}
            </button>
          )}
        </div>
      )}
      {!seen && !failed && <ThreadLoader label={t.loading} />}
      {seen && failed !== 'operatorDenied' && (
        <>
          <p className="muted">{t.operatorHelp}</p>
          <Health health={seen.health} />
          <Stopped jobs={seen.failed} act={act} />
          <Clients seen={seen} act={act} />
          <Owners seen={seen} act={act} />
          {seen.recovery && <Resets resets={seen.resets} act={act} />}
          <section className="section">
            <h2>{t.examplesTitle}</h2>
            <p className="muted">{t.examplesHelp}</p>
            <p>
              <Link href="/operator/examples" className="line-link">
                {t.examplesTitle}
              </Link>
            </p>
          </section>
        </>
      )}
    </ConsoleFrame>
  );
}

export function ConsoleFrame({
  title,
  back = false,
  children,
}: {
  title: string;
  back?: boolean;
  children: ReactNode;
}) {
  const t = useText();
  const { locale, setLocale } = usePreferences();
  const { snapshot, notice, bad, notify, run, post, busy, forget } = useSession();
  useEffect(() => {
    if (!notice || bad) return;
    const timer = window.setTimeout(() => notify(undefined), 6000);
    return () => window.clearTimeout(timer);
  }, [notice, bad, notify]);
  return (
    <div className="console">
      <header className="console-head">
        <Wordmark business={null} named />
        <div className="row">
          {back && (
            <Link className="button quiet" href="/operator">
              {t.operatorConsole}
            </Link>
          )}
          {snapshot?.active && (
            <Link className="button quiet" href="/today">
              {t.backToWork}
            </Link>
          )}
          <button className="quiet" onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}>
            {t.language}
          </button>
          <button
            className="text"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await post('/api/auth/sign-out', {});
                forget();
              })
            }
          >
            {t.signOut}
          </button>
        </div>
      </header>
      <main id="main" className="stack">
        <h1>{title}</h1>
        {children}
      </main>
      <div className={`toast ${notice ? 'is-shown' : ''} ${bad ? 'is-bad' : ''}`}>
        <p role="status">{notice ? t[notice] : ''}</p>
        {notice && (
          <button className="text" aria-label={t.dismiss} onClick={() => notify(undefined)}>
            {t.close}
          </button>
        )}
      </div>
    </div>
  );
}

type Act = (action: object, done?: () => void) => void;

function Health({ health }: { health: Console['health'] }) {
  const t = useText();
  const { date, count } = useFormats(zone);
  const { checked_at, worker_at, overdue_jobs, oldest_overdue } = health;
  const silent = !worker_at || Date.parse(checked_at) - Date.parse(worker_at) > silence;
  const text = !worker_at
    ? t.healthNever
    : silent
      ? fill(t.healthStopped, { time: date(worker_at) })
      : overdue_jobs
        ? fill(t.healthLate, { count: count(overdue_jobs), time: date(oldest_overdue!) })
        : t.healthGood;
  return (
    <p className={silent || overdue_jobs ? 'health is-bad' : 'health'} role="status">
      {text}
    </p>
  );
}

function Stopped({ jobs, act }: { jobs: Console['failed']; act: Act }) {
  const t = useText();
  const { busy } = useSession();
  const { date, count } = useFormats(zone);
  return (
    <section className="section">
      <h2>{t.failedWork}</h2>
      {!jobs.length && <p className="muted">{t.failedNone}</p>}
      <ul className="lines">
        {jobs.map((job) => {
          const name = t[jobNames[job.kind] ?? 'jobOther'];
          return (
            <m.li layout="position" className="line line-wraps" key={job.id}>
              <span>
                <strong>{name}</strong> · <bdi>{job.business}</bdi>
                <br />
                <span className="small muted">
                  {fill(t.failedAfter, { count: count(job.attempts), time: date(job.failed_at) })}
                </span>
                {job.last_error && (
                  <>
                    <br />
                    <span className="small" lang="en" dir="ltr">
                      {job.last_error}
                    </span>
                  </>
                )}
              </span>
              <button
                className="quiet"
                disabled={busy}
                aria-label={`${t.retryJob}: ${name}, ${job.business}`}
                onClick={() => act({ action: 'retry-job', workspace: job.workspace_id, job: job.id })}
              >
                {t.retryJob}
              </button>
            </m.li>
          );
        })}
      </ul>
    </section>
  );
}

function Clients({ seen: { clients, grants }, act }: { seen: Console; act: Act }) {
  const t = useText();
  const { date, count } = useFormats(zone);
  return (
    <section className="section">
      <h2>{t.clients}</h2>
      {!clients.length && <p className="muted">{t.clientsNone}</p>}
      <ul className="lines">
        {clients.map((client) => (
          <m.li layout="position" className="line line-wraps" key={client.id}>
            <div className="stack tight">
              <strong>
                <bdi>{client.name}</bdi>
              </strong>
              <span className="small">
                {fill(t.clientTotals, {
                  staff: count(client.staff),
                  conversations: count(client.conversations),
                  week: count(client.active_week),
                })}
              </span>
              <span className="small muted">
                {[
                  !client.ready && t.clientSettingUp,
                  client.messaging ? t.clientMessaging : t.clientNoMessaging,
                  client.last_activity
                    ? fill(t.clientLast, { time: date(client.last_activity) })
                    : t.clientQuiet,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
            <Access
              client={client}
              grant={grants.find(({ workspace_id }) => workspace_id === client.id)}
              act={act}
            />
          </m.li>
        ))}
      </ul>
    </section>
  );
}

function Access({
  client,
  grant,
  act,
}: {
  client: Console['clients'][number];
  grant?: Console['grants'][number];
  act: Act;
}) {
  const t = useText();
  const hours = useHours();
  const { busy } = useSession();
  const { date } = useFormats(zone);
  if (grant)
    return (
      <div className="stack tight">
        <span className="small">
          {grant.expires_at ? fill(t.accessLive, { time: date(grant.expires_at) }) : t.accessWaiting}
        </span>
        <div className="row">
          {grant.state === 'live' && (
            <Link
              className="button"
              href="/today"
              aria-label={`${t.openAsSupport}: ${client.name}`}
              onClick={() => localStorage.setItem('crm:active', client.id)}
            >
              {t.openAsSupport}
            </Link>
          )}
          <button
            className="quiet"
            disabled={busy}
            aria-label={`${grant.state === 'live' ? t.supportEnd : t.withdraw}: ${client.name}`}
            onClick={() => act({ action: 'withdraw-support', workspace: client.id, grant: grant.id })}
          >
            {grant.state === 'live' ? t.supportEnd : t.withdraw}
          </button>
        </div>
      </div>
    );
  return (
    <details>
      <summary aria-label={`${t.askAccess}: ${client.name}`}>{t.askAccess}</summary>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          act({
            action: 'request-support',
            workspace: client.id,
            reason: fields.get('reason'),
            hours: Number(fields.get('hours')),
          });
        }}
      >
        <label>
          {t.askAccessReason}
          <textarea name="reason" rows={2} minLength={10} maxLength={500} required dir="auto" />
          <span className="hint">{t.reasonHint}</span>
        </label>
        <label>
          {t.accessHours}
          <select name="hours" defaultValue="2">
            {[1, 2, 4, 8, 24].map((length) => (
              <option key={length} value={length}>
                {hours(length)}
              </option>
            ))}
          </select>
        </label>
        <div>
          <button className="primary" disabled={busy}>
            {t.sendRequest}
          </button>
        </div>
      </form>
    </details>
  );
}

function Owners({ seen: { owners, signupOpen }, act }: { seen: Console; act: Act }) {
  const t = useText();
  const { busy } = useSession();
  const { date } = useFormats(zone);
  return (
    <section className="section">
      <h2>{t.newOwners}</h2>
      <p className="muted">{signupOpen ? t.newOwnersOpen : t.newOwnersHelp}</p>
      {owners.length > 0 && (
        <ul className="lines">
          {owners.map((owner) => (
            <m.li layout="position" className="line line-wraps" key={owner.id}>
              <span>
                <bdi>{owner.email}</bdi>
                <br />
                <span className="small muted">{fill(t.approvedUntil, { time: date(owner.expires_at) })}</span>
              </span>
              <button
                className="quiet"
                disabled={busy}
                aria-label={`${t.withdraw}: ${owner.email}`}
                onClick={() => act({ action: 'withdraw-owner', approval: owner.id })}
              >
                {t.withdraw}
              </button>
            </m.li>
          ))}
        </ul>
      )}
      {!signupOpen && (
        <form
          className="fields"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            act({ action: 'approve-owner', email: new FormData(form).get('email') }, () => form.reset());
          }}
        >
          <label>
            {t.email}
            <input name="email" type="email" autoComplete="off" maxLength={254} required />
          </label>
          <button className="primary" disabled={busy}>
            {t.approveOwner}
          </button>
        </form>
      )}
    </section>
  );
}

function Resets({ resets, act }: { resets: Console['resets']; act: Act }) {
  const t = useText();
  const { busy } = useSession();
  const { date } = useFormats(zone);
  return (
    <section className="section">
      <h2>{t.lostAuthenticators}</h2>
      <p className="muted">{t.lostHelp}</p>
      {resets.length > 0 && (
        <ul className="lines">
          {resets.map((reset) => (
            <m.li layout="position" className="line line-wraps" key={reset.id}>
              <span>
                <bdi>{reset.email}</bdi>
                <br />
                <span className="small muted">{fill(t.resetAt, { time: date(reset.run_at) })}</span>
                <br />
                <span className="small" dir="auto">
                  {reset.reason}
                </span>
              </span>
              <button
                className="quiet"
                disabled={busy}
                aria-label={`${t.stopReset}: ${reset.email}`}
                onClick={() => act({ action: 'cancel-reset', reset: reset.id })}
              >
                {t.stopReset}
              </button>
            </m.li>
          ))}
        </ul>
      )}
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          act({ action: 'reset-authenticator', ...Object.fromEntries(new FormData(form)) }, () =>
            form.reset(),
          );
        }}
      >
        <label>
          {t.email}
          <input name="email" type="email" autoComplete="off" maxLength={254} required />
        </label>
        <label>
          {t.resetReason}
          <textarea name="reason" rows={2} minLength={10} maxLength={500} required dir="auto" />
          <span className="hint">{t.resetReasonHint}</span>
        </label>
        <div>
          <button className="danger" disabled={busy}>
            {t.startReset}
          </button>
        </div>
      </form>
    </section>
  );
}
