'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import type { readLink } from '../../src/links';
import type { Suspended } from '../../src/suspension';
import { useSignOut } from './device';
import { InvitedTo } from './invitations';
import { LegalLinks } from './legal';
import { fill, usePreferences, useText } from './preferences';
import { useSession, type MfaStep } from './session';
import { ThreadLine, ThreadLoader } from './thread-line';
import { Wordmark } from './wordmark';

const zones = [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])];

/** A link someone was given. Without a workspace it opens a new business. `about` is null when unknown. */
type Handed = { workspace?: string; token: string; about?: Awaited<ReturnType<typeof readLink>> | null };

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
  const t = useText();
  const { snapshot, flags, notify, post } = useSession();
  const [resetToken, setResetToken] = useState<string>();
  const [link, setLink] = useState<Handed>();

  useEffect(() => {
    const address = new URL(location.href);
    if ((flags.emailRecovery || flags.links) && address.searchParams.get('reset') === '1') {
      const token = address.searchParams.get('token');
      if (token) setResetToken(token);
      else notify('invalidResetLink');
      for (const key of ['reset', 'token', 'error']) address.searchParams.delete(key);
      history.replaceState(null, '', address);
    }
    const handed = location.hash.match(/^#(?:invite=([a-f0-9-]{36})\.|owner=)([a-f0-9]{64})$/);
    if (!handed) return;
    const [, workspace, token] = handed;
    history.replaceState(null, '', location.pathname + location.search);
    if (!flags.links) return setLink({ workspace, token, about: null });
    setLink({ workspace, token });
    void (async () => {
      try {
        setLink({ workspace, token, about: await post('/api/link', { action: 'read', token }) });
      } catch (error) {
        const closed = error instanceof Error && error.message === 'linkClosed';
        setLink(closed ? undefined : { workspace, token, about: null });
        notify(closed ? 'linkClosed' : 'unavailable');
      }
    })();
  }, [flags.emailRecovery, flags.links, notify, post]);

  if (mfa) return <Authenticator step={mfa} />;
  if (link && link.about === undefined)
    return (
      <Entry>
        <ThreadLoader label={t.loading} />
      </Entry>
    );
  if (!snapshot || resetToken)
    return (
      <SignIn
        resetToken={resetToken}
        link={link}
        onResetDone={() => setResetToken(undefined)}
        onLinkDone={() => setLink(undefined)}
      />
    );
  if (link) return <Invitation link={link} onDone={() => setLink(undefined)} />;
  if (operator) return children;
  if (snapshot.suspended && !setup) return <OnHold about={snapshot.suspended} />;
  if (setup || !snapshot.active) return <Setup optional={!!snapshot.active} />;
  return children;
}

