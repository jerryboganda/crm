'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { readLink } from '../../src/links';
import type { Suspended } from '../../src/suspension';
import { CurrencyOptions } from './currency-options';
import { CopyButton } from './copy-field';
import { useSignOut } from './device';
import { EntryFrame, EntryNote, EntryState, SecretField, SignedInAs, useSignedInAs } from './entry';
import { Fold } from './fold';
import { initials } from './frame';
import { Icon, type IconName } from './icons';
import { InvitedTo, roleHelp } from './invitations';
import { LegalLinks } from './legal';
import { fill, usePreferences, useText } from './preferences';
import { QrCode } from './qr-code';
import { Save } from './save';
import { AuthenticatorAsk } from './security';
import { useSession, type MfaStep } from './session';
import { ThreadLine, ThreadLoader } from './thread-line';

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
        <section className="panel">
          <ThreadLoader label={t.loading} />
        </section>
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
  const signedIn = (page: ReactNode) => (
    <>
      {page}
      <AuthenticatorAsk />
    </>
  );
  if (operator) return signedIn(children);
  if (snapshot.suspended && !setup) return signedIn(<OnHold about={snapshot.suspended} />);
  // Running the service takes no business of one's own. /setup still opens one for whoever wants it.
  const { rights, invited } = snapshot;
  if (!setup && !snapshot.active && rights.operator && !invited.length && !flags.place)
    return signedIn(<ToConsole />);
  if (setup || !snapshot.active) return signedIn(<Setup optional={!!snapshot.active} />);
  return signedIn(children);
}

function ToConsole() {
  const t = useText();
  const router = useRouter();
  useEffect(() => router.replace('/operator'), [router]);
  return (
    <Entry>
      <section className="panel">
        <ThreadLoader label={t.loading} />
      </section>
    </Entry>
  );
}

