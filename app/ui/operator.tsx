'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { Console } from '../../src/operators';
import type { en } from '../language';
import { ConsoleFrame } from './console-frame';
import { LinkToShare } from './copy-field';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { NumberTable } from './number-table';
import { PanelHead } from './panel-head';
import { fill, usePreferences, useText } from './preferences';
import { Save } from './save';
import { AuthenticatorSettings } from './security';
import { useFormats, useSession } from './session';
import { useHours } from './support';
import { DeviceSections } from './this-device';
import { SearchBox, State } from './toolbar';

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

  // What is wrong comes before what is fine. Within the same standing the order never changes.
  const matters = seen && [
    <ServiceTrouble key="service" alerts={seen.service} />,
    <Attention key="attention" seen={seen} />,
    <Stopped key="stopped" jobs={seen.failed} act={act} />,
  ];
  const open = seen ? [seen.service.length, seen.alerts.length, seen.failed.length].map(Boolean) : [];
  return (
    <ConsoleFrame title={t.operatorConsole} note={t.operatorHelp} denied={failed === 'operatorDenied'}>
      {failed && <LoadFault label={t[failed]} onRetry={() => void load()} />}
      {!seen && !failed && <Skeleton rows={6} label={t.loading} />}
      {seen && matters && (
        <>
          {!snapshot?.rights.enrolled && <AuthenticatorSettings operator />}
          <Health health={seen.health} copies={seen.copies} />
          <div className="panel matters">
            {[...matters.filter((_, at) => open[at]), ...matters.filter((_, at) => !open[at])]}
          </div>
          <Clients seen={seen} act={act} />
          <div className={seen.closures.length ? 'console-pair' : undefined}>
            <Holds seen={seen} act={act} />
            <Closures closures={seen.closures} />
          </div>
          <div className="console-pair">
            <Owners seen={seen} act={act} />
            {seen.links && <Passwords act={act} />}
            {seen.recovery && <Resets seen={seen} act={act} />}
            <AlertContact seen={seen} act={act} />
          </div>
          <Delays spans={seen.delays} />
        </>
      )}
    </ConsoleFrame>
  );
}

/** Someone who runs the service may work in no business, and then the settings of one are out of reach. */
export function ConsoleDevice() {
  const t = useText();
  return (
    <ConsoleFrame title={t.thisDevice} note={t.consoleDeviceHelp}>
      <DeviceSections />
    </ConsoleFrame>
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
  const none = { outside_at: null, here_at: null, seen_at: null, restored_at: null };
  const { outside_at, here_at, seen_at, restored_at } = copies ?? none;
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
    <div role="status" className="panel vitals">
      <Vital bad={silent || !!overdue_jobs}>{text}</Vital>
      {copies ? (
        <>
          <Vital bad={!outside_at || late}>
            {outside_at
              ? fill(late ? t.copyLate : t.copyOutside, { time: date(outside_at) })
              : t.copyOutsideOff}
          </Vital>
          {!outside_at && here_at && <Vital>{fill(t.copyHere, { time: date(here_at) })}</Vital>}
          {seen_at && <Vital>{fill(t.copySeen, { time: date(seen_at) })}</Vital>}
          <Vital bad={!restored_at}>
            {restored_at ? fill(t.copyRestored, { time: date(restored_at) }) : t.copyRestoredNever}
          </Vital>
        </>
      ) : (
        <Vital>{t.copyOff}</Vital>
      )}
    </div>
  );
}

function Vital({ bad = false, children }: { bad?: boolean; children: ReactNode }) {
  return (
    <p className={bad ? 'health is-bad' : 'health'}>
      <Icon name={bad ? 'alert' : 'check'} size={20} />
      <span>{children}</span>
    </p>
  );
}

/** One kind of trouble. With nothing in it, it is a single quiet line that says so. */
function Matter({ title, none, children }: { title: string; none: string; children?: ReactNode[] }) {
  if (!children?.length)
    return (
      <section className="matter is-quiet">
        <Icon name="check" size={20} />
        <h2>{title}</h2>
        <p className="muted">{none}</p>
      </section>
    );
  return (
    <section className="matter">
      <h2>{title}</h2>
      <ul className="lines">
        <AnimatePresence initial={false}>{children}</AnimatePresence>
      </ul>
    </section>
  );
}

