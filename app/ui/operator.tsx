'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { Console } from '../../src/operators';
import type { en } from '../language';
import { LinkToShare } from './copy-field';
import { useSignOut } from './device';
import { NumberTable } from './number-table';
import { fill, usePreferences, useText } from './preferences';
import { AuthenticatorSettings } from './security';
import { useFormats, useSession } from './session';
import { useHours } from './support';
import { DeviceSections } from './this-device';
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
  'agent.test': 'useAgentTest',
  'message.send': 'jobSend',
  'message.check': 'jobSend',
  'message.retry': 'jobSend',
  'away.reply': 'jobSend',
  'outreach.send': 'jobFollowup',
  'outreach.undelivered': 'jobFollowup',
  'broadcast.start': 'broadcasts',
  'order.check': 'jobSales',
  'sales.reconcile': 'jobSales',
  'export.build': 'jobExport',
  'export.expire': 'jobExport',
  'webhook.send': 'jobUpdates',
  'webhook.stopped': 'jobUpdates',
  'billing.sync': 'jobBilling',
  'billing.measure': 'jobBilling',
  'billing.tell': 'jobBilling',
  'retention.run': 'jobCare',
  'customer.forget': 'jobCare',
  'workspace.close': 'jobCare',
  'workspace.erase': 'jobCare',
  'digest.send': 'jobDigest',
  'day.save': 'jobDay',
  'push.send': 'jobPhones',
  'push.alert': 'jobPhones',
  'meta.check': 'jobMeta',
  'channel.remove': 'jobMeta',
  'channel.tell': 'jobMeta',
  'agent.reply': 'jobAgent',
  'agent.undelivered': 'jobAgent',
  'agent.watch': 'jobAgent',
  'comment.act': 'jobComment',
  'comment.answer': 'jobComment',
  'comment.look': 'jobComment',
  'conversion.send': 'jobConversion',
  'conversion.forget': 'jobConversion',
  'ads.sync': 'jobAds',
  'charges.tell': 'jobCharges',
  'charges.watch': 'jobCharges',
  'push.spending': 'jobPhones',
  'queue.drain': 'jobQueue',
  'queue.pass-on': 'jobQueue',
  'inbox.catch-up': 'jobFetch',
  'file.fetch': 'jobFetch',
  'history.request': 'jobFetch',
  'history.finish': 'jobFetch',
  'health.tell': 'jobAlert',
};
/** The worker reports every few seconds. Two silent minutes mean it stopped, not that it is slow. */
const silence = 120_000;
/** A backup runs every night, with two hours to finish. */
const backupDue = 26 * 3_600_000;

export function OperatorConsole() {
  const t = useText();
  const { snapshot, notify, run, post } = useSession();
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

  const act: Act = (action, done) =>
    void run(async () => {
      try {
        const result = await post('/api/operator', action);
        notify('saved');
        done?.(result);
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
          {!snapshot?.rights.enrolled && <AuthenticatorSettings operator />}
          <Health health={seen.health} copies={seen.copies} />
          <ServiceTrouble alerts={seen.service} />
          <Delays spans={seen.delays} />
          <Attention seen={seen} />
          <AlertContact seen={seen} act={act} />
          <Stopped jobs={seen.failed} act={act} />
          <Holds seen={seen} act={act} />
          <Closures closures={seen.closures} />
          <Clients seen={seen} act={act} />
          <Owners seen={seen} act={act} />
          {seen.links && <Passwords act={act} />}
          {seen.recovery && <Resets seen={seen} act={act} />}
          <section className="section">
            <h2>{t.bizTitle}</h2>
            <p className="muted">{t.bizHelp}</p>
            <p>
              <Link href="/operator/businesses" className="line-link">
                {t.bizTitle}
              </Link>
            </p>
          </section>
          <section className="section">
            <h2>{t.opsPlans}</h2>
            <p className="muted">{t.opsPlansHelp}</p>
            <p>
              <Link href="/operator/plans" className="line-link">
                {t.opsPlans}
              </Link>
            </p>
          </section>
          <section className="section">
            <h2>{t.pagesTitle}</h2>
            <p className="muted">{t.pagesHelp}</p>
            <p>
              <Link href="/operator/pages" className="line-link">
                {t.pagesTitle}
              </Link>
            </p>
          </section>
          <section className="section">
            <h2>{t.platformLook}</h2>
            <p className="muted">{t.platformLookHelp}</p>
            <p>
              <Link href="/operator/look" className="line-link">
                {t.platformLook}
              </Link>
            </p>
          </section>
          <section className="section">
            <h2>{t.examplesTitle}</h2>
            <p className="muted">{t.examplesHelp}</p>
            <p>
              <Link href="/operator/examples" className="line-link">
                {t.examplesTitle}
              </Link>
            </p>
          </section>
          <section className="section">
            <h2>{t.deviceNotices}</h2>
            <p className="muted">{t.consoleDeviceHelp}</p>
            <p>
              <Link href="/operator/device" className="line-link">
                {t.thisDevice}
              </Link>
            </p>
          </section>
        </>
      )}
    </ConsoleFrame>
  );
}

