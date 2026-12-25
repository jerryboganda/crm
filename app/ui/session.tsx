'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import type { Snapshot } from '../../src/workspace';
import type { en } from '../language';
import { DeviceProvider } from './device';
import { ConfirmDialog, type Question } from './dialog';
import { Gate } from './gate';
import { useLive } from './live';
import { usePreferences, useText } from './preferences';
import { Refused } from './refused';
import { Shell } from './shell';
import { ThreadLoader } from './thread-line';
import { useTitleCount } from './title-count';
import { type Business, Wordmark } from './wordmark';

type Notice = keyof typeof en;
export type Ready = Snapshot & { active: NonNullable<Snapshot['active']> };
export type Flags = {
  /** The service sends mail, so people confirm an address and recover a password alone. */
  emailRecovery: boolean;
  /** No mail leaves. Owners and the operator hand over links. */
  links: boolean;
  signupOpen: boolean;
  demo: boolean;
  /** What a browser needs to accept notifications from this server. Null while the server has no keys. */
  push: string | null;
  /** The business whose own web address this is. The shared address has none. */
  place: Business | null;
};
export type MfaStep = 'mfaRequired' | 'mfaSignIn' | 'challenge';

const good: Notice[] = [
  'saved',
  'positive',
  'verifyEmailNotice',
  'resetLinkNotice',
  'passwordUpdated',
  'otherSessionsRevoked',
  'handedOver',
  'moved',
  'undone',
  'comparing',
  'paymentSentToReview',
  'accountLinked',
  'stockSaved',
  'siteStarts',
  'aiConnected',
  'reviewSettled',
  'planThanks',
  'dataCopyStarted',
  'dataReopened',
  'forgetStarted',
];
/** Refusals that mean this screen shows something old. */
const outdated = ['changed', 'contactChanged', 'alreadyTaken', 'ownedByOther'];
export const inboxPlace = 'crm:inbox';

type Session = {
  flags: Flags;
  snapshot: Snapshot | null;
  /** Changes after every write, so open records know to load again. */
  version: number;
  busy: boolean;
  notice?: Notice;
  /** The colleague that the message names. */
  owner?: string;
  bad: boolean;
  /** `undo` adds a button to the message that takes the change back. */
  notify: (notice?: Notice, undo?: () => void) => void;
  undo?: () => void;
  refresh: (workspace?: string) => Promise<Snapshot | undefined>;
  forget: () => void;
  run: (work: () => Promise<void>) => Promise<boolean>;
  submit: (event: FormEvent<HTMLFormElement>, work: (fields: FormData) => Promise<void>) => void;
  post: (path: string, body: object, workspace?: string) => Promise<any>;
  write: (action: object) => Promise<any>;
  ask: (question: Omit<Question, 'answer'>) => Promise<boolean>;
  setMfa: (step?: MfaStep) => void;
  /** Lists already fetched for this person and workspace, shown at once while a fresh copy loads. */
  cache: Map<string, unknown>;
};

const SessionContext = createContext<Session | null>(null);

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('The session is missing');
  return session;
}

export function useWorkspace() {
  const session = useSession();
  if (!session.snapshot?.active) throw new Error('No workspace is open');
  return { ...session, snapshot: session.snapshot as Ready, active: session.snapshot.active };
}

/** Isolates the currency in Arabic, where "US$" would otherwise read as "$US". */
export const joinMoney = (parts: Intl.NumberFormatPart[], locale: string) =>
  parts
    .map(({ type, value }) => (type === 'currency' && locale === 'ar' ? `\u2068${value}\u2069` : value))
    .join('');

const lengthOf = (value: number, unit: 'second' | 'minute' | 'hour' | 'day', locale: string) =>
  new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' }).format(value);

export function useFormats(timeZone: string) {
  const { locale } = usePreferences();
  return useMemo(
    () => ({
      /** A length someone chose, in the largest unit that holds it exactly. */
      duration: (minutes: number) =>
        minutes % 1440 === 0
          ? lengthOf(minutes / 1440, 'day', locale)
          : minutes % 60 === 0
            ? lengthOf(minutes / 60, 'hour', locale)
            : lengthOf(minutes, 'minute', locale),
      money(amount: number, currency: string) {
        const format = new Intl.NumberFormat(locale, { style: 'currency', currency });
        const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
        return joinMoney(format.formatToParts(amount / 10 ** digits), locale);
      },
      date: (iso: string) =>
        new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(
          new Date(iso),
        ),
      count: (value: number) => new Intl.NumberFormat(locale).format(value),
      /** A measured wait, to one decimal once it runs into hours. */
      wait: (seconds: number) =>
        seconds < 60
          ? lengthOf(Math.round(seconds), 'second', locale)
          : seconds < 3570
            ? lengthOf(Math.round(seconds / 60), 'minute', locale)
            : seconds < 172_800
              ? lengthOf(Math.round(seconds / 360) / 10, 'hour', locale)
              : lengthOf(Math.round(seconds / 8640) / 10, 'day', locale),
      since(iso: string) {
        const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
        return minutes < 60
          ? lengthOf(minutes, 'minute', locale)
          : minutes < 2880
            ? lengthOf(Math.floor(minutes / 60), 'hour', locale)
            : lengthOf(Math.floor(minutes / 1440), 'day', locale);
      },
    }),
    [locale, timeZone],
  );
}

