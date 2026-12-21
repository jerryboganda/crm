'use client';

import { useEffect, useState, type FormEvent } from 'react';
import type { Snapshot } from '../src/workspace';
import { ar, en } from './language';
import Attachments from './attachments';
import Billing from './billing';
import CatalogueImport from './catalogue-import';
import Consent from './consent';
import Reporting from './reporting';
import SavedReplies from './saved-replies';

type Locale = 'en' | 'ar';
type View = 'today' | 'inbox' | 'customers';
type Filter = 'all' | 'unread' | 'followups' | 'due' | 'awaiting';
type Quote = { ref: string; url: string; offer: { name: string; amount: number; currency: string } };
const stages: Record<string, keyof typeof en> = {
  New: 'new',
  Interested: 'interested',
  'Offer sent': 'offered',
  'Awaiting payment': 'awaiting',
  Paid: 'paidStage',
  Fulfilled: 'fulfilled',
  Lost: 'lost',
};
const taskStates: Record<string, keyof typeof en> = {
  scheduled: 'scheduled',
  cancelled: 'cancelled',
  done: 'completed',
};
const lossReasons = {
  price: 'lossPrice',
  timing: 'lossTiming',
  no_reply: 'lossNoReply',
  not_eligible: 'lossNotEligible',
  alternative: 'lossAlternative',
  other: 'lossOther',
} as const;
const timeZones = [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])];
const weekdays = [1, 2, 3, 4, 5, 6, 7];

