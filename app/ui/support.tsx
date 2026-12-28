'use client';

import * as m from 'motion/react-m';
import Link from 'next/link';
import type { SupportGrant } from '../../src/support';
import type { en } from '../language';
import { useRecord } from './data';
import { Empty, Skeleton } from './empty';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { PanelHead } from './panel-head';
import { fill, usePreferences, useText } from './preferences';
import { PromptMark } from './prompt';
import { useFormats, useWorkspace } from './session';
import { State } from './toolbar';

/** Support may look around and nothing else, so screens leave out every control that would be refused. */
export const useReadOnly = () => useWorkspace().active.role === 'support';

export function useHours() {
  const { locale } = usePreferences();
  return (hours: number) =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: 'hour', unitDisplay: 'long' }).format(hours);
}

export function SupportBanner() {
  const t = useText();
  const { active, snapshot, busy, run, post, refresh } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { grant, until } = snapshot.support ?? {};
  if (active.role !== 'support' || !grant || !until) return null;
  return (
    <div className="support-banner">
      <p className="with-icon">
        <Icon name="shield" size={20} />
        {fill(t.supportBanner, { business: active.name, time: date(until) })}
      </p>
      <button
        className="quiet"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            await post('/api/support', { action: 'end', grant });
            await refresh('');
            window.location.assign('/operator');
          })
        }
      >
        {t.supportEnd}
      </button>
    </div>
  );
}

/** Shown to owners on Today, because a request waits until they decide. */
export function SupportPrompt() {
  const t = useText();
  const { snapshot } = useWorkspace();
  if (!snapshot.support?.requests) return null;
  return (
    <section className="panel stack tight">
      <PromptMark icon="help" />
      <h2>{t.supportWaiting}</h2>
      <div>
        <Link className="button quiet" href="/settings/support">
          {t.supportReview}
        </Link>
      </div>
    </section>
  );
}

/** Whoever holds such a link can open this business, so each owner hears of it and says when they have read it. */
export function LinkNotices() {
  const t = useText();
  const { active, snapshot, busy, run, post, refresh } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  return snapshot.linkNotices?.map(({ id, at, person, yours, reason }) => (
    <section className="panel stack tight" key={id}>
      <PromptMark icon="key" />
      <h2>{yours ? t.linkMadeYours : fill(t.linkMadeFor, { name: person })}</h2>
      <p className="small muted">
        <bdi>{date(at)}</bdi>
        {reason && (
          <>
            {' · '}
            <bdi>{fill(t.activityReason, { reason })}</bdi>
          </>
        )}
      </p>
      <p>{yours ? t.linkMadeYoursHelp : t.linkMadeHelp}</p>
      <div className="row">
        <button
          className="quiet"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              try {
                await post('/api/workspace', { action: 'read-link-notice', notice: id });
              } finally {
                await refresh();
              }
            })
          }
        >
          {t.linkMadeRead}
        </button>
        <Link className="button text" href="/settings/activity">
          {t.activityTitle}
        </Link>
      </div>
    </section>
  ));
}

const pastIcons = { declined: 'close', ended: 'check', lapsed: 'clock' } as const;
const past: Partial<Record<SupportGrant['state'], keyof typeof en>> = {
  declined: 'supportDeclined',
  ended: 'supportEnded',
  lapsed: 'supportLapsed',
};

export function SupportAccess() {
  const t = useText();
  const hours = useHours();
  const { active, busy, run, post, refresh, ask, notify } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const { value, error, retry } = useRecord<{ grants: SupportGrant[] }>('/api/support');
  const decide = (action: 'approve' | 'decline' | 'end', grant: string) =>
    void run(async () => {
      try {
        await post('/api/support', { action, grant });
        notify('saved');
      } finally {
        await refresh();
      }
    });
  const grants = value?.grants ?? [];
  // A request waits for a person, so it stands before the access that already runs.
  const open = ['waiting', 'live'].flatMap((wanted) => grants.filter(({ state }) => state === wanted));
  const earlier = grants.filter(({ state }) => past[state]);
  return (
    <Page title={t.supportAccess} note={t.supportAccessHelp}>
      {error && <LoadFault label={t.recordError} onRetry={retry} />}
      {!value && !error && <Skeleton rows={2} label={t.loading} />}
      {value && !grants.length && <Empty icon="shield" title={t.supportShut} text={t.supportNone} />}
      {earlier.length > 0 && !open.length && (
        <p className="with-icon">
          <Icon name="lock" size={20} />
          {t.supportShut}
        </p>
      )}
      {open.map((grant) => (
        <m.section
          key={grant.id}
          className="panel stack"
          aria-label={grant.operator_name}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
        >
          <PanelHead
            icon="shield"
            tone={grant.state === 'live' ? 'good' : 'signal'}
            title={
              grant.state === 'live'
                ? fill(t.supportLive, { name: grant.operator_name, time: date(grant.expires_at!) })
                : t.supportWaiting
            }
          />
          <div className="stack tight">
            {grant.state === 'waiting' && (
              <p>{fill(t.supportFor, { name: grant.operator_name, time: hours(grant.hours) })}</p>
            )}
            <p dir="auto">{fill(t.supportReason, { reason: grant.reason })}</p>
          </div>
          {grant.state === 'waiting' ? (
            <div className="row">
              <button className="primary" disabled={busy} onClick={() => decide('approve', grant.id)}>
                {t.supportApprove}
              </button>
              <button className="quiet" disabled={busy} onClick={() => decide('decline', grant.id)}>
                {t.supportDecline}
              </button>
            </div>
          ) : (
            <>
              <Opened grant={grant} />
              <div>
                <button
                  className="danger"
                  disabled={busy}
                  onClick={() =>
                    void ask({
                      title: grant.operator_name,
                      detail: t.supportEndConfirm,
                      confirm: t.supportEnd,
                    }).then((agreed) => {
                      if (agreed) decide('end', grant.id);
                    })
                  }
                >
                  {t.supportEnd}
                </button>
              </div>
            </>
          )}
        </m.section>
      ))}
      {earlier.length > 0 && (
        <section className="section">
          <h2>{t.supportEarlier}</h2>
          <ul className="lines">
            {earlier.map((grant) => (
              <li className="line line-wraps" key={grant.id}>
                <div className="stack tight grows">
                  <span className="pair-line">
                    <strong>{grant.operator_name}</strong>
                    <time className="small muted" dateTime={grant.requested_at}>
                      {date(grant.requested_at)}
                    </time>
                  </span>
                  <State icon={pastIcons[grant.state as keyof typeof pastIcons]}>
                    {fill(t[past[grant.state]!], { time: grant.ended_at ? date(grant.ended_at) : '' })}
                  </State>
                  <span className="small" dir="auto">
                    {fill(t.supportReason, { reason: grant.reason })}
                  </span>
                  {grant.approved_at && <Opened grant={grant} />}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}

function Opened({ grant }: { grant: SupportGrant }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  if (!grant.opened.length) return <p className="small muted">{t.supportOpenedNothing}</p>;
  return (
    <details>
      <summary>{t.supportOpened}</summary>
      <ul className="lines">
        {grant.opened.map(({ at, contact }) => (
          <li className="line" key={`${at}:${contact}`}>
            <span dir="auto">{contact ?? t.supportOpenedWork}</span>
            <time className="small muted" dateTime={at}>
              {date(at)}
            </time>
          </li>
        ))}
      </ul>
    </details>
  );
}
