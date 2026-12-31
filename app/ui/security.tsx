'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Dialog } from './dialog';
import { EntryFrame, EntryNote, EntryState, SecretField, Work } from './entry';
import { Fold } from './fold';
import { Icon } from './icons';
import { useText } from './preferences';
import { Save } from './save';
import { useSession } from './session';
import { State } from './toolbar';

/** Hidden in the local demo, where accounts have no authenticator at all. */
export function AuthenticatorSettings() {
  const t = useText();
  const { flags, snapshot, notify, setMfa } = useSession();
  if (!(flags.emailRecovery || flags.links) || !snapshot) return null;
  const { enrolled } = snapshot.rights;
  return (
    <section className="panel stack">
      <div className="panel-head">
        <div className="person">
          <span className={`sign ${enrolled ? 'is-good' : ''}`} aria-hidden="true">
            <Icon name="shield" />
          </span>
          <h2>{t.authenticator}</h2>
        </div>
      </div>
      {enrolled ? (
        <State tone="good" icon="check">
          {t.authenticatorOn}
        </State>
      ) : (
        <State tone="off" icon="minus">
          {t.authenticatorOff}
        </State>
      )}
      {!enrolled && (
        <div>
          <button className="quiet" onClick={() => setMfa('mfaRequired')}>
            {t.mfaRequired}
          </button>
        </div>
      )}
      {enrolled && (
        <div className="actions">
          <Fold label={t.authenticatorReplace} icon="mobile" name="authenticator">
            <CodeForm
              help={t.authenticatorReplaceHelp}
              go={t.authenticatorReplace}
              onDone={() => setMfa('mfaRequired')}
            />
          </Fold>
          <Fold label={t.authenticatorTurnOff} icon="lock" name="authenticator">
            <CodeForm
              help={t.authenticatorTurnOffHelp}
              go={t.authenticatorTurnOff}
              danger
              onDone={() => notify('saved')}
            />
          </Fold>
        </div>
      )}
    </section>
  );
}

/** Put to whoever has none at every sign-in. Closing it is always fine. */
export function AuthenticatorAsk() {
  const t = useText();
  const { flags, snapshot, setMfa } = useSession();
  const [closed, setClosed] = useState<string>();
  const since = snapshot?.rights.signedIn;
  if (!(flags.emailRecovery || flags.links) || !since || snapshot.rights.enrolled) return null;
  // Once closed it stays closed until the next sign-in, through reloads too.
  if (closed === since || localStorage.getItem('authenticator-asked') === since) return null;
  const close = () => {
    localStorage.setItem('authenticator-asked', since);
    setClosed(since);
  };
  return (
    <Dialog title={t.authenticatorAskTitle} onClose={close} className="authenticator-ask">
      <p>{t.authenticatorAsk}</p>
      <div className="row row-end">
        <button className="quiet" autoFocus onClick={close}>
          {t.callLater}
        </button>
        <button
          className="primary"
          onClick={() => {
            close();
            setMfa('mfaRequired');
          }}
        >
          {t.mfaRequired}
        </button>
      </div>
    </Dialog>
  );
}

/** Both changes take the authenticator away, so both ask for the password and a code first. */
function CodeForm({
  help,
  go,
  danger = false,
  onDone,
}: {
  help: string;
  go: string;
  danger?: boolean;
  onDone: () => void;
}) {
  const t = useText();
  const { submit, post, refresh } = useSession();
  return (
    <form
      className="stack code-form"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          await post('/api/account/authenticator', Object.fromEntries(fields));
          await refresh();
          onDone();
        })
      }
    >
      <p className="muted">{help}</p>
      <SecretField label={t.password} name="password" autoComplete="current-password" maxLength={128} />
      <label>
        {t.mfaCode}
        <input name="code" autoComplete="one-time-code" dir="ltr" minLength={6} maxLength={40} required />
      </label>
      <div>
        <Save className={danger ? 'danger' : 'primary'}>{go}</Save>
      </div>
    </form>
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
  const { icon, tone } =
    state === 'keepDone'
      ? ({ icon: 'check', tone: 'good' } as const)
      : state === 'resetClosed'
        ? ({ icon: 'clock', tone: 'wait' } as const)
        : token === null
          ? ({ icon: 'link', tone: 'wait' } as const)
          : ({ icon: 'shield', tone: 'brand' } as const);
  return (
    <EntryFrame>
      <section className="panel stack">
        <EntryState icon={icon} tone={tone} title={t.keepTitle}>
          {token === null ? <p>{t.linkIncomplete}</p> : !settled && <p>{t.keepText}</p>}
          <div role="status" className="stack tight">
            {settled && <p>{t[state]}</p>}
            {state === 'keepDone' && <p className="muted">{t.keepAdvice}</p>}
          </div>
        </EntryState>
        <div role="alert">
          {state === 'unavailable' && (
            <EntryNote icon="alert" tone="danger">
              {t.unavailable}
            </EntryNote>
          )}
        </div>
        {settled || token === null ? (
          <Link className="button primary wide" href="/today">
            {t.signIn}
          </Link>
        ) : (
          // Nothing to press until the address has been read.
          token && (
            <Work
              type="button"
              className="primary wide"
              working={state === 'busy'}
              onClick={() => void keep()}
            >
              {t.keepButton}
            </Work>
          )
        )}
      </section>
    </EntryFrame>
  );
}