function Entry({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const t = useText();
  const { locale, setLocale } = usePreferences();
  const { place, pages } = useSession().flags;
  return (
    <div className="entry">
      <header>
        <Wordmark business={place} named />
        <button className="quiet" onClick={() => setLocale(locale === 'en' ? 'ar' : 'en')}>
          {t.language}
        </button>
      </header>
      <main className={wide ? 'entry-grid' : 'entry-single'}>{children}</main>
      {pages && (
        <footer>
          <LegalLinks />
        </footer>
      )}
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
  const { submit, post, busy, refresh, setMfa } = useSession();
  const signOut = useSignOut();
  const [enrolment, setEnrolment] = useState<{ key: string; backupCodes: string[] }>();
  const enrolling = step === 'mfaRequired' && !enrolment;
  return (
    <Entry>
      <form
        className="panel stack"
        onSubmit={(event) =>
          submit(event, async (fields) => {
            if (step === 'mfaSignIn') {
              await signOut();
              setMfa(undefined);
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
        {enrolling && <p>{t.mfaWhy}</p>}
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
        {step === 'mfaRequired' && (
          <button className="quiet" type="button" disabled={busy} onClick={() => setMfa(undefined)}>
            {t.cancel}
          </button>
        )}
        <Status />
      </form>
    </Entry>
  );
}

/** Uses the link for whoever is signed in, and answers with the business it opened, if any. */
function useLink() {
  const { post } = useSession();
  return async ({ workspace, token }: Handed) => {
    if (!workspace) await post('/api/link', { action: 'claim', token });
    else await post('/api/workspace', { action: 'join', token }, workspace);
    return workspace ?? '';
  };
}

function useLinkText() {
  const t = useText();
  return ({ workspace, about }: Handed) =>
    !workspace
      ? t.ownerLinkText
      : about?.business && about.role
        ? fill(t.invitedAs, { business: about.business, role: t[about.role] })
        : t.invitationNotice;
}

function SignIn({
  resetToken,
  link,
  onResetDone,
  onLinkDone,
}: {
  resetToken?: string;
  link?: Handed;
  onResetDone: () => void;
  onLinkDone: () => void;
}) {
  const t = useText();
  const take = useLink();
  const linkText = useLinkText();
  const { support } = usePreferences().look;
  const { flags, busy, submit, post, refresh, notify, setMfa } = useSession();
  const [form, setForm] = useState<'signIn' | 'signUp' | 'recover'>(
    link?.about && !link.about.known ? 'signUp' : 'signIn',
  );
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
    const result = await post(`/api/auth/${form === 'signUp' ? 'sign-up' : 'sign-in'}/email`, {
      ...Object.fromEntries(fields),
      ...(flags.links && form === 'signUp' && { link: link?.token }),
    });
    if (result.twoFactorRedirect) return setMfa('challenge');
    if (flags.links && link) {
      try {
        await refresh(await take(link));
      } catch (error) {
        await refresh('');
        onLinkDone();
        throw error;
      }
      onLinkDone();
      return;
    }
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
        {link && !resetToken && <p>{linkText(link)}</p>}
        {shown === 'signUp' && (
          <label>
            {t.name}
            <input name="name" autoComplete="name" maxLength={140} required />
          </label>
        )}
        {shown !== 'reset' && (
          <label>
            {t.email}
            <input
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              required
              defaultValue={link?.about?.email}
              readOnly={!!link?.about}
            />
            {link?.about && <span className="hint">{t.linkEmailHint}</span>}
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
        {!flags.demo && ['signUp', 'reset'].includes(shown) && (
          <p className="muted small">{t.passwordRule}</p>
        )}
        <button className="primary" disabled={busy}>
          {go}
        </button>
        <div className="row">
          {(link?.about
            ? link.about.known === (shown === 'signUp')
            : flags.signupOpen || link || shown !== 'signIn') && (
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
        {flags.links && shown === 'signIn' && <p className="muted small">{t.forgotByHand}</p>}
        {support && !flags.place && (
          <p className="muted small">
            {t.platformAsk}{' '}
            <a href={`mailto:${support}`} dir="ltr">
              {support}
            </a>
          </p>
        )}
        <Status />
      </form>
    </Entry>
  );
}

function Invitation({ link, onDone }: { link: Handed; onDone: () => void }) {
  const t = useText();
  const take = useLink();
  const linkText = useLinkText();
  const router = useRouter();
  const { run, busy, refresh } = useSession();
  return (
    <Entry>
      <section className="panel stack">
        <h1>{link.workspace ? t.accept : t.ownerLinkTitle}</h1>
        {(!link.workspace || link.about) && <p>{linkText(link)}</p>}
        <div className="row">
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await refresh(await take(link));
                if (!link.workspace) router.replace('/setup/new');
                onDone();
              })
            }
          >
            {link.workspace ? t.accept : t.ownerLinkGo}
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
  const { run, busy } = useSession();
  const signOut = useSignOut();
  return (
    <button className="quiet" type="button" disabled={busy} onClick={() => void run(signOut)}>
      {t.signOut}
    </button>
  );
}

/** What staff see while the operator has stopped their business: why, what is kept, and whom to ask. */
function OnHold({ about }: { about: Suspended }) {
  const t = useText();
  const { locale } = usePreferences();
  const { snapshot, busy, run, refresh, notify } = useSession();
  const since = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(about.since));
  const others = snapshot!.workspaces.filter(({ id }) => id !== about.id);
  return (
    <Entry>
      <section className="panel stack">
        <h1>{fill(t.holdTitle, { business: about.name })}</h1>
        <p className="muted">{fill(t.holdSince, { date: since })}</p>
        <div className="notice warning stack tight">
          <strong>{t.holdReason}</strong>
          <p>
            <bdi>{about.reason}</bdi>
          </p>
        </div>
        <ul>
          <li>{t.holdKept}</li>
          <li>{t.holdArrives}</li>
          <li>{t.holdSends}</li>
        </ul>
        <p>
          {about.contact ? (
            <>
              {t.holdAsk} <a href={`mailto:${about.contact}`}>{about.contact}</a>
            </>
          ) : (
            t.holdAskAnyone
          )}
        </p>
        <div className="row">
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if ((await refresh(about.id))?.suspended) notify('holdStill');
              })
            }
          >
            {t.holdCheck}
          </button>
          {others.map(({ id, name }) => (
            <button
              key={id}
              className="quiet"
              disabled={busy}
              onClick={() => void run(async () => void (await refresh(id)))}
            >
              {fill(t.holdOther, { business: name })}
            </button>
          ))}
          {snapshot!.rights.operator && (
            <Link className="button quiet" href="/operator">
              {t.operatorConsole}
            </Link>
          )}
          <Leave />
        </div>
        <Status />
      </section>
    </Entry>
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
      snapshot?.workspaces.some(({ role, deputy }) => role === 'owner' && !deputy));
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
