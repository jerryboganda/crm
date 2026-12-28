'use client';

import * as m from 'motion/react-m';
import { useEffect, useState } from 'react';
import type { Scope } from '../../src/client-api';
import type { ApiKey, Developers as Access, Webhook } from '../../src/developers';
import type { WebhookEvent } from '../../src/webhooks';
import type { en } from '../language';
import { useRecord } from './data';
import { CopyButton } from './copy-field';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { PanelHead } from './panel-head';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { State } from './toolbar';

const scopes: Record<Scope, keyof typeof en> = {
  'contacts:read': 'scope_contacts_read',
  'conversations:read': 'scope_conversations_read',
  'opportunities:read': 'scope_opportunities_read',
  'orders:read': 'scope_orders_read',
  'catalogue:read': 'scope_catalogue_read',
  'catalogue:write': 'scope_catalogue_write',
};
const events: Record<WebhookEvent | 'test', keyof typeof en> = {
  'contact.changed': 'event_contact_changed',
  'conversation.changed': 'event_conversation_changed',
  'opportunity.changed': 'event_opportunity_changed',
  'order.changed': 'event_order_changed',
  test: 'event_test',
};
const lists = ['contacts', 'conversations', 'opportunities', 'orders', 'catalogue'];

type Change = (action: { action: string; [field: string]: unknown }) => Promise<void>;

export function Developers() {
  const t = useText();
  const { value, error, retry } = useRecord<Access>('/api/developers');
  const { post } = useWorkspace();
  /** Kept on screen until the person says it is saved. Nothing can show it a second time. */
  const [secret, setSecret] = useState<{ value: string; of: 'keys' | 'updates' }>();
  const change: Change = async (action) => {
    const answer = await post('/api/developers', action);
    if (answer.secret)
      setSecret({ value: answer.secret, of: action.action === 'new-key' ? 'keys' : 'updates' });
    retry();
  };
  const states = value?.webhooks.flatMap(({ recent }) => recent.map(({ state }) => state)) ?? [];
  const pause = states.includes('waiting') ? 2500 : states.includes('trying') ? 30_000 : 0;
  useEffect(() => {
    if (!pause) return;
    const look = setInterval(() => document.hidden || retry(), pause);
    return () => clearInterval(look);
    // `retry` is a new function on every render and always does the same thing.
  }, [pause]);
  const shown = (of: 'keys' | 'updates') =>
    secret?.of === of && (
      <Secret key={secret.value} value={secret.value} onDone={() => setSecret(undefined)} />
    );
  return (
    <Page title={t.devTitle} note={t.devHelp}>
      {error && <LoadFault label={t.devLoadError} onRetry={retry} />}
      {!value && !error && <Skeleton rows={4} label={t.loading} />}
      {value && (
        <>
          <section className="panel stack">
            <PanelHead icon="key" title={t.devKeys}>
              <NewKey change={change} first={!value.keys.length} />
            </PanelHead>
            {shown('keys')}
            {value.keys.length ? (
              <ul className="lines">
                {value.keys.map((key) => (
                  <Key key={key.id} item={key} change={change} />
                ))}
              </ul>
            ) : (
              <Empty icon="key" title={t.devKeysNone} />
            )}
          </section>
          <section className="panel stack">
            <PanelHead icon="send" title={t.devUpdates}>
              <NewAddress change={change} />
            </PanelHead>
            <p className="muted">{t.devUpdatesHelp}</p>
            {shown('updates')}
            {value.webhooks.length ? (
              <ul className="lines">
                {value.webhooks.map((webhook) => (
                  <Address key={webhook.id} item={webhook} change={change} />
                ))}
              </ul>
            ) : (
              <Empty icon="send" title={t.devUpdatesNone} />
            )}
          </section>
          <Guide base={value.base} />
        </>
      )}
    </Page>
  );
}

function Secret({ value, onDone }: { value: string; onDone: () => void }) {
  const t = useText();
  return (
    <m.div
      className="one-time stack tight"
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
    >
      <label>
        <span className="with-icon">
          <Icon name="key" size={20} />
          {t.devCopyNow}
        </span>
        <input value={value} readOnly dir="ltr" autoFocus onFocus={(event) => event.target.select()} />
      </label>
      <div className="row">
        <CopyButton value={value} />
        <button
          className="quiet"
          onClick={(event) => {
            // This button is about to go, so the keyboard moves on to the form that made the secret.
            event.currentTarget
              .closest('section')!
              .querySelector<HTMLElement>('.panel-head summary')
              ?.focus();
            onDone();
          }}
        >
          {t.devDone}
        </button>
      </div>
    </m.div>
  );
}