function Entry({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { place, pages } = useSession().flags;
  return (
    <EntryFrame business={place} width={wide ? 'grid' : 'single'} foot={pages && <LegalLinks />}>
      {children}
    </EntryFrame>
  );
}

/** What came of the last press. It stands above the button that was pressed, where the eye still is. */
function Status() {
  const t = useText();
  const { notice, bad, busy } = useSession();
  return (
    <div role="status" className={notice ? `entry-note is-${bad ? 'danger' : 'brand'}` : 'sr-only'}>
      {notice && <Icon name={bad ? 'alert' : 'check'} size={20} />}
      {notice ? <p>{t[notice]}</p> : busy ? t.loading : ''}
    </div>
  );
}

type Enrolment = { address: string; key: string; backupCodes: string[] };

function Authenticator({ step }: { step: MfaStep }) {
  const t = useText();
  const { submit, post, busy, refresh, setMfa } = useSession();
  const signOut = useSignOut();
  const [enrolment, setEnrolment] = useState<Enrolment>();
  const enrolling = step === 'mfaRequired' && !enrolment;
  return (
    <Entry>
      <form
        className="panel stack"
        key={enrolment ? 'codes' : step}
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
              setEnrolment({ address: result.totpURI, key, backupCodes: result.backupCodes });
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
        <EntryState icon="shield" title={step === 'challenge' ? t.mfaVerify : t[step]}>
          {enrolling && <p className="muted">{t.mfaWhy}</p>}
          {step === 'mfaSignIn' && <p className="muted">{t.mfaAgain}</p>}
        </EntryState>
        {enrolment ? (
          <EnrolmentSteps enrolment={enrolment} />
        ) : enrolling ? (
          <SecretField label={t.password} name="password" autoComplete="current-password" />
        ) : (
          step === 'challenge' && <CodeField recovers />
        )}
        <Status />
        <Save className="primary wide">
          {step === 'mfaSignIn' ? t.signOut : enrolling ? t.mfaRequired : t.mfaVerify}
        </Save>
        {step !== 'mfaSignIn' && (
          <button className="quiet" type="button" disabled={busy} onClick={() => setMfa(undefined)}>
            {step === 'challenge' ? t.useAnother : t.cancel}
          </button>
        )}
      </form>
    </Entry>
  );
}

/** All three parts stand on the screen at once: the recovery codes are shown only here, and nobody should miss them. */
function EnrolmentSteps({ enrolment }: { enrolment: Enrolment }) {
  const t = useText();
  const { address, key, backupCodes } = enrolment;
  const all = backupCodes.join('\n');

  function download() {
    const file = URL.createObjectURL(new Blob([`${all}\n`], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = file;
    link.download = 'recovery-codes.txt';
    link.click();
    URL.revokeObjectURL(file);
  }

  return (
    <ol className="mfa-steps">
      <li>
        <h2>{t.mfaApp}</h2>
        <div className="stack tight mfa-scan">
          <p>{t.mfaScan}</p>
          <QrCode value={address} label={t.mfaPicture} />
        </div>
        <p>{t.mfaKey}</p>
        <div className="mfa-key">
          <code dir="ltr" aria-label={t.mfaKey}>
            {key}
          </code>
          <CopyButton value={key} text={t.mfaCopyKey} look="quiet" />
        </div>
        <a className="button text" href={address}>
          <Icon name="mobile" size={20} />
          {t.mfaOpenApp}
        </a>
      </li>
      <li>
        <h2>{t.mfaRecoveryCodes}</h2>
        <p className="muted">{t.mfaCodesHelp}</p>
        <ul dir="ltr" className="codes">
          {backupCodes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
        <div className="row">
          <CopyButton value={all} text={t.mfaCopyCodes} look="quiet" />
          <button type="button" className="quiet" onClick={download}>
            <Icon name="download" size={20} />
            {t.mfaSaveCodes}
          </button>
        </div>
      </li>
      <li>
        <h2>{t.mfaTypeCode}</h2>
        <CodeField />
      </li>
    </ol>
  );
}

/** One box for both kinds of code. The switch below it only changes the keyboard and the hint. */
function CodeField({ recovers = false }: { recovers?: boolean }) {
  const t = useText();
  const [recovery, setRecovery] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  return (
    <div className="stack tight">
      <label>
        {t.mfaCode}
        <input
          ref={box}
          className="code-box"
          name="code"
          dir="ltr"
          autoComplete="one-time-code"
          autoCapitalize="off"
          spellCheck={false}
          inputMode={recovery ? 'text' : 'numeric'}
          aria-describedby="code-hint"
          required
        />
      </label>
      <p className="small muted" id="code-hint">
        {recovery ? t.mfaRecoveryHint : t.mfaAppHint}
      </p>
      {recovers && (
        <p className="entry-ask">
          {!recovery && <span className="muted">{t.mfaLost}</span>}
          <button
            className="text"
            type="button"
            onClick={() => {
              setRecovery(!recovery);
              box.current?.focus();
            }}
          >
            {recovery ? t.mfaUseApp : t.mfaUseRecovery}
          </button>
        </p>
      )}
    </div>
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

/** What the link offers. `signedIn` has no use for the advice to sign in. */
function useLinkText() {
  const t = useText();
  return ({ workspace, about }: Handed, signedIn = false) =>
    !workspace
      ? t.ownerLinkText
      : about?.business && about.role
        ? fill(t.invitedAs, { business: about.business, role: t[about.role] })
        : signedIn
          ? t.joinHelp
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
  const { flags, busy, notice, submit, post, refresh, notify, setMfa } = useSession();
  const [form, setForm] = useState<'signIn' | 'signUp' | 'recover'>(
    link?.about && !link.about.known ? 'signUp' : 'signIn',
  );
  // The next step is in the mailbox, so the page says so above the form and keeps the address for the return.
  const [sent, setSent] = useState<{ says: 'verifyEmailNotice' | 'resetLinkNotice'; email: string }>();
  const shown = resetToken ? 'reset' : form;
  const box = useRef<HTMLFormElement>(null);
  const before = useRef(shown);
  // The first form is simply there. Each later one takes the place of another, and says so by moving in.
  const [last, setLast] = useState(shown);
  const [moved, setMoved] = useState(false);
  if (last !== shown) {
    setLast(shown);
    setMoved(true);
  }
  useEffect(() => {
    if (flags.signupOpen && new URLSearchParams(location.search).has('join')) setForm('signUp');
  }, [flags.signupOpen]);
  useEffect(() => {
    // Not on arrival, and not beside a message: on a phone the keyboard would cover it.
    const from = before.current;
    before.current = shown;
    if (from === shown || from === 'reset') return;
    const target = sent ? '.entry-note' : 'input:not([readonly], [value]:not([value=""]))';
    box.current?.querySelector<HTMLElement>(target)?.focus();
  }, [shown, sent]);
  const heading = {
    reset: t.newPassword,
    recover: t.forgotPassword,
    signUp: t.signUp,
    signIn: t.signIn,
  }[shown];
  const go = { reset: t.saveNewPassword, recover: t.sendResetLink, signUp: t.signUp, signIn: t.signIn }[
    shown
  ];
  const mayChange = link?.about
    ? link.about.known === (shown === 'signUp')
    : flags.signupOpen || link || shown !== 'signIn';

  function change(to: typeof form) {
    notify(undefined);
    setSent(undefined);
    if (shown === 'reset') onResetDone();
    setForm(to);
  }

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
      setSent({ says: 'resetLinkNotice', email: String(fields.get('email')) });
      setForm('signIn');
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
      setSent({ says: 'verifyEmailNotice', email: String(fields.get('email')) });
      setForm('signIn');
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
      <form
        className={`panel stack ${moved ? 'is-next' : ''}`}
        key={shown}
        ref={box}
        onSubmit={(event) => submit(event, enter)}
      >
        <h2>{heading}</h2>
        {link && !resetToken && <EntryNote icon="building">{linkText(link)}</EntryNote>}
        {sent && !notice && shown === 'signIn' && (
          <div className="entry-note is-brand" role="status" tabIndex={-1}>
            <Icon name="mail" size={20} />
            <div>
              <p>{t[sent.says]}</p>
              <p className="small breaks">
                <bdi>{sent.email}</bdi>
              </p>
            </div>
          </div>
        )}
        {shown === 'signUp' && (
          <label>
            {t.name}
            <input name="name" autoComplete="name" maxLength={140} required />
          </label>
        )}
        {shown !== 'reset' && (
          <label>
            {t.email}
            <span className={link?.about ? 'locked-box' : undefined}>
              <input
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                required
                defaultValue={link?.about?.email ?? sent?.email}
                readOnly={!!link?.about}
              />
              {link?.about && <Icon name="lock" size={18} />}
            </span>
            {link?.about && <span className="hint">{t.linkEmailHint}</span>}
          </label>
        )}
        {shown !== 'recover' && (
          <SecretField
            label={shown === 'reset' ? t.newPassword : t.password}
            name="password"
            autoComplete={shown === 'signIn' ? 'current-password' : 'new-password'}
            minLength={12}
            maxLength={128}
            rule={shown === 'signIn' ? undefined : flags.demo ? t.synthetic : t.passwordRule}
            aside={
              flags.emailRecovery &&
              shown === 'signIn' && (
                <button className="text" disabled={busy} type="button" onClick={() => change('recover')}>
                  {t.forgotPassword}
                </button>
              )
            }
          />
        )}
        <Status />
        <Save className="primary wide">{go}</Save>
        {mayChange && (
          <p className="entry-ask is-foot">
            {shown === 'signIn' && <span className="muted">{t.newHere}</span>}
            {shown === 'signUp' && <span className="muted">{t.haveAccount}</span>}
            <button
              className="text"
              disabled={busy}
              type="button"
              onClick={() => change(shown === 'signIn' ? 'signUp' : 'signIn')}
            >
              {shown === 'signIn' ? t.signUp : t.signIn}
            </button>
          </p>
        )}
        {flags.links && shown === 'signIn' && <p className="muted small">{t.forgotByHand}</p>}
        {support && !flags.place && (
          <p className="muted small">
            {t.platformAsk}{' '}
            <a href={`mailto:${support}`} dir="ltr">
              {support}
            </a>
          </p>
        )}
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
  const role = link.about?.role;
  return (
    <Entry>
      <section className="panel stack">
        <EntryState icon="building" title={link.workspace ? t.accept : t.ownerLinkTitle}>
          <p className="entry-lead">{linkText(link, true)}</p>
          {link.workspace && role && role !== 'owner' && <p className="muted">{t[roleHelp[role]]}</p>}
          <SignedInAs />
        </EntryState>
        <Status />
        <Save
          type="button"
          className="primary wide"
          onClick={() =>
            void run(async () => {
              await refresh(await take(link));
              if (!link.workspace) router.replace('/setup/new');
              onDone();
            })
          }
        >
          {link.workspace ? t.accept : t.ownerLinkGo}
        </Save>
        <button className="quiet" disabled={busy} onClick={onDone}>
          {t.cancel}
        </button>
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
      <Icon name="leave" size={20} />
      {t.signOut}
    </button>
  );
}

/** What staff see while the operator has stopped their business: why, what is kept, and whom to ask. */
function OnHold({ about }: { about: Suspended }) {
  const t = useText();
  const { locale } = usePreferences();
  const { snapshot, busy, run, refresh, notify } = useSession();
  const [looks, setLooks] = useState(0);
  const since = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(about.since));
  const others = snapshot!.workspaces.filter(({ id }) => id !== about.id);
  return (
    <Entry>
      <section className="panel stack">
        <EntryState icon="lock" tone="wait" title={fill(t.holdTitle, { business: about.name })}>
          <p className="muted">{fill(t.holdSince, { date: since })}</p>
        </EntryState>
        <div className="entry-note is-wait">
          <div>
            <strong>{t.holdReason}</strong>
            <p>
              <bdi>{about.reason}</bdi>
            </p>
          </div>
        </div>
        <ul className="entry-facts">
          <li>
            <Icon name="check" size={20} />
            {t.holdKept}
          </li>
          <li>
            <Icon name="check" size={20} />
            {t.holdArrives}
          </li>
          <li>
            <Icon name="pause" size={20} />
            {t.holdSends}
          </li>
        </ul>
        {about.contact ? (
          <div className="stack tight">
            <p>{t.holdAsk}</p>
            <a className="button quiet" href={`mailto:${about.contact}`}>
              <Icon name="mail" size={20} />
              <bdi dir="ltr">{about.contact}</bdi>
            </a>
          </div>
        ) : (
          <p>{t.holdAskAnyone}</p>
        )}
        <Status />
        <button
          className="primary wide"
          disabled={busy}
          onClick={() => {
            setLooks(looks + 1);
            void run(async () => {
              if ((await refresh(about.id))?.suspended) notify('holdStill');
            });
          }}
        >
          <span className={looks ? 'turns-once' : undefined} key={looks}>
            <Icon name="refresh" size={20} />
          </span>
          {t.holdCheck}
        </button>
        <div className="row entry-ways">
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
      </section>
    </Entry>
  );
}

/** Nothing to open yet. The person has to pass on the address they signed in with, so it stands here to copy. */
function NoBusiness({ optional, ways }: { optional: boolean; ways: ReactNode }) {
  const t = useText();
  const { flags, run, refresh } = useSession();
  const { place } = flags;
  const email = useSignedInAs();
  return (
    <Entry>
      <div className="stack">
        <InvitedTo first />
        <section className="panel stack">
          <EntryState
            icon="building"
            title={
              optional
                ? t.newWorkspace
                : place
                  ? fill(t.notInBusiness, { business: place.name })
                  : t.noWorkspace
            }
          >
            <p className="muted">
              {optional ? (place ? t.newWorkspaceElsewhere : t.signupClosed) : t.noWorkspaceHelp}
            </p>
          </EntryState>
          {!optional && email && (
            <p className="entry-address">
              <bdi dir="ltr">{email}</bdi>
              <CopyButton value={email} look="quiet" />
            </p>
          )}
          <Status />
          {optional ? (
            <Link className="button primary wide" href="/today">
              {t.goToday}
            </Link>
          ) : (
            <Save
              type="button"
              className="primary wide"
              onClick={() => void run(async () => void (await refresh('')))}
            >
              {t.holdCheck}
            </Save>
          )}
          {ways}
        </section>
      </div>
    </Entry>
  );
}

const starts = [
  { value: 'blank', title: 'blank', help: 'templateBlankHelp', icon: 'plus' },
  { value: 'education', title: 'education', help: 'templateEducationHelp', icon: 'file' },
  { value: 'retail', title: 'retail', help: 'templateRetailHelp', icon: 'tag' },
] as const satisfies { value: string; title: string; help: string; icon: IconName }[];

function Setup({ optional }: { optional: boolean }) {
  const t = useText();
  const { locale } = usePreferences();
  const router = useRouter();
  const { flags, snapshot, submit, post, refresh } = useSession();
  const [kept] = useState(started);
  const [name, setName] = useState(kept.name ?? '');
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [zone, setZone] = useState(kept.timeZone ?? here);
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
      <NoBusiness
        optional={optional}
        ways={
          (consoleLink || !optional) && (
            <div className="row entry-ways">
              {consoleLink}
              {!optional && <Leave />}
            </div>
          )
        }
      />
    );
  const invited = !optional && !!snapshot?.invited.length;
  const form = (
    <form
      className={invited ? 'stack' : 'panel stack'}
      onChange={(event) =>
        // Kept while it is typed, so a reload or a closed tab on a phone costs nothing.
        sessionStorage.setItem(
          createPlace,
          JSON.stringify({ ...Object.fromEntries(new FormData(event.currentTarget)), request: kept.request }),
        )
      }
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
      <div className="entry-name">
        <span className="avatar" aria-hidden="true">
          {name.trim() ? <span key={initials(name)}>{initials(name)}</span> : <Icon name="building" />}
        </span>
        <label>
          {t.business}
          <input
            name="name"
            required
            maxLength={140}
            defaultValue={kept.name}
            dir="auto"
            autoComplete="organization"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      </div>
      <fieldset className="choices">
        <legend>{t.template}</legend>
        {starts.map(({ value, title, help, icon }) => (
          <label className="choice" key={value}>
            <input
              type="radio"
              name="template"
              value={value}
              defaultChecked={value === (kept.template ?? 'blank')}
            />
            <span>
              {t[title]}
              <span className="hint">{t[help]}</span>
            </span>
            <Icon name={icon} />
          </label>
        ))}
        {flags.demo && <p className="hint">{t.demo}</p>}
      </fieldset>
      <div className="fields">
        <label>
          {t.currency}
          <select name="currency" defaultValue={kept.currency ?? 'USD'}>
            <CurrencyOptions />
          </select>
        </label>
        <label>
          {t.timeZone}
          <select name="timeZone" value={zone} onChange={(event) => setZone(event.target.value)}>
            {zones.map((zone) => (
              <option key={zone}>{zone}</option>
            ))}
          </select>
          <span className="hint">{zone === here ? t.zoneFromDevice : '\u00a0'}</span>
        </label>
      </div>
      <Status />
      <Save className="primary wide">{t.create}</Save>
      <SignedInAs />
      <div className="row entry-ways">
        {!optional && consoleLink}
        {optional ? (
          <button className="quiet" type="button" onClick={() => router.push('/today')}>
            {t.cancel}
          </button>
        ) : (
          <Leave />
        )}
      </div>
    </form>
  );
  return (
    <Entry>
      {invited ? (
        <div className="stack">
          <InvitedTo first />
          <Fold label={t.ownBusinessInstead} icon="plus">
            <section className="panel">{form}</section>
          </Fold>
        </div>
      ) : (
        form
      )}
    </Entry>
  );
}
