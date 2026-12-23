'use client';

import * as m from 'motion/react-m';
import { useEffect, useState } from 'react';
import type { Scope } from '../../src/client-api';
import type { ApiKey, Developers as Access, Webhook } from '../../src/developers';
import type { WebhookEvent } from '../../src/webhooks';
import type { en } from '../language';
import { useRecord } from './data';
import { Page } from './frame';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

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
      {error && (
        <div role="alert" className="row">
          <p>{t.devLoadError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          <section className="section">
            <h2>{t.devKeys}</h2>
            {shown('keys')}
            {value.keys.length ? (
              <ul className="lines">
                {value.keys.map((key) => (
                  <Key key={key.id} item={key} change={change} />
                ))}
              </ul>
            ) : (
              <p className="muted">{t.devKeysNone}</p>
            )}
            <NewKey change={change} />
          </section>
          <section className="section">
            <h2>{t.devUpdates}</h2>
            <p className="muted">{t.devUpdatesHelp}</p>
            {shown('updates')}
            {value.webhooks.length ? (
              <ul className="lines">
                {value.webhooks.map((webhook) => (
                  <Address key={webhook.id} item={webhook} change={change} />
                ))}
              </ul>
            ) : (
              <p className="muted">{t.devUpdatesNone}</p>
            )}
            <NewAddress change={change} />
          </section>
          <Guide base={value.base} />
        </>
      )}
    </Page>
  );
}

function Secret({ value, onDone }: { value: string; onDone: () => void }) {
  const t = useText();
  const [copied, setCopied] = useState(false);
  return (
    <m.div
      className="one-time stack"
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
    >
      <label>
        {t.devCopyNow}
        <input value={value} readOnly dir="ltr" autoFocus onFocus={(event) => event.target.select()} />
      </label>
      <div className="row">
        <button
          className="primary"
          onClick={() =>
            void navigator.clipboard.writeText(value).then(
              () => setCopied(true),
              // The value is selected already, so the keyboard still works where the browser says no.
              () => setCopied(false),
            )
          }
        >
          {copied ? t.devCopied : t.devCopy}
        </button>
        <button
          className="quiet"
          onClick={(event) => {
            // This button is about to go, so the keyboard moves on to the form that made the secret.
            [...event.currentTarget.closest('section')!.querySelectorAll('summary')].at(-1)?.focus();
            onDone();
          }}
        >
          {t.devDone}
        </button>
        <span className="sr-only" role="status">
          {copied ? t.devCopied : ''}
        </span>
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
        <span className="small muted">
          {fill(t.devKeyEnds, { hint: item.hint })}
          {' · '}
          {item.used_at ? fill(t.devKeyUsed, { time: date(item.used_at) }) : t.devKeyUnused}
          {' · '}
          <span className={ended ? 'is-late' : undefined}>
            {item.expires_at
              ? fill(ended ? t.devKeyExpired : t.devKeyUntil, { date: date(item.expires_at) })
              : t.devKeyForever}
          </span>
        </span>
        <span className={item.left ? 'small is-late' : 'small muted'}>
          {fill(item.left ? t.devKeyLeft : t.devKeyBy, { name: item.by })}
        </span>
      </span>
      <button
        className="quiet"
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

function NewKey({ change }: { change: Change }) {
  const t = useText();
  const { busy, submit } = useWorkspace();
  const [open, setOpen] = useState(false);
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t.devNewKey}</summary>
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
          {Object.entries(scopes).map(([scope, label]) => (
            <label key={scope} className="toggle">
              <input type="checkbox" name="scope" value={scope} />
              {t[label]}
            </label>
          ))}
        </fieldset>
        <div>
          <button className="primary" disabled={busy}>
            {t.devMakeKey}
          </button>
        </div>
      </form>
    </details>
  );
}

function Address({ item, change }: { item: Webhook; change: Change }) {
  const t = useText();
  const { active, busy, run, ask } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const act = (action: string) => void run(() => change({ action, webhook: item.id }));
  const named = (label: string) => `${label}: ${item.url}`;
  return (
    <li className="line line-wraps">
      <div className="stack tight grows">
        <strong>
          <bdi dir="ltr" className="breaks">
            {item.url}
          </bdi>
        </strong>
        <span className="small">{item.events.map((event) => t[events[event]]).join(' · ')}</span>
        {item.stopped_at && (
          <span className="small is-late">{fill(t.devStoppedAt, { time: date(item.stopped_at) })}</span>
        )}
        {item.old_until && (
          <span className="small muted">{fill(t.devOldSecret, { time: date(item.old_until) })}</span>
        )}
        <div className="row">
          {item.stopped_at && (
            <button
              className="primary"
              disabled={busy}
              aria-label={named(t.devStart)}
              onClick={() => act('start-webhook')}
            >
              {t.devStart}
            </button>
          )}
          <button
            className="quiet"
            disabled={busy}
            aria-label={named(t.devTry)}
            onClick={() => act('test-webhook')}
          >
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
            {t.devNewSecret}
          </button>
          <button
            className="text"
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
        <details>
          <summary aria-label={named(t.devRecent)}>{t.devRecent}</summary>
          {item.recent.length ? (
            <ul className="lines">
              {item.recent.map((sent) => (
                <li className="line line-wraps" key={sent.id}>
                  <span className="stack tight">
                    <span>
                      {t[events[sent.event]]}
                      {' · '}
                      <span className={sent.state === 'failed' ? 'is-late' : undefined}>
                        {t[`sent_${sent.state}`]}
                      </span>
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
          ) : (
            <p className="small muted">{t.devRecentNone}</p>
          )}
        </details>
      </div>
    </li>
  );
}

function NewAddress({ change }: { change: Change }) {
  const t = useText();
  const { busy, submit } = useWorkspace();
  const [open, setOpen] = useState(false);
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t.devAddAddress}</summary>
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
    </details>
  );
}

function Guide({ base }: { base: string }) {
  const t = useText();
  return (
    <section className="section">
      <h2>{t.devHow}</h2>
      <p className="muted">{t.devHowHelp}</p>
      <pre className="sample" dir="ltr" tabIndex={0}>
        {`curl -H "Authorization: Bearer YOUR_KEY" "${base}/contacts?limit=50"`}
      </pre>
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
      <p className="muted">{t.devSigned}</p>
    </section>
  );
}
