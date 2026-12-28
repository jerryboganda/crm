'use client';

import * as m from 'motion/react-m';
import { useEffect, useRef, useState } from 'react';
import type { Integration, Messaging } from '../../src/integrations';
import { CopyButton } from './copy-field';
import { Skeleton } from './empty';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { PanelHead } from './panel-head';
import { useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { SiteForm } from './site-form';
import { State } from './toolbar';

type Loaded = { key?: string; connected: Integration[]; messaging: Messaging };

export default function Connections() {
  const t = useText();
  const { active, ask } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const workspace = active.id;
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const commerce = loaded?.connected.find(({ kind }) => kind === 'commerce');

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    fetch('/api/integrations', {
      headers: { 'x-workspace': workspace },
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('integrations');
        const result: Loaded = await response.json();
        if (!controller.signal.aborted) setLoaded(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [workspace, attempt]);

  const waiting =
    loaded?.messaging === 'waiting' ||
    (!!commerce?.endpoint && !commerce.synced_at && !commerce.sync_failure);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const response = await fetch('/api/integrations', {
          headers: { 'x-workspace': workspace },
          cache: 'no-store',
        });
        if (!response.ok) return;
        const fresh: Loaded = await response.json();
        // The key is shown once and never comes back from the server.
        setLoaded((shown) => ({ ...fresh, key: shown?.key }));
      } catch {}
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [workspace, waiting]);

  async function send(action: object, quiet = false): Promise<string | undefined> {
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch('/api/integrations', {
        method: 'POST',
        headers: { 'x-workspace': workspace, 'content-type': 'application/json' },
        body: JSON.stringify(action),
      });
      const answer = await response.json();
      if (!response.ok) throw new Error(answer.error);
      setLoaded(answer);
    } catch (error) {
      // A form with its own message next to the field does not need a second one at the top.
      if (!quiet) setFailed(true);
      return (error as Error).message || 'unavailable';
    } finally {
      setBusy(false);
    }
  }

  const inbox = loaded?.connected.find(({ kind }) => kind === 'chatwoot');
  const disconnect = (item: Integration) =>
    void ask({ title: t[item.kind], detail: t.disconnectConfirm, confirm: t.disconnect }).then((agreed) => {
      if (agreed) void send({ action: 'disconnect', id: item.id });
    });

  return (
    <Page
      title={t.connections}
      note={
        loaded?.connected.length === 0 && loaded.messaging === 'unavailable'
          ? t.noConnections
          : t.connectionsHelp
      }
    >
      {failed && <LoadFault label={t.connectionsError} onRetry={() => setAttempt((tries) => tries + 1)} />}
      {!loaded && !failed && <Skeleton rows={2} label={t.loading} />}
      {loaded && ['absent', 'waiting', 'failed'].includes(loaded.messaging) && (
        <section className="panel stack" aria-label={t.messages}>
          <PanelHead icon="chat" title={t.messages}>
            {loaded.messaging === 'waiting' ? (
              <State tone="wait">{t.isSettingUp}</State>
            ) : loaded.messaging === 'failed' ? (
              <State tone="bad">{t.needsYou}</State>
            ) : (
              <State>{t.isNotConnected}</State>
            )}
          </PanelHead>
          <p role="status">
            {loaded.messaging === 'waiting'
              ? t.messagesWaiting
              : loaded.messaging === 'failed'
                ? t.messagesFailed
                : t.messagesAbsent}
          </p>
          {/* The notice above has a button of the same name, and both would ask the same server. */}
          {loaded.messaging !== 'waiting' && !(failed && loaded.messaging === 'failed') && (
            <div>
              <button
                className="primary"
                disabled={busy}
                onClick={() => void send({ action: 'provision-chatwoot' })}
              >
                {loaded.messaging === 'failed' ? t.retry : t.setUpMessages}
              </button>
            </div>
          )}
        </section>
      )}
      {inbox && (
        <section className="panel stack" aria-label={t.chatwoot}>
          {/* Set up is not the same as proven, so this says no more than that. */}
          <PanelHead icon="chat" title={t.chatwoot}>
            <State icon="plug">{t.isConnected}</State>
          </PanelHead>
          <p className="muted">
            {t.connectedInboxes} {count(inbox.channels)}
          </p>
          <EventAddress item={inbox} />
          <KeyDates item={inbox} />
          <div className="panel-end">
            <button className="danger" disabled={busy} onClick={() => disconnect(inbox)}>
              {t.disconnect}
            </button>
          </div>
        </section>
      )}
      {loaded && (
        <section className="panel stack" aria-label={t.siteTitle}>
          <PanelHead icon="globe" title={t.siteTitle}>
            <SiteState site={commerce} />
          </PanelHead>
          {loaded.key && <OneTimeKey key={`shown:${loaded.key}`} value={loaded.key} />}
          <SiteForm
            key={`${commerce?.id}:${commerce?.endpoint}`}
            site={commerce}
            busy={busy}
            save={(action) => send(action, true)}
          />
          <form
            key={loaded.key}
            className="panel-part stack"
            onSubmit={(event) => {
              event.preventDefault();
              const stopOldKey = new FormData(event.currentTarget).has('stopOldKey');
              void send({ action: 'new-commerce-key', stopOldKey });
            }}
          >
            <div className="stack tight">
              <h3>{t.signingKey}</h3>
              <p className="muted">{t.commerceHelp}</p>
              {commerce && <KeyDates item={commerce} />}
            </div>
            {commerce && <EventAddress item={commerce} />}
            {commerce && (
              <label className="toggle">
                <input type="checkbox" name="stopOldKey" />
                {t.stopOldKey}
              </label>
            )}
            <div>
              <button className="quiet" disabled={busy}>
                <Icon name="key" size={20} />
                {t.newCommerceKey}
              </button>
            </div>
          </form>
          {commerce && (
            <div className="panel-end">
              <button className="danger" disabled={busy} onClick={() => disconnect(commerce)}>
                {t.disconnect}
              </button>
            </div>
          )}
        </section>
      )}
    </Page>
  );
}

