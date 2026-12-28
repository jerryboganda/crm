'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Checklist, CheckStep, StepState } from '../../src/channel-checks';
import type { ConnectedChannel } from '../../src/channel-settings';
import type { en } from '../language';
import { Icon } from './icons';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { State } from './toolbar';

type Label = keyof typeof en;
/** What a step proves in a sentence, its title, and what to do for it. */
const words: Record<CheckStep, [short: Label, title: Label, how: Label]> = {
  in: ['stepIn', 'stepInTitle', 'stepInHow'],
  text: ['stepText', 'stepTextTitle', 'stepTextHow'],
  image: ['stepImage', 'stepImageTitle', 'stepImageHow'],
  name: ['stepName', 'stepNameTitle', 'stepNameHow'],
  phone: ['stepPhone', 'stepPhoneTitle', 'stepPhoneHow'],
  failure: ['stepFailure', 'stepFailureTitle', 'stepFailureHow'],
};
type Send = (action: object) => Promise<void>;

/** Stands beside the connection, because a channel can be connected without anybody having seen it work. */
export function CheckMark({ list }: { list: Checklist }) {
  const t = useText();
  return (
    <State tone={list.proven_at ? 'good' : 'wait'}>{list.proven_at ? t.checkProven : t.checkPending}</State>
  );
}

/** What nobody has seen work yet, in one line. */
export function Unproven({ list, stopped }: { list: Checklist; stopped: boolean }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  if (list.proven_at) return fill(t.checkProvenAt, { time: date(list.proven_at) });
  const missing = list.steps.filter(({ state }) => state !== 'passed').map(({ step }) => t[words[step][0]]);
  const steps = new Intl.ListFormat(locale, { type: 'conjunction' }).format(missing);
  return (
    <>
      {fill(t.checkMissing, { steps })} {!stopped && t.checkFree}
    </>
  );
}

export function LiveCheck({
  channel,
  list,
  send,
}: {
  channel: ConnectedChannel;
  list: Checklist;
  send: Send;
}) {
  const t = useText();
  const { active, busy, run, ask } = useWorkspace();
  const { count, date } = useFormats(active.time_zone);
  const account = list.account ?? channel.name ?? '';
  const done = list.steps.filter(({ state }) => state === 'passed').length;
  return (
    <details>
      <summary>
        <span className="check-name">
          {fill(t.checkTitle, {
            account: `\u2068${account}\u2069`,
            done: count(done),
            all: count(list.steps.length),
          })}
        </span>
        {/* The count beside it says the same in words. */}
        <span className="check-dots" aria-hidden="true">
          {list.steps.map(({ step, state }) => (
            <i key={step} data-state={state} />
          ))}
        </span>
      </summary>
      <div className="stack">
        <p className="muted">{t.checkIntro}</p>
        <ol className="check-path">
          {list.steps.map((step) => (
            <Step
              key={`${step.step}:${step.at}`}
              step={step}
              account={account}
              phoneApp={channel.phone_use === 'stays'}
              onWrite={(worked, note) =>
                send({
                  action: 'check-channel',
                  id: channel.id,
                  surface: list.surface,
                  step: step.step,
                  worked,
                  note,
                })
              }
            />
          ))}
        </ol>
        {list.past.length > 0 && (
          <>
            <details className="check-past">
              <summary>{fill(t.checkPast, { count: count(list.past.length) })}</summary>
              <ul className="stack tight small">
                {list.past.map((one) => (
                  <li key={`${one.step}:${one.at}`}>
                    {t[words[one.step][1]]}:{' '}
                    {fill(one.worked ? t.checkPassed : t.checkFailed, {
                      name: `\u2068${one.by}\u2069`,
                      time: date(one.at),
                    })}
                    {one.account && (
                      <>
                        {' '}
                        <bdi>{one.account}</bdi>.
                      </>
                    )}
                    {one.note && (
                      <>
                        {' '}
                        <bdi>{one.note}</bdi>
                      </>
                    )}
                    {one.conversation && (
                      <>
                        {' '}
                        <Link href={`/inbox/${one.conversation}`}>{t.checkOpen}</Link>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </details>
            <div>
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() =>
                  void ask({ title: account, detail: t.checkRestartConfirm, confirm: t.checkRestart }).then(
                    (agreed) => {
                      if (agreed)
                        void run(() =>
                          send({ action: 'restart-checks', id: channel.id, surface: list.surface }),
                        );
                    },
                  )
                }
              >
                <Icon name="refresh" size={20} />
                {t.checkRestart}
              </button>
            </div>
          </>
        )}
      </div>
    </details>
  );
}

function Step({
  step: { step, state, proof, at, by, note: written },
  account,
  phoneApp,
  onWrite,
}: {
  step: StepState;
  account: string;
  phoneApp: boolean;
  onWrite: (worked: boolean, note: string) => Promise<void>;
}) {
  const t = useText();
  const { active, busy, run } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const [note, setNote] = useState('');
  const [, title, how] = words[step];
  const settled =
    at &&
    fill(state === 'passed' ? t.checkPassed : t.checkFailed, { name: `\u2068${by}\u2069`, time: date(at) });
  return (
    <li data-state={state}>
      <div className="stack tight">
        <p>
          <strong>{t[title]}</strong>
          <br />
          <span className="muted">
            {fill(t[step === 'phone' && phoneApp ? 'stepPhoneApp' : how], {
              account: `\u2068${account}\u2069`,
            })}
          </span>
        </p>
        <p className="small">
          {settled && <strong className={state === 'passed' ? 'good' : 'channel-bad'}>{settled}</strong>}
          {written && (
            <>
              {' '}
              <bdi>{written}</bdi>
            </>
          )}
          {proof && (
            <>
              {settled && ' '}
              {fill(t.checkSeen, { time: date(proof.at) })}{' '}
              <Link href={`/inbox/${proof.conversation}`}>{t.checkOpen}</Link>
            </>
          )}
          {state === 'waiting' && <span className="muted">{t.checkWaiting}</span>}
        </p>
        <details>
          <summary>
            {t.checkWrite}
            <span className="sr-only">: {t[title]}</span>
          </summary>
          <div className="stack tight">
            <label>
              {t.checkNoteLabel}
              <textarea
                rows={2}
                maxLength={500}
                dir="auto"
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
              <span className="hint">{t.checkNoteHint}</span>
            </label>
            <div className="row">
              <button
                type="button"
                className="quiet"
                disabled={busy || (step !== 'name' && !proof)}
                onClick={() => void run(() => onWrite(true, note))}
              >
                <Icon name="check" size={20} />
                {t.checkWorked}
              </button>
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() => void run(() => onWrite(false, note))}
              >
                <Icon name="close" size={20} />
                {t.checkBroke}
              </button>
            </div>
          </div>
        </details>
      </div>
    </li>
  );
}
