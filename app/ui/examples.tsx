'use client';

import { AnimatePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LabelledExample } from '../../src/ai/calibration';
import { factsOf } from '../../src/ai/examples';
import { useAnswerNames } from './accuracy';
import { categoryNames } from './categories';
import { ConsoleFrame } from './console-frame';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { LoadFault } from './load-fault';
import { fill, usePreferences, useText } from './preferences';
import { overLabels } from './review';
import { useFormats, useSession } from './session';
import { Meter, State } from './toolbar';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const path = '/api/operator/examples';
const helps = ['none', 'price', 'policy', 'decision'] as const;

/** Someone who reads both languages says what is right and wrong in each example. */
export function Examples() {
  const t = useText();
  const { run, post, snapshot } = useSession();
  const { locale } = usePreferences();
  const { count } = useFormats(zone);
  const [list, setList] = useState<LabelledExample[]>();
  const [failed, setFailed] = useState<'operatorDenied' | 'examplesLoadError'>();
  const [left, setLeft] = useState(true);

  const load = useCallback(async () => {
    try {
      const response = await fetch(path, { cache: 'no-store' });
      if (!response.ok) return setFailed(response.status === 404 ? 'operatorDenied' : 'examplesLoadError');
      setList(await response.json());
      setFailed(undefined);
    } catch {
      setFailed('examplesLoadError');
    }
  }, []);
  useEffect(() => void load(), [load]);

  const done = list?.filter(({ confirmed }) => confirmed).length ?? 0;
  const shown = left ? list?.filter(({ confirmed }) => !confirmed).slice(0, 1) : list;
  const still = useReducedMotion();
  const towards = locale === 'ar' ? -12 : 12;
  // After an answer the next example takes the focus, so the work goes on without a hand on the mouse.
  const answered = useRef(false);
  const arrives = (card: HTMLElement | null) => {
    if (!card || !answered.current) return;
    answered.current = false;
    card.focus({ preventScroll: true });
    card.scrollIntoView({ block: 'nearest' });
  };
  const confirm = (example: string, errors: string[]) =>
    void run(async () => {
      setList(await post(path, { action: 'label', example, errors }));
      answered.current = left;
    });
  return (
    <ConsoleFrame title={t.examplesTitle} note={t.examplesHelp} denied={failed === 'operatorDenied'}>
      {failed && <LoadFault label={t[failed]} onRetry={() => void load()} />}
      {!list && !failed && <Skeleton label={t.loading} />}
      {list && (
        <>
          <div className="progress-line is-progress">
            <div className="stack tight">
              <p role="status">
                {fill(t.examplesProgress, { done: count(done), total: count(list.length) })}
              </p>
              <Meter used={done} limit={list.length} label={t.examplesTitle} />
            </div>
            <label className="toggle">
              <input type="checkbox" checked={left} onChange={(event) => setLeft(event.target.checked)} />
              {t.examplesLeft}
            </label>
          </div>
          {shown?.length === 0 && (
            <Empty
              icon="check"
              title={t.examplesFinished}
              action={
                snapshot?.active && (
                  <Link className="button quiet" href="/settings/accuracy">
                    {t.accuracyTitle}
                  </Link>
                )
              }
            />
          )}
          <AnimatePresence mode="wait" initial={false}>
            {left &&
              shown?.map((example) => (
                <m.article
                  key={example.id}
                  ref={arrives}
                  tabIndex={-1}
                  className="panel stack example"
                  aria-label={example.asked}
                  initial={{ opacity: 0, x: still ? 0 : -towards }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: still ? 0 : towards }}
                  transition={{ duration: 0.12 }}
                >
                  <One example={example} onConfirm={(errors) => confirm(example.id, errors)} />
                </m.article>
              ))}
          </AnimatePresence>
          {!left &&
            shown?.map((example) => (
              <article key={example.id} className="panel stack example" aria-label={example.asked}>
                <One example={example} onConfirm={(errors) => confirm(example.id, errors)} />
              </article>
            ))}
        </>
      )}
    </ConsoleFrame>
  );
}

function One({ example, onConfirm }: { example: LabelledExample; onConfirm: (errors: string[]) => void }) {
  const t = useText();
  const { busy } = useSession();
  const { money, date } = useFormats(zone);
  const names = useAnswerNames();
  const current = example.confirmed ?? example.proposed;
  // A pair such as `eligibility|expiry` means either name is a fair answer, so it stays one choice.
  const pairs = example.proposed.filter((name) => name.includes('|'));
  const choices: string[] = [...categoryNames, ...pairs];
  return (
    <>
      <div className="exchange">
        <div className="stack tight">
          <span className="small muted">
            {t.exampleAsked}
            {example.medium === 'voice' && `, ${t.spoken}`}
          </span>
          <p className="message incoming" dir="auto">
            {example.asked}
          </p>
        </div>
        {example.kind === 'check' && (
          <div className="stack tight">
            <span className="small muted">
              {t.exampleReply}
              {example.noisy && `, ${t.exampleNoisy}`}
            </span>
            <p className="message outgoing" dir="auto">
              {example.reply}
            </p>
          </div>
        )}
      </div>
      <Fold icon="box" label={t.exampleFacts}>
        <ul className="lines">
          {factsOf(example.facts).map((fact) => (
            <li className="stack tight rehearsal-row small" key={fact.id}>
              <p>
                <strong>
                  <bdi>{fact.title}</bdi>
                  {fact.amounts.length > 0 && <> {money(fact.amounts[0], fact.currency!)}</>}
                </strong>
                {fact.usual !== null &&
                  ` · ${fill(t.findingUsual, { price: money(fact.usual, fact.currency!) })}`}
                {fact.over && ` · ${t[overLabels[fact.over]]}`}
                {fact.until && ` · ${fill(t.sourceUntil, { time: date(fact.until) })}`}
              </p>
              {fact.body && <p dir="auto">{fact.body}</p>}
            </li>
          ))}
        </ul>
      </Fold>
      <form
        key={current.join()}
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          onConfirm(new FormData(event.currentTarget).getAll('answer').map(String));
        }}
      >
        <fieldset className="stack tight choices">
          <legend>{example.kind === 'check' ? t.exampleWrong : t.exampleShould}</legend>
          {example.kind === 'check' && <p className="hint">{t.exampleNothing}</p>}
          <div className="fields">
            {(example.kind === 'check' ? choices : helps).map((name) => (
              <label className="choice" key={name}>
                <input
                  type={example.kind === 'check' ? 'checkbox' : 'radio'}
                  name="answer"
                  value={name}
                  defaultChecked={current.includes(name)}
                />
                <span>{names(example.kind, [name])}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="row">
          <button className="primary" disabled={busy}>
            {t.exampleConfirm}
          </button>
          {example.confirmed && <State tone="good">{t.exampleConfirmed}</State>}
        </div>
      </form>
    </>
  );
}