export default function Workspace({ emailRecovery }: { emailRecovery: boolean }) {
  const [locale, setLocale] = useState<Locale>('en');
  const [snapshot, setSnapshot] = useState<Snapshot | null>();
  const [view, setView] = useState<View>('today');
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState('');
  const [opportunity, setOpportunity] = useState('');
  const [search, setSearch] = useState('');
  const [signup, setSignup] = useState(false);
  const [mfa, setMfa] = useState<'mfaRequired' | 'mfaSignIn' | 'challenge'>();
  const [authenticator, setAuthenticator] = useState<{ key: string; backupCodes: string[] }>();
  const [requestingReset, setRequestingReset] = useState(false);
  const [resetToken, setResetToken] = useState<string>();
  const [setup, setSetup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<keyof typeof en>();
  const [{ text: draft, base: draftBase }, setDraft] = useState<{ text: string; base: string | null }>({
    text: '',
    base: null,
  });
  const [note, setNote] = useState(false);
  const [quote, setQuote] = useState<Quote>();
  const [checkout, setCheckout] = useState('');
  const [invitation, setInvitation] = useState<{ workspace: string; token: string }>();
  const [inviteLink, setInviteLink] = useState('');
  const [schedule, setSchedule] = useState('specific');
  const t = locale === 'ar' ? ar : en;
  const activeId = snapshot?.active?.id ?? '';
  const viewer = snapshot?.viewer;
  const draftKey = `crm:draft:${snapshot?.viewer ?? ''}:${activeId}:${selected}`;
  const draftBaseKey = `${draftKey}:base`;

  async function refresh(id = '') {
    const response = await fetch('/api/workspace', { headers: { 'x-workspace': id }, cache: 'no-store' });
    if (response.status === 401) return setSnapshot(null);
    if (!response.ok) {
      const { error } = await response.json();
      if (error === 'mfaRequired' || error === 'mfaSignIn') {
        setSnapshot(null);
        setMfa(error);
        return;
      }
      throw new Error(error);
    }
    const current: Snapshot = await response.json();
    setSnapshot(current);
    if (current.active) localStorage.setItem('crm:active', current.active.id);
    return current;
  }

  useEffect(() => {
    setLocale(localStorage.getItem('crm:locale') === 'ar' ? 'ar' : 'en');
    refresh(localStorage.getItem('crm:active') ?? '').catch(() =>
      refresh().catch(() => setFeedback('unavailable')),
    );
    const address = new URL(location.href);
    const opened = address.searchParams.get('checkout');
    if (opened) setCheckout(opened);
    if (emailRecovery && address.searchParams.get('reset') === '1') {
      const token = address.searchParams.get('token');
      if (token) setResetToken(token);
      else setFeedback('invalidResetLink');
      for (const key of ['reset', 'token', 'error']) address.searchParams.delete(key);
      history.replaceState(null, '', address);
    }
    const invite = location.hash.match(/^#invite=([a-f0-9-]{36})\.([a-f0-9]{64})$/);
    if (invite) {
      setInvitation({ workspace: invite[1], token: invite[2] });
      history.replaceState(null, '', location.pathname + location.search);
    }
  }, [emailRecovery]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
  }, [locale]);

  useEffect(() => {
    if (!activeId || view !== 'today') return;
    const controller = new AbortController();
    let timer: number;
    async function poll() {
      try {
        if (document.visibilityState === 'hidden') return;
        const response = await fetch('/api/workspace/escalations', {
          headers: { 'x-workspace': activeId },
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) return;
        const updates = await response.json();
        if (!controller.signal.aborted) {
          setSnapshot((current) =>
            current?.active?.id === activeId && current.viewer === viewer
              ? { ...current, escalationAlerts: updates }
              : current,
          );
        }
      } catch {
        // A later poll or manual refresh can recover a transient connection failure.
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(poll, 15_000);
      }
    }
    void poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [activeId, view, viewer]);

  useEffect(() => {
    setDraft({ text: localStorage.getItem(draftKey) ?? '', base: localStorage.getItem(draftBaseKey) });
  }, [draftKey, draftBaseKey]);

  function edit(value: string) {
    if (!value) {
      localStorage.removeItem(draftKey);
      localStorage.removeItem(draftBaseKey);
      setDraft({ text: '', base: null });
      return;
    }
    const storedDraft = localStorage.getItem(draftKey);
    const base = storedDraft ? localStorage.getItem(draftBaseKey) : latestMessage;
    if (!storedDraft) localStorage.setItem(draftBaseKey, latestMessage);
    localStorage.setItem(draftKey, value);
    setDraft({ text: value, base });
  }

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setFeedback(undefined);
    try {
      await operation();
    } catch (error) {
      const key = error instanceof Error ? error.message : 'unavailable';
      if (key === 'mfaRequired' || key === 'mfaSignIn') setMfa(key);
      setFeedback(
        !navigator.onLine ? 'offline' : Object.hasOwn(t, key) ? (key as keyof typeof en) : 'unavailable',
      );
      if (key === 'changed') await refresh(activeId).catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  async function post(path: string, body: object, workspace = activeId) {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-workspace': workspace },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok && result.code === 'EMAIL_NOT_VERIFIED') throw new Error('verifyEmailNotice');
    if (!response.ok && path === '/api/auth/reset-password' && result.code === 'INVALID_TOKEN')
      throw new Error('invalidResetLink');
    if (!response.ok) throw new Error(path.startsWith('/api/auth/') ? 'signInError' : result.error);
    return result;
  }

  function submit(event: FormEvent<HTMLFormElement>, operation: (form: FormData) => Promise<void>) {
    event.preventDefault();
    void run(() => operation(new FormData(event.currentTarget)));
  }

  function open(id: string, nextOpportunity = '') {
    setSelected(id);
    setView('inbox');
    setOpportunity(nextOpportunity);
    setQuote(undefined);
    setNote(false);
  }

  const language = (
    <button
      className="quiet"
      onClick={() => {
        const next = locale === 'en' ? 'ar' : 'en';
        setLocale(next);
        localStorage.setItem('crm:locale', next);
      }}
    >
      {t.language}
    </button>
  );
  const status = (
    <p
      className={
        feedback &&
        ![
          'saved',
          'positive',
          'verifyEmailNotice',
          'resetLinkNotice',
          'passwordUpdated',
          'otherSessionsRevoked',
        ].includes(feedback)
          ? 'notice warning'
          : 'notice'
      }
      role="status"
    >
      {feedback ? t[feedback] : busy ? t.loading : ''}
    </p>
  );

  if (mfa)
    return (
      <main className="entry">
        <form
          className="card stack"
          onSubmit={(event) =>
            submit(event, async (fields) => {
              if (mfa === 'mfaSignIn') {
                await post('/api/auth/sign-out', {});
                setSnapshot(null);
                setMfa(undefined);
                return;
              }
              if (mfa === 'mfaRequired' && !authenticator) {
                const result = await post('/api/auth/two-factor/enable', {
                  password: fields.get('password'),
                });
                const key = new URL(result.totpURI).searchParams.get('secret');
                if (!key) throw new Error('unavailable');
                setAuthenticator({ key, backupCodes: result.backupCodes });
                return;
              }
              const code = String(fields.get('code')).trim();
              const method =
                mfa === 'challenge' && !/^\d{6}$/.test(code) ? 'verify-backup-code' : 'verify-totp';
              await post(`/api/auth/two-factor/${method}`, { code });
              setAuthenticator(undefined);
              setMfa(undefined);
              await refresh(activeId);
            })
          }
        >
          <h1>{mfa === 'challenge' ? t.mfaVerify : t[mfa]}</h1>
          {authenticator && (
            <>
              <p>{t.mfaKey}</p>
              <code dir="ltr" aria-label={t.mfaKey}>
                {authenticator.key}
              </code>
              <p>{t.mfaRecoveryCodes}</p>
              <ul dir="ltr">
                {authenticator.backupCodes.map((code) => (
                  <li key={code}>{code}</li>
                ))}
              </ul>
            </>
          )}
          {mfa === 'mfaRequired' && !authenticator ? (
            <label>
              {t.password}
              <input name="password" type="password" autoComplete="current-password" required />
            </label>
          ) : (
            mfa !== 'mfaSignIn' && (
              <label>
                {t.mfaCode}
                <input name="code" autoComplete="one-time-code" required />
              </label>
            )
          )}
          <button className="primary" disabled={busy}>
            {mfa === 'mfaSignIn'
              ? t.signOut
              : mfa === 'mfaRequired' && !authenticator
                ? t.mfaRequired
                : t.mfaVerify}
          </button>
          {status}
        </form>
      </main>
    );

  if (snapshot === undefined)
    return (
      <main className="entry">
        <h1>{t.brand}</h1>
        <p>{feedback ? t[feedback] : t.loading}</p>
      </main>
    );
  if (snapshot === null || resetToken)
    return (
      <main className="entry">
        <header>
          <span className="wordmark">{t.brand}</span>
          {language}
        </header>
        <div className="entry-grid">
          <div>
            <span className="flag">{t.demo}</span>
            <h1>{t.loginTitle}</h1>
            <p className="intro">{t.loginText}</p>
          </div>
          <form
            className="card stack"
            key={resetToken ? 'reset' : requestingReset ? 'recover' : signup ? 'signup' : 'signin'}
            onSubmit={(event) =>
              submit(event, async (fields) => {
                if (resetToken) {
                  await post('/api/auth/reset-password', {
                    token: resetToken,
                    newPassword: fields.get('password'),
                  });
                  setResetToken(undefined);
                  setRequestingReset(false);
                  await refresh();
                  setFeedback('passwordUpdated');
                  return;
                }
                if (requestingReset) {
                  await post('/api/auth/request-password-reset', {
                    email: fields.get('email'),
                    redirectTo: `${location.origin}/?reset=1`,
                  });
                  setRequestingReset(false);
                  setFeedback('resetLinkNotice');
                  return;
                }
                const result = await post(
                  `/api/auth/${signup ? 'sign-up' : 'sign-in'}/email`,
                  Object.fromEntries(fields),
                );
                if (result.twoFactorRedirect) {
                  setMfa('challenge');
                  return;
                }
                if (signup && emailRecovery) {
                  setSignup(false);
                  setFeedback('verifyEmailNotice');
                  return;
                }
                await refresh();
              })
            }
          >
            <h2>
              {resetToken ? t.newPassword : requestingReset ? t.forgotPassword : signup ? t.signUp : t.signIn}
            </h2>
            {signup && !requestingReset && !resetToken && (
              <label>
                {t.name}
                <input name="name" autoComplete="name" maxLength={140} required />
              </label>
            )}
            {!resetToken && (
              <label>
                {t.email}
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder={t.exampleEmail}
                  maxLength={254}
                  required
                />
              </label>
            )}
            {!requestingReset && (
              <label>
                {resetToken ? t.newPassword : t.password}
                <input
                  name="password"
                  type="password"
                  autoComplete={signup || resetToken ? 'new-password' : 'current-password'}
                  minLength={12}
                  maxLength={128}
                  required
                />
              </label>
            )}
            {signup && !requestingReset && !resetToken && <p className="muted small">{t.synthetic}</p>}
            <button className="primary" disabled={busy}>
              {resetToken
                ? t.saveNewPassword
                : requestingReset
                  ? t.sendResetLink
                  : signup
                    ? t.signUp
                    : t.signIn}
            </button>
            <button
              className="quiet"
              disabled={busy}
              type="button"
              onClick={() => {
                if (requestingReset || resetToken) {
                  setRequestingReset(false);
                  setResetToken(undefined);
                  setSignup(false);
                } else setSignup(!signup);
              }}
            >
              {requestingReset || resetToken || signup ? t.signIn : t.signUp}
            </button>
            {emailRecovery && !signup && !requestingReset && !resetToken && (
              <button
                className="quiet"
                disabled={busy}
                type="button"
                onClick={() => setRequestingReset(true)}
              >
                {t.forgotPassword}
              </button>
            )}
            {status}
          </form>
        </div>
      </main>
    );

  if (invitation)
    return (
      <main className="entry">
        <header>
          <span className="wordmark">{t.brand}</span>
          {language}
        </header>
        <section className="card stack setup">
          <h1>{t.accept}</h1>
          <span className="flag">{t.demo}</span>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await post(
                  '/api/workspace',
                  { action: 'join', token: invitation.token },
                  invitation.workspace,
                );
                await refresh(invitation.workspace);
                setInvitation(undefined);
              })
            }
          >
            {t.accept}
          </button>
          <button className="quiet" disabled={busy} onClick={() => setInvitation(undefined)}>
            {t.cancel}
          </button>
          {status}
        </section>
      </main>
    );

  if (setup || !snapshot.active)
    return (
      <main className="entry">
        <header>
          <span className="wordmark">{t.brand}</span>
          {language}
        </header>
        <form
          className="card stack setup"
          onSubmit={(event) =>
            submit(event, async (fields) => {
              const created = await post('/api/workspace', {
                action: 'create',
                locale,
                ...Object.fromEntries(fields),
              });
              setSelected('');
              await refresh(created.id);
              setSetup(false);
              setView('today');
            })
          }
        >
          <span className="flag">{t.demo}</span>
          <h1>{t.setup}</h1>
          <label>
            {t.business}
            <input name="name" required maxLength={140} />
          </label>
          <label>
            {t.template}
            <select name="template">
              <option value="blank">{t.blank}</option>
              <option value="education">{t.education}</option>
              <option value="retail">{t.retail}</option>
            </select>
          </label>
          <label>
            {t.currency}
            <select name="currency" defaultValue="USD">
              {Intl.supportedValuesOf('currency').map((code) => (
                <option key={code}>{code}</option>
              ))}
            </select>
          </label>
          <label>
            {t.timeZone}
            <select name="timeZone" defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone}>
              {timeZones.map((zone) => (
                <option key={zone}>{zone}</option>
              ))}
            </select>
          </label>
          <button className="primary" disabled={busy}>
            {t.create}
          </button>
          {setup && (
            <button className="quiet" type="button" onClick={() => setSetup(false)}>
              {t.cancel}
            </button>
          )}
          {!setup && (
            <button
              className="quiet"
              type="button"
              onClick={() =>
                void run(async () => {
                  await post('/api/auth/sign-out', {});
                  setSnapshot(null);
                })
              }
            >
              {t.signOut}
            </button>
          )}
          {status}
        </form>
      </main>
    );

  const {
    active,
    workspaces,
    conversations,
    messages,
    opportunities,
    tasks,
    products,
    orders,
    summary,
    staff,
    losses,
    escalationAlerts,
    escalationPolicy,
  } = snapshot;
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
  const conversation = conversations.find(({ id }) => id === selected);
  const timeline = messages.filter(({ conversation_id }) => conversation_id === selected);
  const latestMessage = timeline.at(-1)?.id ?? '';
  const reviewDraft = !!draft && draftBase !== latestMessage;
  const deals = opportunities.filter(({ conversation_id }) => conversation_id === selected);
  const deal = deals.find(({ id }) => id === opportunity) ?? deals[0];
  const dealTasks = tasks.filter(({ opportunity_id }) => opportunity_id === deal?.id);
  const reminderAssignees = staff
    .filter(
      (person) =>
        person.role === 'owner' ||
        person.role === 'manager' ||
        (person.role === 'agent' && person.user_id === conversation?.assignee),
    )
    .map((person) => (
      <option value={person.user_id} key={person.user_id}>
        {person.name}
      </option>
    ));
  const now = Date.now();
  const assignedTasks = tasks.filter(({ status }) => status === 'scheduled');
  const overdue = assignedTasks.filter(({ due_at }) => Date.parse(due_at) <= now);
  const due = assignedTasks.filter(({ due_at }) => Date.parse(due_at) > now);
  const unpaid = opportunities.filter(({ stage }) => stage === 'Awaiting payment');
  const unanswered = conversations.filter(
    ({ id }) =>
      messages.filter((row) => row.conversation_id === id && row.direction !== 'note').at(-1)?.direction ===
      'incoming',
  );
  const money = (amount: number, currency: string) => {
    const format = new Intl.NumberFormat(locale, { style: 'currency', currency });
    return format.format(amount / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
  };
  const date = (iso: string) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: active.time_zone,
    }).format(new Date(iso));
  const matches = (value: string) =>
    value.toLocaleLowerCase(locale).includes(search.trim().toLocaleLowerCase(locale));
  const results = conversations.filter(({ name, phone }) => matches(`${name} ${phone ?? ''}`));
  const taskRows = (items: typeof tasks) =>
    items.flatMap((task) => {
      const deal = opportunities.find(({ id }) => id === task.opportunity_id);
      return deal
        ? [
            {
              key: task.id,
              id: deal.conversation_id,
              opportunity: deal.id,
              detail: `${task.note} · ${date(task.due_at)}`,
            },
          ]
        : [];
    });
  const filtered = {
    all: conversations.map(({ id }) => ({ key: id, id, opportunity: '', detail: t.original })),
    unread: unanswered.map(({ id }) => ({ key: id, id, opportunity: '', detail: t.original })),
    followups: taskRows(overdue),
    due: taskRows(due),
    awaiting: unpaid.map((deal) => ({
      key: deal.id,
      id: deal.conversation_id,
      opportunity: deal.id,
      detail: deal.name,
    })),
  };
  const queue = filtered[filter].flatMap((row) => {
    const contact = conversations.find(({ id }) => id === row.id);
    return contact && matches(`${contact.name} ${contact.phone ?? ''} ${row.detail}`)
      ? [{ ...row, name: contact.name }]
      : [];
  });
  const alerts = taskRows(overdue.filter(({ notified_at }) => notified_at !== null));
  const order = orders.find(({ ref }) => ref === checkout);
  const pending = orders.filter(({ opportunity_id }) => opportunity_id === deal?.id);
  const work = [
    { key: 'unread', count: unanswered.length },
    { key: 'followups', count: overdue.length },
    { key: 'due', count: due.length },
    { key: 'awaiting', count: unpaid.length },
  ] as const;
  const write = async (action: object) => {
    await post('/api/workspace', action);
    await refresh(activeId);
    setFeedback('saved');
  };
  const labelForLoss = (reason: string) => {
    const key = lossReasons[reason as keyof typeof lossReasons];
    return key ? t[key] : reason;
  };

  return (
    <div className="shell">
      <aside className="nav">
        <span className="wordmark">{t.brand}</span>
        <label>
          {t.workspace}
          <select
            value={activeId}
            disabled={busy}
            onChange={(event) => {
              const id = event.target.value;
              void run(async () => {
                setSelected('');
                setOpportunity('');
                setQuote(undefined);
                setCheckout('');
                setFilter('all');
                setSearch('');
                setInviteLink('');
                await refresh(id);
                setView('today');
              });
            }}
          >
            {workspaces.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <nav aria-label={t.workspace}>
          {(['today', 'inbox', 'customers'] as const).map((part) => (
            <button
              key={part}
              aria-current={view === part ? 'page' : undefined}
              disabled={busy}
              onClick={() => {
                setView(part);
                if (part === 'inbox') setFilter('all');
              }}
            >
              {t[part]}
            </button>
          ))}
        </nav>
        <div className="nav-footer">
          <button disabled={busy} onClick={() => setSetup(true)}>
            {t.newWorkspace}
          </button>
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await post('/api/auth/revoke-other-sessions', {});
                setFeedback('otherSessionsRevoked');
              })
            }
          >
            {t.signOutOthers}
          </button>
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await post('/api/auth/sign-out', {});
                localStorage.removeItem('crm:active');
                for (const key of Object.keys(localStorage))
                  if (key.startsWith('crm:draft:')) localStorage.removeItem(key);
                setSnapshot(null);
                setSelected('');
                setCheckout('');
                setSearch('');
                setFilter('all');
                setInviteLink('');
              })
            }
          >
            {t.signOut}
          </button>
        </div>
      </aside>
      <main className="content">
        <header className="top">
          <div>
            <div className="muted">{active.name}</div>
            <h1>{t[view]}</h1>
          </div>
          <div className="top-actions">
            <span className="flag">{t.demo}</span>
            {language}
            <button
              className="quiet"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await refresh(activeId);
                })
              }
            >
              {t.refreshing}
            </button>
          </div>
        </header>
        {status}
        {order && (
          <section className="card checkout" aria-label={t.checkPayment}>
            <div>
              <h2>{t.checkPayment}</h2>
              <p>
                {order.name} · <bdi>{money(order.amount, order.currency)}</bdi>
              </p>
              <p className="muted">{t.sandbox}</p>
            </div>
            <div className="row">
              {order.status === 'awaiting' && ['owner', 'manager'].includes(active.role) && (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => {
                    if (!confirm(t.testConfirm)) return;
                    void run(async () => {
                      const result = await post('/api/workspace', {
                        action: 'sandbox-payment',
                        ref: order.ref,
                      });
                      const state = await refresh(activeId);
                      setFeedback(
                        result.status === 'applied' ||
                          state?.orders?.some((item) => item.ref === order.ref && item.settled_at)
                          ? 'positive'
                          : 'paymentPending',
                      );
                    });
                  }}
                >
                  {t.testPayment}
                </button>
              )}
              <button className="quiet" onClick={() => setCheckout('')}>
                {t.cancel}
              </button>
            </div>
          </section>
        )}
        {view === 'today' && (
          <>
            <p className="intro">{t.intro}</p>
            <div className="metrics">
              {work.map(({ key, count }) => (
                <button
                  key={key}
                  className="metric"
                  disabled={busy}
                  onClick={() => {
                    setFilter(key);
                    setSelected('');
                    setSearch('');
                    setView('inbox');
                  }}
                >
                  <span>{t[key]}</span>
                  <strong>{new Intl.NumberFormat(locale).format(count)}</strong>
                </button>
              ))}
            </div>
            <section className="card priority">
              <h2>{t.unread}</h2>
              {unanswered.length ? (
                unanswered.map((row) => (
                  <div className="list-row" key={row.id}>
                    <div>
                      <strong>{row.name}</strong>
                      <p className="muted">
                        {messages.filter(({ conversation_id }) => conversation_id === row.id).at(-1)?.text}
                      </p>
                    </div>
                    <button
                      className="quiet"
                      onClick={() => {
                        setFilter('all');
                        open(row.id);
                      }}
                    >
                      {t.open}
                    </button>
                  </div>
                ))
              ) : (
                <p className="muted">{t.noItems}</p>
              )}
            </section>
            {alerts.length > 0 && (
              <section className="card priority">
                <h2>{t.reminderAlerts}</h2>
                {alerts.map((row) => (
                  <div className="list-row" key={row.key}>
                    <span>{row.detail}</span>
                    <button
                      className="quiet"
                      onClick={() => {
                        setFilter('followups');
                        open(row.id, row.opportunity);
                      }}
                    >
                      {t.open}
                    </button>
                  </div>
                ))}
              </section>
            )}
            {escalationAlerts.length > 0 && (
              <section className="card priority" aria-labelledby="escalation-alerts">
                <h2 id="escalation-alerts">{t.escalationAlerts}</h2>
                {escalationAlerts.map(({ conversation_id, name, kind, alerted_at }) => (
                  <div className="list-row" key={conversation_id}>
                    <div>
                      <strong>{name}</strong>
                      <div className="muted small">
                        {kind === 'escalation' ? t.managerEscalation : t.responseWarning} · {date(alerted_at)}
                      </div>
                    </div>
                    <button
                      className="quiet"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const current = await refresh(activeId);
                          if (
                            !current?.active ||
                            !current.conversations.some(({ id }) => id === conversation_id)
                          )
                            throw new Error('changed');
                          setFilter('all');
                          open(conversation_id);
                        })
                      }
                    >
                      {t.open}
                    </button>
                  </div>
                ))}
              </section>
            )}
            {(active.role === 'owner' || active.role === 'manager') && (
              <Reporting key={`reporting:${activeId}`} workspace={activeId} locale={locale} />
            )}
            {losses.length > 0 && (
              <details className="card">
                <summary>{t.lossReasons}</summary>
                {losses.map((row) => (
                  <div className="list-row" key={row.reason}>
                    <span>{labelForLoss(row.reason)}</span>
                    <span>
                      {row.total} · {t.recovered} {row.recovered}
                    </span>
                  </div>
                ))}
              </details>
            )}
            <section className="card sales">
              <h2>{t.paid}</h2>
              <strong className="total">{summary.sales}</strong>
              <p className="muted">
                {t.net} <bdi>{money(summary.net, active.currency)}</bdi>
              </p>
              {orders
                .filter(({ settled_at }) => settled_at)
                .map((row) => (
                  <div className="list-row" key={row.ref}>
                    <span>{row.name}</span>
                    <bdi>{money(row.amount - row.refunded, row.currency)}</bdi>
                  </div>
                ))}
              {active.role === 'owner' && (
                <button
                  className="quiet"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const response = await fetch('/api/exports/sales', {
                        method: 'POST',
                        headers: { 'x-workspace': activeId },
                      });
                      if (!response.ok) throw new Error((await response.json()).error);
                      const url = URL.createObjectURL(await response.blob());
                      const link = document.createElement('a');
                      link.href = url;
                      link.download = 'settled-sales.csv';
                      link.click();
                      setTimeout(() => URL.revokeObjectURL(url), 1000);
                    })
                  }
                >
                  {t.exportSales}
                </button>
              )}
            </section>
            {active.role === 'owner' && (
              <Billing
                key={`billing:${activeId}`}
                workspace={activeId}
                locale={locale}
                timeZone={active.time_zone}
              />
            )}
            {escalationPolicy && (
              <details className="card">
                <summary>{t.escalationSettings}</summary>
                <form
                  className="stack"
                  key={`${activeId}:${JSON.stringify(escalationPolicy)}`}
                  onSubmit={(event) =>
                    submit(event, (fields) =>
                      write({
                        action: 'escalation-policy',
                        policy: {
                          hours: weekdays
                            .filter((day) => fields.has(`working-${day}`))
                            .map((day) => ({
                              day,
                              opens: fields.get(`opens-${day}`),
                              closes: fields.get(`closes-${day}`),
                            })),
                          holidays: String(fields.get('holidays')).split(/\s+/).filter(Boolean),
                          warningMinutes: Number(fields.get('warningMinutes')),
                          escalationMinutes: Number(fields.get('escalationMinutes')),
                        },
                      }),
                    )
                  }
                >
                  <p className="muted small">{t.workHourHelp}</p>
                  <div className="schedule-grid">
                    {weekdays.map((day) => {
                      const shift = escalationPolicy.hours.find((item) => item.day === day);
                      return (
                        <fieldset className="stack workday" key={day}>
                          <legend>{weekday.format(new Date(Date.UTC(2026, 0, day + 4)))}</legend>
                          <label className="toggle">
                            <input name={`working-${day}`} type="checkbox" defaultChecked={!!shift} />
                            {t.workingDay}
                          </label>
                          <label>
                            {t.opensAt}
                            <input
                              name={`opens-${day}`}
                              type="time"
                              dir="ltr"
                              defaultValue={shift?.opens ?? '09:00'}
                            />
                          </label>
                          <label>
                            {t.closesAt}
                            <input
                              name={`closes-${day}`}
                              type="time"
                              dir="ltr"
                              defaultValue={shift?.closes ?? '17:00'}
                            />
                          </label>
                        </fieldset>
                      );
                    })}
                  </div>
                  <label>
                    {t.holidayDates}
                    <textarea name="holidays" dir="ltr" defaultValue={escalationPolicy.holidays.join('\n')} />
                  </label>
                  <label>
                    {t.warningMinutes}
                    <input
                      name="warningMinutes"
                      type="number"
                      min={1}
                      max={1440}
                      required
                      defaultValue={escalationPolicy.warningMinutes}
                    />
                  </label>
                  <label>
                    {t.escalationMinutes}
                    <input
                      name="escalationMinutes"
                      type="number"
                      min={2}
                      max={1440}
                      required
                      defaultValue={escalationPolicy.escalationMinutes}
                    />
                  </label>
                  <button className="primary" disabled={busy}>
                    {t.saveEscalationSettings}
                  </button>
                </form>
              </details>
            )}
            {active.role === 'owner' && (
              <SavedReplies key={`saved:${activeId}`} workspace={activeId} locale={locale} manage />
            )}
            {active.role === 'owner' && (
              <details className="card">
                <summary>{t.team}</summary>
                <form
                  className="stack"
                  onSubmit={(event) =>
                    submit(event, async (fields) => {
                      const created = await post('/api/workspace', {
                        action: 'invite',
                        ...Object.fromEntries(fields),
                      });
                      setInviteLink(created.url);
                    })
                  }
                >
                  <label>
                    {t.email}
                    <input
                      type="email"
                      autoComplete="off"
                      name="email"
                      required
                      placeholder={t.exampleEmail}
                    />
                  </label>
                  <label>
                    {t.role}
                    <select name="role">
                      <option value="agent">{t.agent}</option>
                      <option value="manager">{t.manager}</option>
                      <option value="finance">{t.finance}</option>
                    </select>
                  </label>
                  <button className="primary" disabled={busy}>
                    {t.invite}
                  </button>
                  {inviteLink && (
                    <label>
                      {t.invitation}
                      <input
                        value={inviteLink}
                        readOnly
                        dir="ltr"
                        onFocus={(event) => event.target.select()}
                      />
                    </label>
                  )}
                </form>
                {staff.map((person) => (
                  <div className="list-row" key={person.user_id}>
                    <span>
                      {person.name} · {t[person.role]}
                    </span>
                    {person.role !== 'owner' && (
                      <button
                        className="quiet"
                        disabled={busy}
                        onClick={() => {
                          if (confirm(t.revokeConfirm))
                            void run(() => write({ action: 'revoke', member: person.user_id }));
                        }}
                      >
                        {t.revoke}
                      </button>
                    )}
                  </div>
                ))}
              </details>
            )}
            {active.role === 'owner' && (
              <details className="card">
                <summary>{t.timeZone}</summary>
                <form
                  className="stack"
                  onSubmit={(event) =>
                    submit(event, async (fields) => {
                      await write({ action: 'time-zone', timeZone: fields.get('timeZone') });
                    })
                  }
                >
                  <label>
                    {t.timeZone}
                    <select name="timeZone" key={active.time_zone} defaultValue={active.time_zone}>
                      {[...new Set([active.time_zone, ...timeZones])].map((zone) => (
                        <option key={zone}>{zone}</option>
                      ))}
                    </select>
                  </label>
                  <button disabled={busy} className="primary">
                    {t.saveTimeZone}
                  </button>
                </form>
              </details>
            )}
          </>
        )}
        {view === 'customers' && (
          <div className="customer-grid">
            <section className="card stack">
              <h2>{t.customers}</h2>
              <label>
                {t.search}
                <input value={search} onChange={(event) => setSearch(event.target.value)} />
              </label>
              {results.map((row) => (
                <div className="list-row" key={row.id}>
                  <div>
                    <strong>{row.name}</strong>
                    <p dir="ltr" className="phone muted">
                      {row.phone}
                    </p>
                  </div>
                  <button
                    className="quiet"
                    onClick={() => {
                      setFilter('all');
                      open(row.id);
                    }}
                  >
                    {t.open}
                  </button>
                </div>
              ))}
              {!results.length && <p className="muted">{t.empty}</p>}
            </section>
            <section className="card stack">
              <h2>{t.catalogue}</h2>
              {active.role === 'owner' && (
                <CatalogueImport
                  key={activeId}
                  workspace={activeId}
                  locale={locale}
                  onImported={async () => {
                    await refresh(activeId);
                  }}
                />
              )}
              {products.map((row) => (
                <div key={row.id} className="list-row">
                  <span>{row.name}</span>
                  <bdi>{money(row.amount, row.currency)}</bdi>
                </div>
              ))}
              {active.role === 'owner' && (
                <details>
                  <summary>{t.addProduct}</summary>
                  <form
                    className="stack"
                    onSubmit={(event) =>
                      submit(event, async (fields) => {
                        await write({
                          action: 'product',
                          sku: fields.get('sku'),
                          name: fields.get('name'),
                          amount: Number(fields.get('amount')),
                        });
                      })
                    }
                  >
                    <label>
                      {t.sku}
                      <input required name="sku" maxLength={140} />
                    </label>
                    <label>
                      {t.name}
                      <input required name="name" maxLength={140} />
                    </label>
                    <label>
                      {t.minor}
                      <input required name="amount" type="number" min="1" max="1000000000" />
                    </label>
                    <button disabled={busy} className="primary">
                      {t.saveProduct}
                    </button>
                  </form>
                </details>
              )}
            </section>
          </div>
        )}
        {view === 'inbox' && (
          <div className={`inbox ${conversation ? 'has-selection' : ''}`}>
            <section className="card queue stack">
              <h2>{filter === 'all' ? t.queue : t[filter]}</h2>
              <label>
                {t.search}
                <input value={search} onChange={(event) => setSearch(event.target.value)} />
              </label>
              {filter !== 'all' && (
                <button className="quiet" onClick={() => setFilter('all')}>
                  {t.all}
                </button>
              )}
              {queue.map((row) => (
                <button
                  className="thread-link"
                  onClick={() => open(row.id, row.opportunity)}
                  aria-pressed={row.id === selected && (!row.opportunity || row.opportunity === opportunity)}
                  key={row.key}
                >
                  <strong>{row.name}</strong>
                  <span className="muted">{row.detail}</span>
                </button>
              ))}
              {!queue.length && <p className="muted">{t.empty}</p>}
            </section>
            {!conversation ? (
              <section className="card empty">
                <h2>{t.choose}</h2>
              </section>
            ) : (
              <>
                <section className="card thread">
                  <div className="thread-head">
                    <button className="quiet only-mobile" onClick={() => setSelected('')}>
                      {t.back}
                    </button>
                    <h2>{conversation.name}</h2>
                    <div className="muted">{t.original}</div>
                  </div>
                  <ol aria-label={t.queue} className="timeline">
                    {timeline.map((message) => (
                      <li key={message.id} className={message.direction}>
                        {message.direction === 'note' && <strong className="small">{t.note}</strong>}
                        <p dir="auto">{message.text}</p>
                        <time dateTime={message.created_at}>{date(message.created_at)}</time>
                      </li>
                    ))}
                  </ol>
                  <Attachments
                    key={`${activeId}:${selected}`}
                    workspace={activeId}
                    conversation={selected}
                    locale={locale}
                  />
                  <SavedReplies
                    key={`saved:${activeId}:${selected}`}
                    workspace={activeId}
                    locale={locale}
                    onInsert={(reply) => {
                      const next = draft ? `${draft}\n\n${reply}` : reply;
                      if (next.length > 4000) return false;
                      edit(next);
                    }}
                  />
                  <div className="thread-files">
                    <Consent
                      key={`consent:${activeId}:${selected}`}
                      workspace={activeId}
                      conversation={selected}
                      locale={locale}
                      timeZone={active.time_zone}
                    />
                  </div>
                  <form
                    className="stack compose"
                    onSubmit={(event) =>
                      submit(event, async () => {
                        if (reviewDraft) throw new Error('changed');
                        await write({
                          action: 'reply',
                          conversation: selected,
                          text: draft,
                          lastMessage: draftBase || null,
                          request: crypto.randomUUID(),
                          private: note,
                        });
                        edit('');
                      })
                    }
                  >
                    <label className="toggle">
                      <input
                        type="checkbox"
                        checked={note}
                        onChange={(event) => setNote(event.target.checked)}
                      />
                      {t.note}
                    </label>
                    <label>
                      {note ? t.note : t.compose}
                      <textarea
                        value={draft}
                        dir="auto"
                        onChange={(event) => edit(event.target.value)}
                        maxLength={4000}
                        required
                        rows={4}
                      />
                    </label>
                    {reviewDraft && (
                      <>
                        {feedback !== 'changed' && (
                          <p className="notice warning" role="status">
                            {t.changed}
                          </p>
                        )}
                        <button
                          className="quiet"
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            localStorage.setItem(draftBaseKey, latestMessage);
                            setDraft({ text: draft, base: latestMessage });
                            setFeedback(undefined);
                          }}
                        >
                          {t.reviewLatest}
                        </button>
                      </>
                    )}
                    <button
                      disabled={busy || !draft.trim() || reviewDraft}
                      className={note ? 'quiet' : 'primary'}
                    >
                      {note ? t.saveNote : t.send}
                    </button>
                  </form>
                </section>
                <section className="card context stack">
                  <h2>{t.offers}</h2>
                  {staff.length > 1 && (
                    <form
                      className="stack"
                      key={conversation.assignee}
                      onSubmit={(event) =>
                        submit(event, async (fields) => {
                          await write({
                            action: 'assign',
                            conversation: selected,
                            member: fields.get('member'),
                          });
                        })
                      }
                    >
                      <label>
                        {t.assignee}
                        <select name="member" defaultValue={conversation.assignee}>
                          {staff
                            .filter(({ role }) => role !== 'finance')
                            .map((person) => (
                              <option key={person.user_id} value={person.user_id}>
                                {person.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <button className="quiet" disabled={busy}>
                        {t.assign}
                      </button>
                    </form>
                  )}
                  <details>
                    <summary>{t.addDeal}</summary>
                    <form
                      className="stack"
                      onSubmit={(event) =>
                        submit(event, async (fields) => {
                          const created = await post('/api/workspace', {
                            action: 'opportunity',
                            conversation: selected,
                            name: fields.get('name'),
                          });
                          setOpportunity(created.id);
                          setQuote(undefined);
                          await refresh(activeId);
                        })
                      }
                    >
                      <label>
                        {t.dealName}
                        <input name="name" required maxLength={140} />
                      </label>
                      <button className="primary" disabled={busy}>
                        {t.addDeal}
                      </button>
                    </form>
                  </details>
                  {!deal ? (
                    <p className="muted">{t.noOffer}</p>
                  ) : (
                    <>
                      <label>
                        {t.deal}
                        <select
                          value={deal.id}
                          onChange={(event) => {
                            setOpportunity(event.target.value);
                            setQuote(undefined);
                          }}
                        >
                          {deals.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <span className="flag">{t[stages[deal.stage]]}</span>
                      {deal.stage === 'New' && (
                        <button
                          className="quiet"
                          disabled={busy}
                          onClick={() =>
                            void run(() =>
                              write({ action: 'stage', opportunity: deal.id, stage: 'Interested' }),
                            )
                          }
                        >
                          {t.markInterested}
                        </button>
                      )}
                      {deal.stage === 'Lost' ? (
                        <>
                          {deal.lost_reason && (
                            <p className="small muted">
                              {t.lossReason} · {labelForLoss(deal.lost_reason)}
                            </p>
                          )}
                          <button
                            className="quiet"
                            disabled={busy}
                            onClick={() =>
                              void run(() =>
                                write({ action: 'stage', opportunity: deal.id, stage: 'Interested' }),
                              )
                            }
                          >
                            {t.reopen}
                          </button>
                        </>
                      ) : (
                        !['Paid', 'Fulfilled'].includes(deal.stage) && (
                          <details>
                            <summary>{t.markLost}</summary>
                            <form
                              className="stack"
                              onSubmit={(event) => {
                                if (!confirm(t.confirmLoss)) {
                                  event.preventDefault();
                                  return;
                                }
                                submit(event, async (fields) =>
                                  write({
                                    action: 'stage',
                                    opportunity: deal.id,
                                    stage: 'Lost',
                                    reason: fields.get('reason'),
                                  }),
                                );
                              }}
                            >
                              <label>
                                {t.lossReason}
                                <select name="reason">
                                  {Object.entries(lossReasons).map(([key, label]) => (
                                    <option value={key} key={key}>
                                      {t[label]}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <button className="quiet" disabled={busy}>
                                {t.markLost}
                              </button>
                            </form>
                          </details>
                        )
                      )}
                      <form
                        className="stack"
                        onSubmit={(event) =>
                          submit(event, async (fields) => {
                            const checked = await post('/api/workspace', {
                              action: 'quote',
                              opportunity: deal.id,
                              product: fields.get('product'),
                            });
                            setQuote(checked);
                            await refresh(activeId);
                          })
                        }
                      >
                        <label>
                          {t.product}
                          <select name="product" required>
                            {products.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name} · {money(item.amount, item.currency)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          className="primary"
                          disabled={
                            busy || !products.length || ['Lost', 'Paid', 'Fulfilled'].includes(deal.stage)
                          }
                        >
                          {t.quote}
                        </button>
                      </form>
                      {quote && (
                        <div className="offer">
                          <strong>{quote.offer.name}</strong>
                          <p>
                            <bdi>{money(quote.offer.amount, quote.offer.currency)}</bdi>
                          </p>
                          <button
                            className="quiet"
                            onClick={() => {
                              const line =
                                locale === 'ar'
                                  ? `عرضك: ${quote.offer.name} بسعر ${money(quote.offer.amount, quote.offer.currency)}.`
                                  : `Your offer: ${quote.offer.name} for ${money(quote.offer.amount, quote.offer.currency)}.`;
                              edit([draft.trim(), line, quote.url].filter(Boolean).join('\n'));
                              setNote(false);
                            }}
                          >
                            {t.copyDraft}
                          </button>
                        </div>
                      )}
                      {pending.map((item) => (
                        <button className="quiet" key={item.ref} onClick={() => setCheckout(item.ref)}>
                          {t.showCheckout} · {item.name} · {item.settled_at ? t.paidStage : t.awaiting}
                        </button>
                      ))}
                      <details>
                        <summary>{t.staffTask}</summary>
                        <form
                          className="stack"
                          onSubmit={(event) =>
                            submit(event, async (fields) => {
                              await write({
                                action: 'followup',
                                opportunity: deal.id,
                                due: schedule === 'specific' ? fields.get('due') : schedule,
                                note: fields.get('note'),
                                assignedTo: fields.get('assignedTo') || undefined,
                              });
                            })
                          }
                        >
                          <label>
                            {t.chooseTime}
                            <select value={schedule} onChange={(event) => setSchedule(event.target.value)}>
                              <option value="specific">{t.specificTime}</option>
                              <option value="later-today">{t.laterToday}</option>
                              <option value="tomorrow">{t.tomorrow}</option>
                            </select>
                          </label>
                          {schedule === 'specific' && (
                            <label>
                              {t.time}
                              <input name="due" type="datetime-local" required />
                            </label>
                          )}
                          <p className="small muted">
                            <bdi>{active.time_zone}</bdi>
                          </p>
                          <label>
                            {t.taskNote}
                            <input name="note" required maxLength={4000} />
                          </label>
                          {reminderAssignees.length > 1 && (
                            <label>
                              {t.reminderOwner}
                              <select name="assignedTo">
                                <option value="">{t.me}</option>
                                {reminderAssignees}
                              </select>
                            </label>
                          )}
                          <button
                            disabled={busy || ['Lost', 'Paid', 'Fulfilled'].includes(deal.stage)}
                            className="primary"
                          >
                            {t.task}
                          </button>
                        </form>
                      </details>
                      {dealTasks.map((task) => (
                        <div className="reminder" key={task.id}>
                          <strong>{task.note}</strong>
                          <div className="small muted">
                            {date(task.due_at)} · {t[taskStates[task.status]]}
                            {staff.some(({ user_id }) => user_id === task.owner_id) &&
                              ` · ${staff.find(({ user_id }) => user_id === task.owner_id)?.name}`}
                          </div>
                          {task.status === 'scheduled' && (
                            <>
                              <details>
                                <summary>{t.reschedule}</summary>
                                <form
                                  className="stack"
                                  onSubmit={(event) =>
                                    submit(event, async (fields) => {
                                      await write({
                                        action: 'followup',
                                        opportunity: deal.id,
                                        task: task.id,
                                        due: fields.get('due'),
                                        note: task.note,
                                        assignedTo: fields.get('assignedTo') || undefined,
                                      });
                                    })
                                  }
                                >
                                  <label>
                                    {t.newTime}
                                    <input name="due" type="datetime-local" required />
                                  </label>
                                  {reminderAssignees.length > 1 && (
                                    <label>
                                      {t.reminderOwner}
                                      <select name="assignedTo">
                                        <option value="">{t.keepAssignee}</option>
                                        {reminderAssignees}
                                      </select>
                                    </label>
                                  )}
                                  <button className="quiet" disabled={busy}>
                                    {t.reschedule}
                                  </button>
                                </form>
                              </details>
                              <button
                                className="quiet"
                                disabled={busy}
                                onClick={() => void run(() => write({ action: 'complete', task: task.id }))}
                              >
                                {t.done}
                              </button>
                            </>
                          )}
                        </div>
                      ))}
                    </>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
