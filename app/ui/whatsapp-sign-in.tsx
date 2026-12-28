'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { en } from '../language';
import { ConnectFrame } from './entry';
import { Icon } from './icons';
import { channelsOf, channelsPage, loadFacebook, placeAsked } from './meta-window';
import { NumberQuestion, planIn } from './number-plan';
import { fill, useText } from './preferences';
import { ThreadLoader } from './thread-line';

type Label = keyof typeof en;
const finished: Record<string, { phoneApp: boolean }> = {
  FINISH: { phoneApp: false },
  FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING: { phoneApp: true },
};

/** Connects a number with Meta's own window, or signs in again for one that is already here. */
export function WhatsappSignIn({ app, config, version }: { app: string; config: string; version: string }) {
  const t = useText();
  const [step, setStep] = useState<'loading' | 'ready' | 'waiting' | 'connecting' | 'closed' | 'blocked'>(
    'loading',
  );
  const [problem, setProblem] = useState('');
  const place = useRef({ workspace: '', channel: null as string | null });
  const [asks, setAsks] = useState(true);
  const plan = useRef<object>(undefined);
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
      number: plan.current,
    }).then(
      () => window.location.assign(channelsPage),
      (error: Error) => {
        const words = texts.current;
        stop(Object.hasOwn(words, error.message) ? words[error.message as Label] : words.signInUnknown);
      },
    );
  }, [stop]);

  useEffect(() => {
    const asked = placeAsked();
    if (!asked) return setStep('closed');
    place.current = asked;
    channelsOf(asked.workspace).then(
      ({ ready, channels }) => {
        if (!ready) return setStep('closed');
        // A number that is here and was described already is not asked about again.
        setAsks(!channels.find(({ id }) => id === asked.channel)?.phone_use);
        return loadFacebook(app, version).then(
          () => setStep('ready'),
          () => setStep('blocked'),
        );
      },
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

  const steps = [...(asks ? [t.linkStepNumber] : []), t.linkStepFacebook, t.linkStepDone];
  const facebook = steps.length - 2;
  const waiting = step === 'waiting';
  const stopped = step === 'closed' || step === 'blocked' ? step : undefined;
  return (
    <ConnectFrame
      title={t.waTitle}
      icon="phone"
      steps={steps}
      at={step === 'connecting' ? facebook + 0.5 : waiting ? facebook : 0}
      stopped={stopped}
      problem={stopped ? (stopped === 'closed' ? t.waClosed : t.waBlocked) : problem}
      waiting={waiting ? t.waWaiting : undefined}
      busy={step === 'connecting'}
    >
      {!stopped && (
        <>
          <p>{t.waIntro}</p>
          <ul className="entry-facts">
            <li>
              <Icon name="phone" size={20} />
              {t.waPhone}
            </li>
            <li>
              <Icon name="card" size={20} />
              {t.waBill}
            </li>
          </ul>
        </>
      )}
      {step === 'loading' && <ThreadLoader label={t.loading} />}
      {step === 'connecting' && <ThreadLoader label={t.waConnecting} />}
      {(step === 'ready' || waiting || step === 'connecting') && (
        // Stays in the page while the number is joining, so a refusal does not lose the answer.
        <form
          className="stack"
          hidden={step === 'connecting'}
          onSubmit={(event) => {
            event.preventDefault();
            plan.current = asks ? planIn(new FormData(event.currentTarget)) : undefined;
            start();
          }}
        >
          {asks && <NumberQuestion />}
          {/* While Meta's window is open the next step is there, and this button only opens it again. */}
          <button className={waiting ? 'quiet wide' : 'primary wide'}>
            {waiting ? t.waAgain : t.waStart}
          </button>
        </form>
      )}
    </ConnectFrame>
  );
}
