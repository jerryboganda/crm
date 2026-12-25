'use client';

import { useEffect, useRef, useState } from 'react';
import type { OfferedPages } from '../../src/meta-pages';
import type { en } from '../language';
import { channelsOf, channelsPage, loadFacebook, placeAsked } from './meta-window';
import { fill, useText } from './preferences';
import { ThreadLoader } from './thread-line';

type Step = 'loading' | 'ready' | 'waiting' | 'reading' | 'choosing' | 'joining' | 'closed' | 'blocked';

/** Connects a Page and the Instagram account behind it, or signs in again for one that is already here. */
export function PageSignIn({ app, config, version }: { app: string; config: string; version: string }) {
  const t = useText();
  const [step, setStep] = useState<Step>('loading');
  const [problem, setProblem] = useState('');
  const [offered, setOffered] = useState<OfferedPages>();
  const place = useRef<ReturnType<typeof placeAsked>>(null);
  const [renews, setRenews] = useState(false);

  useEffect(() => {
    place.current = placeAsked();
    if (!place.current) return setStep('closed');
    setRenews(!!place.current.channel);
    channelsOf(place.current.workspace).then(
      ({ ready, pageSignIn }) =>
        ready && pageSignIn
          ? loadFacebook(app, version).then(
              () => setStep('ready'),
              () => setStep('blocked'),
            )
          : setStep('closed'),
      () => setStep('closed'),
    );
  }, [app, version]);

  function stop(message: string) {
    setOffered(undefined);
    setProblem(message);
    setStep('ready');
  }
  const failed = (error: Error) =>
    stop(Object.hasOwn(t, error.message) ? t[error.message as keyof typeof en] : t.signInUnknown);

  function signedIn(code: string) {
    const { workspace, channel } = place.current!;
    if (channel) {
      setStep('joining');
      channelsOf(workspace, { action: 'renew-page', code, channel }).then(
        () => window.location.assign(channelsPage),
        failed,
      );
      return;
    }
    setStep('reading');
    channelsOf(workspace, { action: 'list-pages', code }).then(({ offered: found }) => {
      if (!found?.pages.length) return stop(t.pageNone);
      setOffered(found);
      setStep('choosing');
    }, failed);
  }

  function start() {
    setProblem('');
    setStep('waiting');
    window.FB!.login(
      (answer) => {
        const code = answer.authResponse?.code;
        if (code) signedIn(code);
        else stop(t.pageStop);
      },
      { config_id: config, response_type: 'code', override_default_response_type: true },
    );
  }

  return (
    <main className="entry entry-single stack">
      <h1>{renews ? t.pageRenewTitle : t.pageTitle}</h1>
      {step !== 'closed' && step !== 'choosing' && (
        <>
          <p>{t.pageIntro}</p>
          <p className="muted">{t.pageInstagram}</p>
        </>
      )}
      <div role="alert">
        {problem && <p className="notice warning">{problem}</p>}
        {step === 'closed' && <p>{t.pageClosed}</p>}
        {step === 'blocked' && <p className="notice warning">{t.waBlocked}</p>}
      </div>
      {step === 'loading' && <ThreadLoader label={t.loading} />}
      {step === 'reading' && <ThreadLoader label={t.pageReading} />}
      {step === 'joining' && <ThreadLoader label={t.pageJoining} />}
      <p role="status" className={step === 'waiting' ? undefined : 'sr-only'}>
        {step === 'waiting' && t.waWaiting}
      </p>
      {step === 'choosing' && offered && (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            const page = new FormData(event.currentTarget).get('page');
            setStep('joining');
            channelsOf(place.current!.workspace, {
              action: 'sign-in-page',
              ticket: offered.ticket,
              page,
            }).then(() => window.location.assign(channelsPage), failed);
          }}
        >
          <fieldset className="stack tight choices">
            <legend>{t.pageChoose}</legend>
            {offered.pages.map(({ id, name, instagram, state }) => (
              <label className="choice" key={id}>
                <input type="radio" name="page" value={id} required disabled={state === 'elsewhere'} />
                <span>
                  <bdi>{name}</bdi>
                  <span className="hint">
                    {instagram
                      ? fill(t.pageWithInstagram, { account: `\u2068@${instagram}\u2069` })
                      : t.pageNoInstagram}
                  </span>
                  {state !== 'free' && (
                    <span className="hint">{state === 'here' ? t.pageHere : t.pageTaken}</span>
                  )}
                </span>
              </label>
            ))}
          </fieldset>
          <div>
            <button className="primary">{t.pageGo}</button>
          </div>
        </form>
      )}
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
        {step !== 'joining' && step !== 'reading' && (
          <a className="button quiet" href={channelsPage}>
            {t.waBack}
          </a>
        )}
      </div>
    </main>
  );
}
