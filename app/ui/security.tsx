'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useText } from './preferences';
import { useSession } from './session';

/** Hidden in the local demo, where accounts have no authenticator at all. */
export function AuthenticatorSettings({ operator = false }: { operator?: boolean }) {
  const t = useText();
  const { flags, snapshot, busy, submit, post, refresh, notify, setMfa } = useSession();
  if (!(flags.emailRecovery || flags.links) || !snapshot) return null;
  if (!snapshot.rights.enrolled)
    return (
      <section className="section">
        <h2>{t.authenticator}</h2>
        <p className="muted">{t.authenticatorOff}</p>
        {operator ? (
          <p>{t.authenticatorAdviceOperator}</p>
        ) : (
          ['owner', 'manager'].includes(snapshot.active?.role ?? '') && <p>{t.authenticatorAdvice}</p>
        )}
        <div>
          <button className="quiet" onClick={() => setMfa('mfaRequired')}>
            {t.mfaRequired}
          </button>
        </div>
      </section>
    );
  return (
    <section className="section">
      <h2>{t.authenticator}</h2>
      <p className="muted">{t.authenticatorOn}</p>
      <details>
        <summary>{t.authenticatorReplace}</summary>
        <form
          className="stack"
          onSubmit={(event) =>
            submit(event, async (fields) => {
              await post('/api/account/authenticator', Object.fromEntries(fields));
              await refresh();
              setMfa('mfaRequired');
            })
          }
        >
          <p className="muted">{t.authenticatorReplaceHelp}</p>
          <label>
            {t.password}
            <input name="password" type="password" autoComplete="current-password" maxLength={128} required />
          </label>
          <label>
            {t.mfaCode}
            <input name="code" autoComplete="one-time-code" dir="ltr" minLength={6} maxLength={40} required />
          </label>
          <div>
            <button className="primary" disabled={busy}>
              {t.authenticatorReplace}
            </button>
          </div>
        </form>
      </details>
      <details>
        <summary>{t.authenticatorTurnOff}</summary>
        <form
          className="stack"
          onSubmit={(event) =>
            submit(event, async (fields) => {
              await post('/api/account/authenticator', Object.fromEntries(fields));
              await refresh();
              notify('saved');
            })
          }
        >
          <p className="muted">{t.authenticatorTurnOffHelp}</p>
          <label>
            {t.password}
            <input name="password" type="password" autoComplete="current-password" maxLength={128} required />
          </label>
          <label>
            {t.mfaCode}
            <input name="code" autoComplete="one-time-code" dir="ltr" minLength={6} maxLength={40} required />
          </label>
          <div>
            <button className="primary" disabled={busy}>
              {t.authenticatorTurnOff}
            </button>
          </div>
        </form>
      </details>
    </section>
  );
}

/** Waits for a press, because mail scanners open every link in a message. */
export function KeepAuthenticator() {
  const t = useText();
  const [token, setToken] = useState<string | null>();
  const [state, setState] = useState<'busy' | 'keepDone' | 'resetClosed' | 'unavailable'>();
  useEffect(() => setToken(/^#[0-9a-f]{64}$/.test(location.hash) ? location.hash.slice(1) : null), []);

  async function keep() {
    setState('busy');
    try {
      const response = await fetch('/api/account/keep-authenticator', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      setState(response.ok ? 'keepDone' : response.status === 404 ? 'resetClosed' : 'unavailable');
    } catch {
      setState('unavailable');
    }
  }

  const settled = state === 'keepDone' || state === 'resetClosed';
  return (
    <main className="entry entry-single stack">
      <h1>{t.keepTitle}</h1>
      {token === null ? <p>{t.linkIncomplete}</p> : !settled && <p>{t.keepText}</p>}
      <div role="status" className="stack tight">
        {state && state !== 'busy' && <p>{t[state]}</p>}
        {state === 'keepDone' && <p className="muted">{t.keepAdvice}</p>}
      </div>
      <div>
        {settled || token === null ? (
          <Link className="button primary" href="/today">
            {t.signIn}
          </Link>
        ) : (
          <button className="primary" disabled={!token || state === 'busy'} onClick={() => void keep()}>
            {t.keepButton}
          </button>
        )}
      </div>
    </main>
  );
}