/** Someone who runs the service may work in no business, and then the settings of one are out of reach. */
export function ConsoleDevice() {
  const t = useText();
  return (
    <ConsoleFrame title={t.thisDevice} back>
      <DeviceSections />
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
  const { snapshot, notice, bad, notify, run, busy } = useSession();
  const signOut = useSignOut();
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
          <button className="text" disabled={busy} onClick={() => void run(signOut)}>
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

type Underscored<Code extends string> = Code extends `${infer Start}-${infer Rest}`
  ? `${Start}_${Underscored<Rest>}`
  : Code;
type ServiceCode = Underscored<Console['service'][number]['code']>;
type Act = (action: object, done?: (result: { id: string; url?: string }) => void) => void;

function Health({ health, copies }: { health: Console['health']; copies: Console['copies'] }) {
  const t = useText();
  const { date, count } = useFormats(zone);
  const { checked_at, worker_at, overdue_jobs, oldest_overdue } = health;
  const { outside_at, here_at, seen_at, restored_at } = copies;
  const silent = !worker_at || Date.parse(checked_at) - Date.parse(worker_at) > silence;
  const late = !!outside_at && Date.parse(checked_at) - Date.parse(outside_at) > backupDue;
  const text = !worker_at
    ? t.healthNever
    : silent
      ? fill(t.healthStopped, { time: date(worker_at) })
      : overdue_jobs
        ? fill(t.healthLate, { count: count(overdue_jobs), time: date(oldest_overdue!) })
        : t.healthGood;
  return (
    <div role="status" className="stack tight">
      <p className={silent || overdue_jobs ? 'health is-bad' : 'health'}>{text}</p>
      <p className={!outside_at || late ? 'health is-bad' : 'health'}>
        {outside_at ? fill(late ? t.copyLate : t.copyOutside, { time: date(outside_at) }) : t.copyOutsideOff}
      </p>
      {!outside_at && here_at && <p className="health">{fill(t.copyHere, { time: date(here_at) })}</p>}
      {seen_at && <p className="health">{fill(t.copySeen, { time: date(seen_at) })}</p>}
      <p className={restored_at ? 'health' : 'health is-bad'}>
        {restored_at ? fill(t.copyRestored, { time: date(restored_at) }) : t.copyRestoredNever}
      </p>
    </div>
  );
}

/** How long messages take, with the part inside this service apart from the part before it. */
function Delays({ spans }: { spans: Console['delays'] }) {
  const t = useText();
  const { locale } = usePreferences();
  const { count, wait } = useFormats(zone);
  const seconds = new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'second',
    unitDisplay: locale === 'ar' ? 'long' : 'short',
    maximumFractionDigits: 1,
  });
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
  // Whole minutes would hide much of a delay between one and two of them.
  const length = (value: number) => (value < 120 ? seconds.format(value) : wait(value));
  return (
    <section className="section" aria-label={t.delaysTitle}>
      <h2>{t.delaysTitle}</h2>
      <p className="muted">{t.delaysHelp}</p>
      <p className="muted">{t.delaysOutsideHelp}</p>
      {spans.map((span) => {
        const title = span.hours === 24 ? t.delaysDay : t.delaysWeek;
        const share = span.quick / span.seen;
        const rows = [
          { name: t.delaysInside, half: span.seen_half, most: span.seen_most, messages: span.seen },
          { name: t.delaysOutside, half: span.outside_half, most: span.outside_most, messages: span.arrived },
        ].filter(({ messages }) => messages > 0);
        return (
          <div className="stack tight" key={span.hours}>
            <h3>{title}</h3>
            <p>
              {span.seen
                ? fill(share >= 0.95 ? t.delaysMet : t.delaysMissed, { share: percent.format(share) })
                : t.delaysNone}
            </p>
            {rows.length > 0 && (
              <NumberTable role="region" aria-label={title}>
                <table className="numbers">
                  <thead>
                    <tr>
                      <th scope="col">{t.delaysPart}</th>
                      <th scope="col">{t.delaysHalf}</th>
                      <th scope="col">{t.delaysMost}</th>
                      <th scope="col">{t.delaysMessages}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ name, half, most, messages }) => (
                      <tr key={name}>
                        <th scope="row">{name}</th>
                        <td>{length(half!)}</td>
                        <td>{length(most!)}</td>
                        <td>{count(messages)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </NumberTable>
            )}
            {span.recovered > 0 && (
              <p className="small">{fill(t.delaysRecovered, { count: count(span.recovered) })}</p>
            )}
          </div>
        );
      })}
    </section>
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

/** Trouble that reaches every business, found from outside the app. */
function ServiceTrouble({ alerts }: { alerts: Console['service'] }) {
  const t = useText();
  const { date } = useFormats(zone);
  return (
    <section className="section">
      <h2>{t.opsServiceTitle}</h2>
      {!alerts.length && <p className="muted">{t.opsServiceNone}</p>}
      <ul className="lines">
        {alerts.map(({ code, opened_at, told_to, detail }) => {
          const words = `svc_${code.replaceAll('-', '_') as ServiceCode}` as const;
          return (
            <li className="line line-wraps" key={code}>
              <span className="stack tight">
                <strong>{t[words]}</strong>
                <span className="small">{fill(t.opsFirst, { what: t[`${words}_do`] })}</span>
                {detail && (
                  <span className="small muted">
                    <bdi lang="en">{detail}</bdi>
                  </span>
                )}
                {told_to && <span className="small muted">{fill(t.opsWith, { name: told_to })}</span>}
              </span>
              <span className="small muted">{fill(t.opsSince, { time: date(opened_at) })}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const namesOf = ({ people }: Console) => {
  const chosen = people.filter(({ takes_alerts }) => takes_alerts);
  return (chosen.length ? chosen : people).map(({ name }) => name).join(' · ');
};

function Attention({ seen }: { seen: Console }) {
  const t = useText();
  const { date } = useFormats(zone);
  return (
    <section className="section">
      <h2>{t.opsAttention}</h2>
      {!seen.alerts.length && <p className="muted">{t.opsAttentionNone}</p>}
      <ul className="lines">
        {seen.alerts.map((alert) => (
          <m.li layout="position" className="line line-wraps" key={`${alert.workspace_id} ${alert.code}`}>
            <span>
              <strong>{t[`code_${alert.code}`]}</strong> · <bdi>{alert.business}</bdi>
              <br />
              <span className="small">{fill(t.opsFirst, { what: t[`todo_${alert.code}`] })}</span>
              <br />
              <span className="small muted">{fill(t.opsWith, { name: namesOf(seen) })}</span>
            </span>
            <span className="small muted">{fill(t.opsSince, { time: date(alert.opened_at) })}</span>
          </m.li>
        ))}
      </ul>
    </section>
  );
}

function AlertContact({ seen: { people, mail }, act }: { seen: Console; act: Act }) {
  const t = useText();
  const { busy } = useSession();
  const chosen = people.find(({ takes_alerts }) => takes_alerts)?.id ?? '';
  return (
    <section className="section">
      <h2>{t.opsContactTitle}</h2>
      <p className="muted">{t.opsContactHelp}</p>
      {!mail && <p className="notice">{t.opsNoMail}</p>}
      <form
        className="stack"
        key={chosen}
        onSubmit={(event) => {
          event.preventDefault();
          const person = new FormData(event.currentTarget).get('person');
          act({ action: 'alert-operator', person: person || null });
        }}
      >
        <label>
          {t.opsContact}
          <select name="person" defaultValue={chosen}>
            <option value="">{t.opsContactAll}</option>
            {people.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <div>
          <button className="quiet" disabled={busy}>
            {t.opsContactSave}
          </button>
        </div>
      </form>
    </section>
  );
}

const targets = ['followups', 'ai', 'updates'] as const;

function Holds({ seen: { pauses, clients }, act }: { seen: Console; act: Act }) {
  const t = useText();
  const { busy } = useSession();
  const { date } = useFormats(zone);
  return (
    <section className="section">
      <h2>{t.opsHolds}</h2>
      <p className="muted">{t.opsHoldsHelp}</p>
      {!pauses.length && <p className="muted">{t.opsHoldsNone}</p>}
      <ul className="lines">
        {pauses.map((pause) => (
          <m.li layout="position" className="line line-wraps" key={`${pause.workspace_id} ${pause.target}`}>
            <span>
              <strong>{t[`target_${pause.target}`]}</strong> · <bdi>{pause.business}</bdi>
              <br />
              <span className="small" dir="auto">
                {pause.reason}
              </span>
              <br />
              <span className="small muted">{fill(t.opsSince, { time: date(pause.paused_at) })}</span>
            </span>
            <button
              className="quiet"
              disabled={busy}
              aria-label={`${t.opsResume}: ${t[`target_${pause.target}`]}, ${pause.business}`}
              onClick={() =>
                act({ action: 'resume-work', workspace: pause.workspace_id, target: pause.target })
              }
            >
              {t.opsResume}
            </button>
          </m.li>
        ))}
      </ul>
      {clients.length > 0 && (
        <details>
          <summary>{t.opsHold}</summary>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              act({ action: 'pause-work', ...Object.fromEntries(new FormData(form)) }, () => form.reset());
            }}
          >
            <div className="fields">
              <label>
                {t.opsClient}
                <select name="workspace">
                  {clients.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t.opsHoldWhat}
                <select name="target">
                  {targets.map((target) => (
                    <option key={target} value={target}>
                      {t[`target_${target}`]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              {t.opsHoldReason}
              <textarea name="reason" rows={2} minLength={3} maxLength={300} required dir="auto" />
            </label>
            <div>
              <button className="danger" disabled={busy}>
                {t.opsHold}
              </button>
            </div>
          </form>
        </details>
      )}
    </section>
  );
}

function Closures({ closures }: { closures: Console['closures'] }) {
  const t = useText();
  const { date } = useFormats(zone);
  if (!closures.length) return null;
  return (
    <section className="section">
      <h2>{t.opsClosing}</h2>
      <ul className="lines">
        {closures.map((closure) => (
          <li className="line line-wraps" key={closure.workspace_id}>
            <span className="stack tight">
              <strong>
                <bdi>{closure.business}</bdi>
              </strong>
              <span className="small muted">
                {fill(t.opsClosingDates, { asked: date(closure.requested_at), date: date(closure.erase_at) })}
              </span>
            </span>
          </li>
        ))}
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

function Owners({ seen: { owners, signupOpen, links }, act }: { seen: Console; act: Act }) {
  const t = useText();
  const { busy } = useSession();
  const { date } = useFormats(zone);
  const [made, setMade] = useState<Record<string, string>>({});
  const approve = (email: unknown, done?: () => void) =>
    act({ action: 'approve-owner', email }, ({ id, url }) => {
      if (url) setMade((shown) => ({ ...shown, [id]: url }));
      done?.();
    });
  return (
    <section className="section">
      <h2>{t.newOwners}</h2>
      <p className="muted">{signupOpen ? t.newOwnersOpen : links ? t.newOwnersByLink : t.newOwnersHelp}</p>
      {owners.length > 0 && (
        <ul className="lines">
          {owners.map((owner) => (
            <m.li layout="position" className="line line-wraps" key={owner.id}>
              <span>
                <bdi>{owner.email}</bdi>
                <br />
                <span className="small muted">{fill(t.approvedUntil, { time: date(owner.expires_at) })}</span>
              </span>
              <span className="row">
                {links && (
                  <button
                    className="quiet"
                    disabled={busy}
                    aria-label={`${t.newLink}: ${owner.email}`}
                    onClick={() => approve(owner.email)}
                  >
                    {t.newLink}
                  </button>
                )}
                <button
                  className="quiet"
                  disabled={busy}
                  aria-label={`${t.withdraw}: ${owner.email}`}
                  onClick={() => act({ action: 'withdraw-owner', approval: owner.id })}
                >
                  {t.withdraw}
                </button>
              </span>
              {made[owner.id] && (
                <LinkToShare value={made[owner.id]} name={owner.email} hint={t.newLinkHint} />
              )}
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
            approve(new FormData(form).get('email'), () => form.reset());
          }}
        >
          <label>
            {t.email}
            <input name="email" type="email" autoComplete="off" maxLength={254} required />
          </label>
          <button className="primary" disabled={busy}>
            {links ? t.makeLink : t.approveOwner}
          </button>
        </form>
      )}
    </section>
  );
}

function Passwords({ act }: { act: Act }) {
  const t = useText();
  const { busy } = useSession();
  const [link, setLink] = useState({ url: '', email: '' });
  return (
    <section className="section">
      <h2>{t.forgottenPasswords}</h2>
      <p className="muted">{t.forgottenHelp}</p>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const { email, reason } = Object.fromEntries(new FormData(form));
          act({ action: 'password-link', email, reason }, ({ url = '' }) => {
            setLink({ url, email: String(email) });
            form.reset();
          });
        }}
      >
        <label>
          {t.email}
          <input name="email" type="email" autoComplete="off" maxLength={254} required />
        </label>
        <label>
          {t.resetReason}
          <textarea name="reason" rows={2} minLength={10} maxLength={500} required dir="auto" />
          <span className="hint">{t.forgottenReasonHint}</span>
        </label>
        <div>
          <button className="primary" disabled={busy}>
            {t.passwordLink}
          </button>
        </div>
      </form>
      {link.url && <LinkToShare value={link.url} name={link.email} hint={t.passwordLinkHint} />}
    </section>
  );
}

function Resets({ seen: { resets, links }, act }: { seen: Console; act: Act }) {
  const t = useText();
  const { busy } = useSession();
  const { date } = useFormats(zone);
  const [made, setMade] = useState<Record<string, string>>({});
  return (
    <section className="section">
      <h2>{t.lostAuthenticators}</h2>
      <p className="muted">{links ? t.lostByLink : t.lostHelp}</p>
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
              {made[reset.id] && (
                <LinkToShare value={made[reset.id]} name={reset.email} hint={t.lostLinkHint} />
              )}
            </m.li>
          ))}
        </ul>
      )}
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          act({ action: 'reset-authenticator', ...Object.fromEntries(new FormData(form)) }, ({ id, url }) => {
            if (url) setMade((shown) => ({ ...shown, [id]: url }));
            form.reset();
          });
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
