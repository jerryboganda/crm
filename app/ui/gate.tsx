'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { InvitedTo } from './invitations';
import { fill, usePreferences, useText } from './preferences';
import { useSession, type MfaStep } from './session';
import { ThreadLine } from './thread-line';
import { Wordmark } from './wordmark';

const zones = [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])];

/** Shows whatever still stands between this person and a workspace. The address stays, so a deep link opens after sign-in. */
export function Gate({
  mfa,
  setup,
  operator,
  children,
}: {
  mfa?: MfaStep;
  setup: boolean;
  operator: boolean;
  children: ReactNode;
}) {
  const { snapshot, flags, notify } = useSession();
  const [resetToken, setResetToken] = useState<string>();
  const [invitation, setInvitation] = useState<{ workspace: string; token: string }>();

  useEffect(() => {
    const address = new URL(location.href);
    if (flags.emailRecovery && address.searchParams.get('reset') === '1') {
      const token = address.searchParams.get('token');
      if (token) setResetToken(token);
      else notify('invalidResetLink');
      for (const key of ['reset', 'token', 'error']) address.searchParams.delete(key);
      history.replaceState(null, '', address);
    }
    const invite = location.hash.match(/^#invite=([a-f0-9-]{36})\.([a-f0-9]{64})$/);
    if (invite) {
      setInvitation({ workspace: invite[1], token: invite[2] });
      history.replaceState(null, '', location.pathname + location.search);
    }
  }, [flags.emailRecovery, notify]);

  if (mfa) return <Authenticator step={mfa} />;
  if (!snapshot || resetToken)
    return (
      <SignIn resetToken={resetToken} invited={!!invitation} onResetDone={() => setResetToken(undefined)} />
    );
  if (invitation) return <Invitation {...invitation} onDone={() => setInvitation(undefined)} />;
  if (operator) return children;
  if (setup || !snapshot.active) return <Setup optional={!!snapshot.active} />;
  return children;
}

function Entry({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const t = useText();
  const { locale, setLocale } = usePreferences();
  const { place } = useSession().flags;
  return (
    <div className="entry">
      <header>
        <Wordmark business={place} named />
        <button className="quiet" onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}>
          {t.language}
        </button>
      </header>
      <main className={wide ? 'entry-grid' : 'entry-single'}>{children}</main>
    </div>
  );
}

function Status() {
  const t = useText();
  const { notice, bad, busy } = useSession();
  return (
    <p className={bad ? 'notice warning' : 'notice'} role="status">
      {notice ? t[notice] : busy ? t.loading : ''}
    </p>
  );
}

function Authenticator({ step }: { step: MfaStep }) {
  const t = useText();
  const { snapshot, submit, post, busy, refresh, setMfa, forget } = useSession();
  const [enrolment, setEnrolment] = useState<{ key: string; backupCodes: string[] }>();
  const enrolling = step === 'mfaRequired' && !enrolment;
  const optional =
    step === 'mfaRequired' &&
    !!snapshot?.active &&
    !snapshot.rights.operator &&
    snapshot.workspaces.every(({ role }) => role === 'agent' || role === 'finance');
  return (
    <Entry>
      <form
        className="panel stack"
        onSubmit={(event) =>
          submit(event, async (fields) => {
            if (step === 'mfaSignIn') {
              await post('/api/auth/sign-out', {});
              setMfa(undefined);
              forget();
              return;
            }
            if (enrolling) {
              const result = await post('/api/auth/two-factor/enable', { password: fields.get('password') });
              const key = new URL(result.totpURI).searchParams.get('secret');
              if (!key) throw new Error('unavailable');
              setEnrolment({ key, backupCodes: result.backupCodes });
              return;
            }
            const code = String(fields.get('code')).trim();
            const method =
              step === 'challenge' && !/^\d{6}$/.test(code) ? 'verify-backup-code' : 'verify-totp';
            await post(`/api/auth/two-factor/${method}`, { code });
            setEnrolment(undefined);
            setMfa(undefined);
            await refresh();
          })
        }
      >
        <h1>{step === 'challenge' ? t.mfaVerify : t[step]}</h1>
        {enrolment && (
          <>
            <p>{t.mfaKey}</p>
            <code dir="ltr" aria-label={t.mfaKey}>
              {enrolment.key}
            </code>
            <p>{t.mfaRecoveryCodes}</p>
            <ul dir="ltr" className="codes">
              {enrolment.backupCodes.map((code) => (
                <li key={code}>{code}</li>
              ))}
            </ul>
          </>
        )}
        {enrolling ? (
          <label>
            {t.password}
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
        ) : (
          step !== 'mfaSignIn' && (
            <label>
              {t.mfaCode}
              <input name="code" autoComplete="one-time-code" required />
            </label>
          )
        )}
        <button className="primary" disabled={busy}>
          {step === 'mfaSignIn' ? t.signOut : enrolling ? t.mfaRequired : t.mfaVerify}
        </button>
        {optional && (
          <button className="quiet" type="button" disabled={busy} onClick={() => setMfa(undefined)}>
            {t.cancel}
          </button>
        )}
        <Status />
      </form>
    </Entry>
  );
}

function SignIn({
  resetToken,
  invited,
  onResetDone,
}: {
  resetToken?: string;
  invited: boolean;
  onResetDone: () => void;
}) {
  const t = useText();
  const { flags, busy, submit, post, refresh, notify, setMfa } = useSession();
  const [form, setForm] = useState<'signIn' | 'signUp' | 'recover'>('signIn');
  const shown = resetToken ? 'reset' : form;
  useEffect(() => {
    if (flags.signupOpen && new URLSearchParams(location.search).has('join')) setForm('signUp');
  }, [flags.signupOpen]);
  const heading = {
    reset: t.newPassword,
    recover: t.forgotPassword,
    signUp: t.signUp,
    signIn: t.signIn,
  }[shown];
  const go = { reset: t.saveNewPassword, recover: t.sendResetLink, signUp: t.signUp, signIn: t.signIn }[
    shown
  ];

  async function enter(fields: FormData) {
    if (resetToken) {
      await post('/api/auth/reset-password', { token: resetToken, newPassword: fields.get('password') });
      onResetDone();
      setForm('signIn');
      await refresh('');
      notify('passwordUpdated');
      return;
    }
    if (form === 'recover') {
      await post('/api/auth/request-password-reset', {
        email: fields.get('email'),
        redirectTo: `${location.origin}/?reset=1`,
      });
      setForm('signIn');
      notify('resetLinkNotice');
      return;
    }
    const result = await post(
      `/api/auth/${form === 'signUp' ? 'sign-up' : 'sign-in'}/email`,
      Object.fromEntries(fields),
    );
    if (result.twoFactorRedirect) return setMfa('challenge');
    if (form === 'signUp' && flags.emailRecovery) {
      setForm('signIn');
      notify('verifyEmailNotice');
      return;
    }
    await refresh('');
  }

  return (
    <Entry wide>
      <div className="entry-story">
        <h1>{t.loginTitle}</h1>
        <p className="lead">{t.loginText}</p>
        <ThreadLine stage="Fulfilled" completion="Fulfilled" />
      </div>
      <form className="panel stack" key={shown} onSubmit={(event) => submit(event, enter)}>
        <h2>{heading}</h2>
        {invited && !resetToken && <p>{t.invitationNotice}</p>}
        {shown === 'signUp' && (
          <label>
            {t.name}
            <input name="name" autoComplete="name" maxLength={140} required />
          </label>
        )}
        {shown !== 'reset' && (
          <label>
            {t.email}
            <input name="email" type="email" autoComplete="email" maxLength={254} required />
          </label>
        )}
        {shown !== 'recover' && (
          <label>
            {shown === 'reset' ? t.newPassword : t.password}
            <input
              name="password"
              type="password"
              autoComplete={shown === 'signIn' ? 'current-password' : 'new-password'}
              minLength={12}
              maxLength={128}
              required
            />
          </label>
        )}
        {flags.demo && shown === 'signUp' && <p className="muted small">{t.synthetic}</p>}
        <button className="primary" disabled={busy}>
          {go}
        </button>
        <div className="row">
          {(flags.signupOpen || invited || shown !== 'signIn') && (
            <button
              className="text"
              disabled={busy}
              type="button"
              onClick={() => {
                notify(undefined);
                if (shown === 'reset') onResetDone();
                setForm(shown === 'signIn' ? 'signUp' : 'signIn');
              }}
            >
              {shown === 'signIn' ? t.signUp : t.signIn}
            </button>
          )}
          {flags.emailRecovery && shown === 'signIn' && (
            <button className="text" disabled={busy} type="button" onClick={() => setForm('recover')}>
              {t.forgotPassword}
            </button>
          )}
        </div>
        <Status />
      </form>
    </Entry>
  );
}

function Invitation({ workspace, token, onDone }: { workspace: string; token: string; onDone: () => void }) {
  const t = useText();
  const { run, busy, post, refresh } = useSession();
  return (
    <Entry>
      <section className="panel stack">
        <h1>{t.accept}</h1>
        <div className="row">
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await post('/api/workspace', { action: 'join', token }, workspace);
                await refresh(workspace);
                onDone();
              })
            }
          >
            {t.accept}
          </button>
          <button className="quiet" disabled={busy} onClick={onDone}>
            {t.cancel}
          </button>
        </div>
        <Status />
      </section>
    </Entry>
  );
}

