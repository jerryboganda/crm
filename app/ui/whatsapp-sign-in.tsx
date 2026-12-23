'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChannelSettings } from '../../src/channel-settings';
import type { en } from '../language';
import { fill, useText } from './preferences';
import { ThreadLoader } from './thread-line';

type Label = keyof typeof en;
type Facebook = {
  init(options: object): void;
  login(done: (answer: { authResponse?: { code?: string } | null }) => void, options: object): void;
};
declare global {
  interface Window {
    FB?: Facebook;
    fbAsyncInit?: () => void;
  }
}

const channels = '/settings/channels';
const uuid = /^[0-9a-f-]{36}$/;
const finished: Record<string, { phoneApp: boolean }> = {
  FINISH: { phoneApp: false },
  FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING: { phoneApp: true },
};

let facebook: Promise<void> | undefined;
/** The script loads a second one by itself, so only its own call says that it is ready. */
function loadFacebook(app: string, version: string) {
  return (facebook ??= new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(reject, 20_000);
    window.fbAsyncInit = () => {
      window.clearTimeout(timer);
      window.FB!.init({ appId: app, version, cookie: false, xfbml: false, autoLogAppEvents: false });
      resolve();
    };
    const script = document.createElement('script');
    script.src = 'https://connect.facebook.net/en_US/sdk.js';
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.onerror = reject;
    document.head.append(script);
  }));
}

async function channelsOf(workspace: string, action?: object): Promise<ChannelSettings> {
  const response = await fetch('/api/channels', {
    method: action ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-workspace': workspace },
    body: action && JSON.stringify(action),
    cache: 'no-store',
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(response.status === 429 ? 'tooMany' : answer.error);
  return answer;
}

/** Leaves by a full page load each time, so Meta's script never stays beside customer data. */
export function WhatsappSignIn({ app, config, version }: { app: string; config: string; version: string }) {
  const t = useText();
  const [step, setStep] = useState<'loading' | 'ready' | 'waiting' | 'connecting' | 'closed' | 'blocked'>(
    'loading',
  );
  const [problem, setProblem] = useState('');
  const place = useRef({ workspace: '', channel: null as string | null });
  const found = useRef<{ code?: string; account?: string; number?: string | null; phoneApp?: boolean }>({});
  const timer = useRef(0);
  const texts = useRef(t);
  texts.current = t;

  const stop = useCallback((message: string) => {
    window.clearTimeout(timer.current);
    found.current = {};
    setProblem(message);
    setStep('ready');
  }, []);

  /** Meta sends the code and the number separately and in either order. */
  const connect = useCallback(() => {
    const { code, account, number, phoneApp } = found.current;
    if (!code || !account) return;
    window.clearTimeout(timer.current);
    found.current = {};
    setStep('connecting');
    channelsOf(place.current.workspace, {
      action: 'sign-in-whatsapp',
      code,
      businessAccountId: account,
      phoneNumberId: number ?? null,
      phoneApp,
      channel: place.current.channel,
    }).then(
      () => window.location.assign(channels),
      (error: Error) => {
        const words = texts.current;
        stop(Object.hasOwn(words, error.message) ? words[error.message as Label] : words.signInUnknown);
      },
    );
  }, [stop]);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const [workspace, channel] = [query.get('workspace') ?? '', query.get('channel')];
    if (!uuid.test(workspace) || (channel && !uuid.test(channel))) return setStep('closed');
    place.current = { workspace, channel };
    channelsOf(workspace).then(
      ({ ready }) =>
        ready
          ? loadFacebook(app, version).then(
              () => setStep('ready'),
              () => setStep('blocked'),
            )
          : setStep('closed'),
      () => setStep('closed'),
    );
  }, [app, version]);

  useEffect(() => {
    const hear = ({ origin, data }: MessageEvent) => {
      if (!/^https:\/\/([a-z0-9-]+\.)*facebook\.com$/.test(origin)) return;
      let told: { type?: string; event?: string; data?: Record<string, unknown> };
      try {
        told = typeof data === 'string' ? JSON.parse(data) : data;
      } catch {
        return;
      }
      if (told?.type !== 'WA_EMBEDDED_SIGNUP') return;
      const reason = told.data?.error_message;
      if (told.event && finished[told.event]) {
        found.current.account = String(told.data?.waba_id ?? '');
        found.current.number = told.data?.phone_number_id ? String(told.data.phone_number_id) : null;
        found.current.phoneApp = finished[told.event].phoneApp;
        connect();
      } else if (typeof reason === 'string')
        stop(fill(texts.current.waStopped, { reason: reason.slice(0, 300) }));
    };
    window.addEventListener('message', hear);
    return () => window.removeEventListener('message', hear);
  }, [connect, stop]);

  function start() {
    found.current = {};
    setProblem('');
    setStep('waiting');
    window.FB!.login(
      (answer) => {
        const code = answer.authResponse?.code;
        if (!code) {
          const words = texts.current;
          const chosen = !!found.current.account;
          setStep('ready');
          setProblem((told) => told || (chosen ? words.waUnfinished : words.waCancelled));
          return;
        }
        found.current.code = code;
        timer.current = window.setTimeout(() => stop(texts.current.waUnfinished), 10_000);
        connect();
      },
      {
        config_id: config,
        response_type: 'code',
        override_default_response_type: true,
        extras: { setup: {}, featureType: 'whatsapp_business_app_onboarding', sessionInfoVersion: '3' },
      },
    );
  }

  return (
    <main className="entry entry-single stack">
      <h1>{t.waTitle}</h1>
      {step !== 'closed' && (
        <>
          <p>{t.waIntro}</p>
          <ul className="stack tight muted">
            <li>{t.waPhone}</li>
            <li>{t.waBill}</li>
          </ul>
        </>
      )}
      <div role="alert">
        {problem && <p className="notice warning">{problem}</p>}
        {step === 'closed' && <p>{t.waClosed}</p>}
        {step === 'blocked' && <p className="notice warning">{t.waBlocked}</p>}
      </div>
      {step === 'loading' && <ThreadLoader label={t.loading} />}
      {step === 'connecting' && <ThreadLoader label={t.waConnecting} />}
      <p role="status" className={step === 'waiting' ? undefined : 'sr-only'}>
        {step === 'waiting' && t.waWaiting}
      </p>
      <div className="row">
        {(step === 'ready' || step === 'waiting') && (
          <button className="primary" onClick={start}>
            {step === 'waiting' ? t.waAgain : t.waStart}
          </button>
        )}
        {step === 'blocked' && (
          <button className="primary" onClick={() => window.location.reload()}>
            {t.retry}
          </button>
        )}
        {step !== 'connecting' && (
          <a className="button quiet" href={channels}>
            {t.waBack}
          </a>
        )}
      </div>
    </main>
  );
}