function Key({ item, change }: { item: ApiKey; change: Change }) {
  const t = useText();
  const { active, busy, run, ask } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const ended = !!item.expires_at && Date.parse(item.expires_at) < Date.now();
  return (
    <li className="line line-wraps">
      <span className="stack tight">
        <strong>
          <bdi>{item.name}</bdi>
        </strong>
        <span className="small">{item.scopes.map((scope) => t[scopes[scope]]).join(' · ')}</span>
        <State tone={ended ? 'bad' : 'off'} icon="clock">
          {item.expires_at
            ? fill(ended ? t.devKeyExpired : t.devKeyUntil, { date: date(item.expires_at) })
            : t.devKeyForever}
        </State>
        <span className="small muted">
          {fill(t.devKeyEnds, { hint: item.hint })}
          {' · '}
          {item.used_at ? fill(t.devKeyUsed, { time: date(item.used_at) }) : t.devKeyUnused}
        </span>
        <span className={item.left ? 'small is-late' : 'small muted'}>
          {fill(item.left ? t.devKeyLeft : t.devKeyBy, { name: item.by })}
        </span>
      </span>
      <button
        className="danger"
        disabled={busy}
        aria-label={`${t.devRevoke}: ${item.name}`}
        onClick={() =>
          void ask({
            title: fill(t.devRevokeTitle, { name: item.name }),
            detail: t.devRevokeHelp,
            confirm: t.devRevoke,
          }).then((agreed) => {
            if (agreed) void run(() => change({ action: 'revoke-key', key: item.id }));
          })
        }
      >
        {t.devRevoke}
      </button>
    </li>
  );
}

const reads = Object.entries(scopes).filter(([scope]) => scope.endsWith(':read'));
const writes = Object.entries(scopes).filter(([scope]) => !scope.endsWith(':read'));

function NewKey({ change, first }: { change: Change; first: boolean }) {
  const t = useText();
  const { busy, submit } = useWorkspace();
  const [open, setOpen] = useState(false);
  return (
    <Fold look={first ? 'primary' : 'quiet'} icon="plus" label={t.devNewKey} open={open} onToggle={setOpen}>
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, async (fields) => {
            const chosen = fields.getAll('scope');
            if (!chosen.length) throw new Error('devNeedScope');
            const days = String(fields.get('days'));
            await change({
              action: 'new-key',
              name: fields.get('name'),
              scopes: chosen,
              days: days ? Number(days) : null,
            });
            setOpen(false);
          })
        }
      >
        <div className="fields">
          <label>
            {t.devKeyName}
            <input name="name" required maxLength={80} dir="auto" autoComplete="off" />
            <span className="hint">{t.devKeyNameHint}</span>
          </label>
          <label>
            {t.devKeyLasts}
            <select name="days" defaultValue="365">
              {[30, 90, 365].map((days) => (
                <option key={days} value={days}>
                  {fill(t.devDays, { count: String(days) })}
                </option>
              ))}
              <option value="">{t.devNoEnd}</option>
            </select>
          </label>
        </div>
        <fieldset className="ticks">
          <legend>{t.devMayRead}</legend>
          {[reads, writes].map((side, at) => (
            <div key={at}>
              {side.map(([scope, label]) => (
                <label key={scope} className="toggle">
                  <input type="checkbox" name="scope" value={scope} />
                  {t[label]}
                </label>
              ))}
            </div>
          ))}
        </fieldset>
        <div>
          <button className="primary" disabled={busy}>
            {t.devMakeKey}
          </button>
        </div>
      </form>
    </Fold>
  );
}

function Address({ item, change }: { item: Webhook; change: Change }) {
  const t = useText();
  const { active, busy, run, ask } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const act = (action: string) => void run(() => change({ action, webhook: item.id }));
  const named = (label: string) => `${label}: ${item.url}`;
  // Only a delivery that is over says whether the address works.
  const last = item.recent.find(({ state }) => state === 'delivered' || state === 'failed');
  return (
    <li className="line line-wraps">
      <div className="stack tight grows">
        <strong className="code-address">
          <bdi dir="ltr" className="breaks">
            {item.url}
          </bdi>
        </strong>
        <span className="small">{item.events.map((event) => t[events[event]]).join(' · ')}</span>
        {item.stopped_at ? (
          <State tone="bad">{fill(t.devStoppedAt, { time: date(item.stopped_at) })}</State>
        ) : (
          last && (
            <State tone={last.state === 'failed' ? 'bad' : 'good'}>
              {last.state === 'failed' ? t.devLastBad : t.devLastGood}
            </State>
          )
        )}
        {item.old_until && (
          <span className="small muted">{fill(t.devOldSecret, { time: date(item.old_until) })}</span>
        )}
        <div className="actions">
          {item.stopped_at && (
            <button
              className="primary"
              disabled={busy}
              aria-label={named(t.devStart)}
              onClick={() => act('start-webhook')}
            >
              <Icon name="play" size={20} />
              {t.devStart}
            </button>
          )}
          <button
            className="quiet"
            disabled={busy}
            aria-label={named(t.devTry)}
            onClick={() => act('test-webhook')}
          >
            <Icon name="send" size={20} />
            {t.devTry}
          </button>
          <button
            className="quiet"
            disabled={busy}
            aria-label={named(t.devNewSecret)}
            onClick={() =>
              void ask({
                title: t.devNewSecretTitle,
                detail: t.devNewSecretHelp,
                confirm: t.devNewSecret,
              }).then((agreed) => {
                if (agreed) act('new-secret');
              })
            }
          >
            <Icon name="key" size={20} />
            {t.devNewSecret}
          </button>
          <Fold
            icon="history"
            label={
              <span>
                {t.devRecent}
                <span className="sr-only">: {item.url}</span>
              </span>
            }
          >
            <Recent item={item} change={change} />
          </Fold>
          <button
            className="danger at-end"
            disabled={busy}
            aria-label={named(t.devRemove)}
            onClick={() =>
              void ask({ title: t.devRemoveTitle, detail: t.devRemoveHelp, confirm: t.devRemove }).then(
                (agreed) => {
                  if (agreed) act('remove-webhook');
                },
              )
            }
          >
            {t.devRemove}
          </button>
        </div>
      </div>
    </li>
  );
}