const createPlace = 'crm:create';
type Started = { request: string; name?: string; template?: string; currency?: string; timeZone?: string };

/** One request id per attempt, kept until it succeeds, so a retry or a reload never creates a second business. */
function started(): Started {
  try {
    const kept = JSON.parse(sessionStorage.getItem(createPlace) ?? '');
    if (kept?.request) return kept;
  } catch {}
  return { request: crypto.randomUUID() };
}

function Leave() {
  const t = useText();
  const { run, busy, post, forget } = useSession();
  return (
    <button
      className="quiet"
      type="button"
      disabled={busy}
      onClick={() =>
        void run(async () => {
          await post('/api/auth/sign-out', {});
          forget();
        })
      }
    >
      {t.signOut}
    </button>
  );
}

function Setup({ optional }: { optional: boolean }) {
  const t = useText();
  const { locale } = usePreferences();
  const router = useRouter();
  const { flags, snapshot, submit, busy, post, refresh } = useSession();
  const [kept] = useState(started);
  const { place } = flags;
  const mayCreate =
    !place &&
    (flags.signupOpen ||
      snapshot?.rights.mayOwn ||
      snapshot?.workspaces.some(({ role }) => role === 'owner'));
  const consoleLink = snapshot?.rights.operator && !place && (
    <Link className="button quiet" href="/operator">
      {t.operatorConsole}
    </Link>
  );
  if (!mayCreate)
    return (
      <Entry>
        <div className="stack">
          <InvitedTo />
          <section className="panel stack">
            <h1>
              {optional
                ? t.newWorkspace
                : place
                  ? fill(t.notInBusiness, { business: place.name })
                  : t.noWorkspace}
            </h1>
            <p>{optional ? (place ? t.newWorkspaceElsewhere : t.signupClosed) : t.noWorkspaceHelp}</p>
            {consoleLink}
            {optional ? (
              <Link className="button quiet" href="/today">
                {t.goToday}
              </Link>
            ) : (
              <Leave />
            )}
            <Status />
          </section>
        </div>
      </Entry>
    );
  return (
    <Entry>
      {!optional && <InvitedTo />}
      <form
        className="panel stack"
        onSubmit={(event) =>
          submit(event, async (fields) => {
            const request = { ...Object.fromEntries(fields), request: kept.request };
            sessionStorage.setItem(createPlace, JSON.stringify(request));
            const created = await post('/api/workspace', { action: 'create', locale, ...request });
            sessionStorage.removeItem(createPlace);
            await refresh(created.id);
            router.replace('/setup');
          })
        }
      >
        <h1>{t.setup}</h1>
        <label>
          {t.business}
          <input name="name" required maxLength={140} defaultValue={kept.name} />
        </label>
        <label>
          {t.template}
          <select name="template" defaultValue={kept.template}>
            <option value="blank">{t.blank}</option>
            <option value="education">{t.education}</option>
            <option value="retail">{t.retail}</option>
          </select>
          {flags.demo && <span className="hint">{t.demo}</span>}
        </label>
        <label>
          {t.currency}
          <select name="currency" defaultValue={kept.currency ?? 'USD'}>
            {Intl.supportedValuesOf('currency').map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
        </label>
        <label>
          {t.timeZone}
          <select
            name="timeZone"
            defaultValue={kept.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone}
          >
            {zones.map((zone) => (
              <option key={zone}>{zone}</option>
            ))}
          </select>
        </label>
        <button className="primary" disabled={busy}>
          {t.create}
        </button>
        {!optional && consoleLink}
        {optional ? (
          <button className="quiet" type="button" onClick={() => router.push('/today')}>
            {t.cancel}
          </button>
        ) : (
          <Leave />
        )}
        <Status />
      </form>
    </Entry>
  );
}
