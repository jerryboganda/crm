'use client';

import { useEffect, useState } from 'react';
import type { Integration } from '../src/integrations';
import { ar, en } from './language';

type Loaded = { key?: string; connected: Integration[] };

export default function Connections({
  workspace,
  locale,
  timeZone,
}: {
  workspace: string;
  locale: 'en' | 'ar';
  timeZone: string;
}) {
  const t = locale === 'ar' ? ar : en;
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const commerce = loaded?.connected.find(({ kind }) => kind === 'commerce');
  const date = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(
      new Date(iso),
    );

  useEffect(() => {
    if (!open) return;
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
  }, [open, workspace, attempt]);

  async function send(action: object) {
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch('/api/integrations', {
        method: 'POST',
        headers: { 'x-workspace': workspace, 'content-type': 'application/json' },
        body: JSON.stringify(action),
      });
      if (!response.ok) throw new Error('integrations');
      setLoaded(await response.json());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="card" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t.connections}</summary>
      <div className="stack">
        {failed && (
          <div role="alert" className="stack">
            <p className="notice warning">{t.connectionsError}</p>
            <button className="quiet" onClick={() => setAttempt((count) => count + 1)}>
              {t.retry}
            </button>
          </div>
        )}
        {!loaded && !failed && (
          <p className="muted" role="status">
            {t.loading}
          </p>
        )}
        {loaded?.connected.length === 0 && <p className="muted">{t.noConnections}</p>}
        {loaded?.connected.map((item) => (
          <section className="stack" key={item.id} aria-label={t[item.kind]}>
            <h3>{t[item.kind]}</h3>
            {item.kind === 'chatwoot' && (
              <p className="muted">
                {t.connectedInboxes} {new Intl.NumberFormat(locale).format(item.channels)}
              </p>
            )}
            <label>
              {t.webhookAddress}
              <input value={item.webhook} readOnly dir="ltr" onFocus={(event) => event.target.select()} />
            </label>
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
            <button
              className="quiet"
              disabled={busy}
              onClick={() => {
                if (confirm(t.disconnectConfirm)) void send({ action: 'disconnect', id: item.id });
              }}
            >
              {t.disconnect}
            </button>
          </section>
        ))}
        {loaded && (
          <form
            key={loaded.key}
            className="stack"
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
            <button className="quiet" disabled={busy}>
              {t.newCommerceKey}
            </button>
          </form>
        )}
        {loaded?.key && (
          <label>
            {t.copyKeyNow}
            <input value={loaded.key} readOnly dir="ltr" onFocus={(event) => event.target.select()} />
          </label>
        )}
      </div>
    </details>
  );
}
