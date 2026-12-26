'use client';

import { useEffect, useState } from 'react';
import type { Integration, Messaging } from '../../src/integrations';
import { CopyButton } from './copy-field';
import { useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { SiteForm } from './site-form';

type Loaded = { key?: string; connected: Integration[]; messaging: Messaging };

export default function Connections() {
  const t = useText();
  const { active, ask } = useWorkspace();
  const { date, count } = useFormats(active.time_zone);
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

  return (
    <div className="stack">
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t.connectionsError}</p>
          <button className="quiet" onClick={() => setAttempt((tries) => tries + 1)}>
            {t.retry}
          </button>
        </div>
      )}
      {!loaded && !failed && (
        <p className="muted" role="status">
          {t.loading}
        </p>
      )}
      {loaded && ['absent', 'waiting', 'failed'].includes(loaded.messaging) && (
        <section className="section" aria-label={t.messages}>
          <h2>{t.messages}</h2>
          <p role="status">
            {loaded.messaging === 'waiting'
              ? t.messagesWaiting
              : loaded.messaging === 'failed'
                ? t.messagesFailed
                : t.messagesAbsent}
          </p>
          {loaded.messaging !== 'waiting' && (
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
      {loaded?.connected.length === 0 && loaded.messaging === 'unavailable' && (
        <p className="muted">{t.noConnections}</p>
      )}
      {loaded?.connected.map((item) => (
        <section className="section" key={item.id} aria-label={t[item.kind]}>
          <h2>{t[item.kind]}</h2>
          {item.kind === 'chatwoot' && (
            <p className="muted">
              {t.connectedInboxes} {count(item.channels)}
            </p>
          )}
          <label>
            {t.webhookAddress}
            <input value={item.webhook} readOnly dir="ltr" onFocus={(event) => event.target.select()} />
          </label>
          <div>
            <CopyButton value={item.webhook} look="quiet" />
          </div>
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
          <div>
            <button
              className="danger"
              disabled={busy}
              onClick={() =>
                void ask({ title: t[item.kind], detail: t.disconnectConfirm, confirm: t.disconnect }).then(
                  (agreed) => {
                    if (agreed) void send({ action: 'disconnect', id: item.id });
                  },
                )
              }
            >
              {t.disconnect}
            </button>
          </div>
        </section>
      ))}
      {loaded && (
        <section className="section" aria-label={t.siteTitle}>
          <SiteForm
            key={`${commerce?.id}:${commerce?.endpoint}`}
            site={commerce}
            busy={busy}
            save={(action) => send(action, true)}
          />
        </section>
      )}
      {loaded && (
        <form
          key={loaded.key}
          className="section"
          onSubmit={(event) => {
            event.preventDefault();
            const stopOldKey = new FormData(event.currentTarget).has('stopOldKey');
            void send({ action: 'new-commerce-key', stopOldKey });
          }}
        >
          <p className="muted">{t.commerceHelp}</p>
          {commerce && (
            <label className="toggle">
              <input type="checkbox" name="stopOldKey" />
              {t.stopOldKey}
            </label>
          )}
          <div>
            <button className="primary" disabled={busy}>
              {t.newCommerceKey}
            </button>
          </div>
        </form>
      )}
      {loaded?.key && (
        <div className="stack tight">
          <label>
            {t.copyKeyNow}
            <input value={loaded.key} readOnly dir="ltr" onFocus={(event) => event.target.select()} />
          </label>
          <div>
            <CopyButton value={loaded.key} />
          </div>
        </div>
      )}
    </div>
  );
}