/** A solved row fades and its neighbours close up, so a refresh is seen without a jump. */
const settles = {
  layout: 'position',
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: 0.18 },
} as const;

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
    <section className="panel stack" aria-label={t.delaysTitle}>
      <PanelHead icon="gauge" title={t.delaysTitle} />
      <p className="muted">
        {t.delaysHelp} {t.delaysOutsideHelp}
      </p>
      {spans.map((span) => {
        const title = span.hours === 24 ? t.delaysDay : t.delaysWeek;
        const share = span.quick / span.seen;
        const rows = [
          { name: t.delaysInside, half: span.seen_half, most: span.seen_most, messages: span.seen },
          { name: t.delaysOutside, half: span.outside_half, most: span.outside_most, messages: span.arrived },
        ].filter(({ messages }) => messages > 0);
        return (
          <div className="panel-part stack tight" key={span.hours}>
            <h3>{title}</h3>
            <p>
              {span.seen ? (
                <State tone={share >= 0.95 ? 'good' : 'bad'}>
                  {fill(share >= 0.95 ? t.delaysMet : t.delaysMissed, { share: percent.format(share) })}
                </State>
              ) : (
                t.delaysNone
              )}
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
    <Matter title={t.failedWork} none={t.failedNone}>
      {jobs.map((job) => {
        const name = t[jobNames[job.kind] ?? 'jobOther'];
        return (
          <m.li key={job.id} {...settles} className="line line-wraps">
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
              className="quiet with-icon"
              disabled={busy}
              aria-label={`${t.retryJob}: ${name}, ${job.business}`}
              onClick={() => act({ action: 'retry-job', workspace: job.workspace_id, job: job.id })}
            >
              <Icon name="refresh" size={18} />
              {t.retryJob}
            </button>
          </m.li>
        );
      })}
    </Matter>
  );
}

/** Trouble that reaches every business, found from outside the app. */
function ServiceTrouble({ alerts }: { alerts: Console['service'] }) {
  const t = useText();
  const { date } = useFormats(zone);
  return (
    <Matter title={t.opsServiceTitle} none={t.opsServiceNone}>
      {alerts.map(({ code, opened_at, told_to, detail }) => {
        const words = `svc_${code.replaceAll('-', '_') as ServiceCode}` as const;
        return (
          <m.li key={code} {...settles} className="line line-wraps">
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
          </m.li>
        );
      })}
    </Matter>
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
    <Matter title={t.opsAttention} none={t.opsAttentionNone}>
      {seen.alerts.map((alert) => (
        <m.li key={`${alert.workspace_id} ${alert.code}`} {...settles} className="line line-wraps">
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
    </Matter>
  );
}

function AlertContact({ seen: { people, mail }, act }: { seen: Console; act: Act }) {
  const t = useText();
  const chosen = people.find(({ takes_alerts }) => takes_alerts)?.id ?? '';
  return (
    <section className="panel stack">
      <PanelHead icon="bell" title={t.opsContactTitle} />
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
        <label className="short">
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
          <Save className="quiet">{t.opsContactSave}</Save>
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
    <section className="panel stack">
      <PanelHead icon="pause" title={t.opsHolds} />
      <p className="muted">{t.opsHoldsHelp}</p>
      {!pauses.length && <State tone="good">{t.opsHoldsNone}</State>}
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
              className="quiet with-icon"
              disabled={busy}
              aria-label={`${t.opsResume}: ${t[`target_${pause.target}`]}, ${pause.business}`}
              onClick={() =>
                act({ action: 'resume-work', workspace: pause.workspace_id, target: pause.target })
              }
            >
              <Icon name="play" size={18} />
              {t.opsResume}
            </button>
          </m.li>
        ))}
      </ul>
      {clients.length > 0 && (
        <Fold icon="pause" label={t.opsHold}>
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
        </Fold>
      )}
    </section>
  );
}

function Closures({ closures }: { closures: Console['closures'] }) {
  const t = useText();
  const { date } = useFormats(zone);
  if (!closures.length) return null;
  return (
    <section className="panel stack">
      <PanelHead icon="clock" title={t.opsClosing} tone="danger" />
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
  const [find, setFind] = useState('');
  const wanted = find.trim().toLocaleLowerCase();
  const shown = clients.filter(({ name }) => name.toLocaleLowerCase().includes(wanted));
  return (
    <section className="panel stack">
      <PanelHead icon="building" title={t.clients} />
      {!clients.length && <Empty title={t.clientsNone} />}
      {(clients.length >= 8 || find) && (
        <SearchBox label={t.bizFind} placeholder={t.bizFind} value={find} onChange={setFind} />
      )}
      {clients.length > 0 && !shown.length && (
        <div className="stack tight" role="status">
          <p>{t.bizNoMatch}</p>
          <div>
            <button className="quiet" onClick={() => setFind('')}>
              {t.clearChoices}
            </button>
          </div>
        </div>
      )}
      <ul className="lines">
        {shown.map((client) => (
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
              <span className="client-state">
                {!client.ready && <State tone="wait">{t.clientSettingUp}</State>}
                <State tone={client.messaging ? 'good' : 'off'}>
                  {client.messaging ? t.clientMessaging : t.clientNoMessaging}
                </State>
                <span className="small muted">
                  {client.last_activity
                    ? fill(t.clientLast, { time: date(client.last_activity) })
                    : t.clientQuiet}
                </span>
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
        <State tone={grant.expires_at ? 'good' : 'wait'}>
          {grant.expires_at ? fill(t.accessLive, { time: date(grant.expires_at) }) : t.accessWaiting}
        </State>
        <div className="row">
          {grant.state === 'live' && (
            <Link
              className="button quiet"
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
    <Fold
      icon="lock"
      label={
        <span>
          {t.askAccess}
          <span className="sr-only">: {client.name}</span>
        </span>
      }
    >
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
    </Fold>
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
    <section className="panel stack">
      <PanelHead icon="user" title={t.newOwners} />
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
          className="stack"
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
          <div>
            <button className="quiet" disabled={busy}>
              {links ? t.makeLink : t.approveOwner}
            </button>
          </div>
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
    <section className="panel stack">
      <PanelHead icon="key" title={t.forgottenPasswords} />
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
          <button className="quiet" disabled={busy}>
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
    <section className="panel stack">
      <PanelHead icon="shield" title={t.lostAuthenticators} />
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