/** Only a comparison that went through proves that the website answers. */
function SiteState({ site }: { site?: Integration }) {
  const t = useText();
  if (!site) return <State>{t.isNotConnected}</State>;
  if (site.sync_failure) return <State tone="bad">{t.needsYou}</State>;
  if (site.synced_at) return <State tone="good">{t.isConnected}</State>;
  if (site.endpoint) return <State tone="wait">{t.isSettingUp}</State>;
  return <State icon="plug">{t.isConnected}</State>;
}

function EventAddress({ item }: { item: Integration }) {
  const t = useText();
  return (
    <div className="copy-line">
      <label>
        {t.webhookAddress}
        <input value={item.webhook} readOnly dir="ltr" onFocus={(event) => event.target.select()} />
      </label>
      <CopyButton value={item.webhook} look="quiet" />
    </div>
  );
}

function KeyDates({ item }: { item: Integration }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  return (
    <>
      {item.key_created_at && (
        <p className="small muted">
          {t.keyCreated} {date(item.key_created_at)}
        </p>
      )}
      {item.old_key_until && (
        <p className="small muted">
          {t.oldKeyUntil} {date(item.old_key_until)}
        </p>
      )}
    </>
  );
}

/** Shown once and lost for good, so it takes the focus and the middle of the screen. */
function OneTimeKey({ value }: { value: string }) {
  const t = useText();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.scrollIntoView({ block: 'center' });
  }, []);
  return (
    <m.div
      className="one-time copy-line"
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
    >
      <label>
        <span className="with-icon">
          <Icon name="key" size={20} />
          {t.copyKeyNow}
        </span>
        <input ref={field} value={value} readOnly dir="ltr" onFocus={(event) => event.target.select()} />
      </label>
      <CopyButton value={value} />
    </m.div>
  );
}