const sentLooks = { waiting: 'off', trying: 'wait', delivered: 'good', failed: 'bad' } as const;

function Recent({ item, change }: { item: Webhook; change: Change }) {
  const t = useText();
  const { active, busy, run } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  if (!item.recent.length) return <p className="small muted">{t.devRecentNone}</p>;
  return (
    <ul className="lines">
      {item.recent.map((sent) => (
        <li className="line line-wraps" key={sent.id}>
          <span className="stack tight">
            <span className="with-icon">
              <strong>{t[events[sent.event]]}</strong>
              <State tone={sentLooks[sent.state]} icon={sent.state === 'waiting' ? 'clock' : undefined}>
                <span>{t[`sent_${sent.state}`]}</span>
              </State>
            </span>
            <span className="small muted">
              <time dateTime={sent.created_at}>{date(sent.created_at)}</time>
              {sent.attempts > 1 && ` · ${fill(t.devSecondTry, { count: String(sent.attempts) })}`}
              {sent.failure &&
                sent.failure !== 'stopped' &&
                ` · ${sent.status ? fill(t.devAnswered, { status: String(sent.status) }) : t.devUnreachable}`}
            </span>
          </span>
          {sent.state === 'failed' && (
            <button
              className="quiet"
              disabled={busy}
              aria-label={`${t.devResend}: ${t[events[sent.event]]}, ${date(sent.created_at)}`}
              onClick={() => void run(() => change({ action: 'resend', delivery: sent.id }))}
            >
              {t.devResend}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function NewAddress({ change }: { change: Change }) {
  const t = useText();
  const { busy, submit } = useWorkspace();
  const [open, setOpen] = useState(false);
  return (
    <Fold icon="plus" label={t.devAddAddress} open={open} onToggle={setOpen}>
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, async (fields) => {
            const chosen = fields.getAll('event');
            if (!chosen.length) throw new Error('devNeedEvent');
            await change({ action: 'new-webhook', url: fields.get('url'), events: chosen });
            setOpen(false);
          })
        }
      >
        <label>
          {t.devAddress}
          <input name="url" type="url" required maxLength={500} dir="ltr" autoComplete="off" />
          <span className="hint">{t.devAddressHint}</span>
        </label>
        <fieldset className="ticks">
          <legend>{t.devTellAbout}</legend>
          {Object.entries(events)
            .filter(([event]) => event !== 'test')
            .map(([event, label]) => (
              <label key={event} className="toggle">
                <input type="checkbox" name="event" value={event} />
                {t[label]}
              </label>
            ))}
        </fieldset>
        <div>
          <button className="primary" disabled={busy}>
            {t.devAddAddress}
          </button>
        </div>
      </form>
    </Fold>
  );
}

function Guide({ base }: { base: string }) {
  const t = useText();
  const sample = `curl -H "Authorization: Bearer YOUR_KEY" "${base}/contacts?limit=50"`;
  return (
    <section className="panel stack">
      <PanelHead icon="code" title={t.devHow} />
      <p className="muted">{t.devHowHelp}</p>
      <div className="sample-line">
        <pre className="sample" dir="ltr" tabIndex={0}>
          {sample}
        </pre>
        <CopyButton value={sample} text={t.devCopySample} look="icon" />
      </div>
      <dl className="facts is-roomy">
        <dt>{t.devList}</dt>
        <dd>
          <bdi dir="ltr" className="code">
            {lists.map((name) => (
              <span key={name}>{`GET /${name}`}</span>
            ))}
          </bdi>
        </dd>
        <dt>{t.devOne}</dt>
        <dd>
          <bdi dir="ltr" className="code">
            {'GET /contacts/{id}'}
          </bdi>
        </dd>
        <dt>{t.devSave}</dt>
        <dd>
          <bdi dir="ltr" className="code">
            {'PUT /catalogue/{sku}'}
          </bdi>
        </dd>
        <dt>{t.devAll}</dt>
        <dd>
          <a href="/api/v1/openapi.json" target="_blank" rel="noreferrer">
            {t.devOpenApi}
          </a>
        </dd>
      </dl>
      <p className="muted">
        {t.devSigned.split(/(x-event-[a-z]+)/).map((part, at) =>
          // A name that breaks at its hyphen reads as two.
          at % 2 ? (
            <bdi dir="ltr" className="unbroken" key={at}>
              {part}
            </bdi>
          ) : (
            part
          ),
        )}
      </p>
    </section>
  );
}
