'use client';

import { useEffect, useRef, useState } from 'react';
import type { OfferedPages } from '../../src/meta-pages';
import type { en } from '../language';
import { ConnectFrame } from './entry';
import { channelsOf, channelsPage, loadFacebook, placeAsked } from './meta-window';
import { fill, useText } from './preferences';
import { ThreadLoader } from './thread-line';
import { SearchBox, State } from './toolbar';

type Step = 'loading' | 'ready' | 'waiting' | 'reading' | 'choosing' | 'joining' | 'closed' | 'blocked';

/** Connects a Page and the Instagram account behind it, or signs in again for one that is already here. */
export function PageSignIn({
  app,
  config,
  version,
  useToken,
}: {
  useToken?: boolean;
  app: string;
  config: string;
  version: string;
}) {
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
        const code = useToken ? answer.authResponse?.accessToken : answer.authResponse?.code;
        if (code) signedIn(code);
        else stop(t.pageStop);
      },
      { config_id: config, response_type: useToken ? 'token' : 'code', override_default_response_type: true },
    );
  }

  const steps = [t.linkStepFacebook, ...(renews ? [] : [t.linkStepPage]), t.linkStepDone];
  const last = steps.length - 1;
  const at = { reading: 0.5, choosing: 1, joining: last - 0.5 }[step as string] ?? 0;
  const waiting = step === 'waiting';
  const stopped = step === 'closed' || step === 'blocked' ? step : undefined;
  return (
    <ConnectFrame
      title={renews ? t.pageRenewTitle : t.pageTitle}
      icon="flag"
      steps={steps}
      at={at}
      stopped={stopped}
      problem={stopped ? (stopped === 'closed' ? t.pageClosed : t.waBlocked) : problem}
      waiting={waiting ? t.waWaiting : undefined}
      busy={step === 'joining' || step === 'reading'}
    >
      {!stopped && step !== 'choosing' && (
        <>
          <p>{t.pageIntro}</p>
          <p className="muted">{t.pageInstagram}</p>
        </>
      )}
      {step === 'loading' && <ThreadLoader label={t.loading} />}
      {step === 'reading' && <ThreadLoader label={t.pageReading} />}
      {step === 'joining' && <ThreadLoader label={t.pageJoining} />}
      {step === 'choosing' && offered && (
        <PageChoice
          pages={offered.pages}
          onChoose={(page) => {
            setStep('joining');
            channelsOf(place.current!.workspace, {
              action: 'sign-in-page',
              ticket: offered.ticket,
              page,
            }).then(() => window.location.assign(channelsPage), failed);
          }}
        />
      )}
      {(step === 'ready' || waiting) && (
        <button className={waiting ? 'quiet wide' : 'primary wide'} onClick={start}>
          {waiting ? t.waAgain : t.waStart}
        </button>
      )}
    </ConnectFrame>
  );
}

/** An agency looks after dozens of Pages, so a long list can be searched. */
const many = 8;

function PageChoice({
  pages,
  onChoose,
}: {
  pages: OfferedPages['pages'];
  onChoose: (page: FormDataEntryValue | null) => void;
}) {
  const t = useText();
  const [sought, setSought] = useState('');
  const plain = (text: string) => text.toLocaleLowerCase();
  const fits = ({ name, instagram }: OfferedPages['pages'][number]) =>
    plain(`${name} @${instagram ?? ''}`).includes(plain(sought.trim()));
  const open = pages.filter(({ state }) => state !== 'elsewhere');
  const none = !pages.some(fits);
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        onChoose(new FormData(event.currentTarget).get('page'));
      }}
    >
      {pages.length > many && (
        <SearchBox label={t.findPage} placeholder={t.findPage} value={sought} onChange={setSought} />
      )}
      <fieldset className="stack tight choices">
        <legend>{t.pageChoose}</legend>
        {pages.map((page) => {
          const { id, name, instagram, state } = page;
          const shown = fits(page);
          return (
            // Hidden and not removed, so a Page that was chosen stays chosen while the person looks further.
            <label className="choice" key={id} hidden={!shown}>
              <input
                type="radio"
                name="page"
                value={id}
                required={shown}
                disabled={state === 'elsewhere'}
                defaultChecked={open.length === 1 && open[0].id === id}
              />
              <span>
                <bdi>{name}</bdi>
                <span className="hint">
                  {instagram
                    ? fill(t.pageWithInstagram, { account: `\u2068@${instagram}\u2069` })
                    : t.pageNoInstagram}
                </span>
                {state !== 'free' && (
                  <State tone={state === 'here' ? 'good' : 'off'} icon={state === 'here' ? 'check' : 'lock'}>
                    {state === 'here' ? t.pageHere : t.pageTaken}
                  </State>
                )}
              </span>
            </label>
          );
        })}
      </fieldset>
      {none && <p className="muted">{t.noPageFound}</p>}
      <button className="primary wide" disabled={none}>
        {t.pageGo}
      </button>
    </form>
  );
}