/** `operator` marks the service console, which needs a sign-in but no open business. */
export function SessionProvider({
  flags,
  operator = false,
  children,
}: {
  flags: Flags;
  operator?: boolean;
  children: ReactNode;
}) {
  const t = useText();
  const router = useRouter();
  const path = usePathname();
  const [snapshot, setSnapshot] = useState<Snapshot | null>();
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [{ notice, undo, owner }, setMessage] = useState<{
    notice?: Notice;
    undo?: () => void;
    owner?: string;
  }>({});
  const setNotice = useCallback(
    (notice?: Notice, undo?: () => void, owner?: string) => setMessage(notice ? { notice, undo, owner } : {}),
    [],
  );
  const [mfa, setMfa] = useState<MfaStep>();
  const [question, setQuestion] = useState<Question>();
  const [cache] = useState(() => new Map<string, unknown>());
  const current = useRef('');
  const cached = useRef('');
  const turns = useRef({ asked: 0, shown: 0 });
  const texts = useRef(t);
  texts.current = t;

  const refresh = useCallback(
    async (workspace = current.current) => {
      const turn = ++turns.current.asked;
      const order = new URLSearchParams(window.location.search).get('checkout');
      const response = await fetch(`/api/workspace${order ? `?order=${encodeURIComponent(order)}` : ''}`, {
        headers: { 'x-workspace': workspace },
        cache: 'no-store',
      });
      if (response.status === 401) {
        cache.clear();
        setSnapshot(null);
        return;
      }
      const result = await response.json();
      if (!response.ok) {
        if (result.error === 'mfaSignIn') {
          setSnapshot(null);
          setMfa(result.error);
          return;
        }
        throw new Error(result.error);
      }
      const loaded: Snapshot = result;
      // Two loads can answer out of order, and the older one must not put old counts back.
      if (turn < turns.current.shown) return loaded;
      turns.current.shown = turn;
      const id = loaded.active?.id ?? '';
      if (id !== cached.current) cache.clear();
      cached.current = current.current = id;
      if (id) localStorage.setItem('crm:active', id);
      setSnapshot(loaded);
      setVersion((count) => count + 1);
      return loaded;
    },
    [cache],
  );

  const load = useCallback(async () => {
    setNotice(undefined);
    const asked = new URLSearchParams(window.location.search).get('workspace');
    // Whatever cannot be opened any more gives way to what this person had open, and that to any other.
    const last = localStorage.getItem('crm:active') ?? '';
    for (const business of new Set(!operator && asked ? [asked, last, ''] : [last, '']))
      try {
        return void (await refresh(business));
      } catch {}
    setNotice('loadError');
  }, [refresh, operator, setNotice]);

  useEffect(() => void load(), [load]);

  // A notification's address names its business. It may arrive while another one is open, or wait behind a sign-in.
  const asked = useSearchParams().get('workspace');
  const open = snapshot?.active?.id;
  const elsewhere = !operator && !!asked && !!open && asked !== open;
  const [stuck, setStuck] = useState(false);
  const goThere = useCallback(async () => {
    if (!asked || !open) return;
    setStuck(false);
    // Anything else that loads meanwhile must not bring the old business back.
    current.current = asked;
    try {
      await refresh(asked);
      sessionStorage.removeItem(inboxPlace);
    } catch (error) {
      current.current = open;
      if (!(error instanceof Error && error.message === 'denied')) return setStuck(true);
      setNotice('otherBusiness');
      router.replace('/today');
    }
  }, [asked, open, refresh, router, setNotice]);
  useEffect(() => {
    if (operator || !asked || !open) return;
    if (asked !== open) return void goThere();
    const address = new URL(window.location.href);
    address.searchParams.delete('workspace');
    window.history.replaceState(null, '', address);
  }, [operator, asked, open, goThere]);

  const chat = /^\/inbox\/([^/]+)/.exec(path)?.[1];
  // What the server counted while this page was hidden, until the page loads again.
  const [counted, setCounted] = useState<number>();
  useEffect(() => setCounted(undefined), [snapshot]);
  useTitleCount(
    snapshot?.active
      ? (counted ?? snapshot.notices.filter(({ conversation }) => conversation !== chat).length) +
          snapshot.linkNotices.length
      : 0,
  );

  useLive({
    workspace: snapshot?.active?.id ?? '',
    streams: snapshot?.active?.role !== 'finance',
    busy,
    // Access that ended takes its open records off the screen. A lost connection keeps them.
    look: () =>
      void refresh().catch((error) => {
        if (error instanceof Error && error.message === 'denied') void refresh('').catch(() => {});
      }),
    count: setCounted,
  });

  const run = useCallback(
    async (work: () => Promise<void>) => {
      setBusy(true);
      setNotice(undefined);
      try {
        await work();
        return true;
      } catch (error) {
        const key = error instanceof Error ? error.message : 'unavailable';
        if (key === 'mfaSignIn') setMfa(key);
        setNotice(
          !navigator.onLine ? 'offline' : Object.hasOwn(texts.current, key) ? (key as Notice) : 'unavailable',
          undefined,
          error instanceof Refused ? error.owner : undefined,
        );
        if (outdated.includes(key)) await refresh().catch(() => {});
        return false;
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  const post = useCallback(async (address: string, body: object, workspace = current.current) => {
    // A dropped line, or a page from something in between, is not an answer from this service.
    const lost = () => {
      throw new Error('noAnswer');
    };
    const response = await fetch(address, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-workspace': workspace },
      body: JSON.stringify(body),
    }).catch(lost);
    const result = await response.json().catch(lost);
    if (response.ok) return result;
    if (result.code === 'EMAIL_NOT_VERIFIED') throw new Error('verifyEmailNotice');
    if (result.code === 'INVITATION_REQUIRED') throw new Error('invitationRequired');
    if (address === '/api/auth/reset-password' && result.code === 'INVALID_TOKEN')
      throw new Error('invalidResetLink');
    if (response.status === 429) throw new Error('tooMany');
    throw address.startsWith('/api/auth/') ? new Error('signInError') : new Refused(response.status, result);
  }, []);

  const write = useCallback(
    async (action: object) => {
      const result = await post('/api/workspace', action);
      await refresh();
      setNotice('saved');
      return result;
    },
    [post, refresh],
  );

  const forget = useCallback(() => {
    cache.clear();
    current.current = '';
    for (const key of Object.keys(localStorage))
      if (key === 'crm:active' || key.startsWith('crm:draft:')) localStorage.removeItem(key);
    for (const key of Object.keys(sessionStorage)) if (key.startsWith('crm:')) sessionStorage.removeItem(key);
    setSnapshot(null);
    if (!operator) router.replace('/today');
  }, [cache, router, operator]);

  const session: Session = {
    flags,
    snapshot: snapshot ?? null,
    version,
    busy,
    notice,
    owner,
    bad: !!notice && !good.includes(notice),
    notify: setNotice,
    undo,
    refresh,
    forget,
    run,
    submit(event, work) {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      void run(() => work(fields));
    },
    post,
    write,
    ask: (asked) =>
      new Promise((resolve) =>
        setQuestion({
          ...asked,
          answer(value) {
            setQuestion(undefined);
            resolve(value);
          },
        }),
      ),
    setMfa,
    cache,
  };

  return (
    <SessionContext value={session}>
      {snapshot === undefined && !mfa ? (
        <main className="entry entry-wait">
          <h1>
            <Wordmark business={flags.place} named />
          </h1>
          {notice ? (
            <div className="stack" role="alert">
              <p>{t[notice]}</p>
              <button className="primary" onClick={() => void load()}>
                {t.retry}
              </button>
            </div>
          ) : (
            <ThreadLoader label={t.loading} />
          )}
        </main>
      ) : (
        <DeviceProvider>
          <Gate mfa={mfa} setup={path === '/setup/new'} operator={operator}>
            {operator ? (
              children
            ) : (
              <Shell>
                {!elsewhere ? (
                  children
                ) : stuck ? (
                  <div className="stack" role="alert">
                    <p>{t.loadError}</p>
                    <div>
                      <button className="primary" onClick={() => void goThere()}>
                        {t.retry}
                      </button>
                    </div>
                  </div>
                ) : (
                  <ThreadLoader label={t.loading} />
                )}
              </Shell>
            )}
          </Gate>
        </DeviceProvider>
      )}
      <ConfirmDialog question={question} />
    </SessionContext>
  );
}
