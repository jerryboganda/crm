'use client';

import * as m from 'motion/react-m';
import { useCallback, useEffect, useState } from 'react';
import type { LabelledExample } from '../../src/ai/calibration';
import { factsOf } from '../../src/ai/examples';
import { useAnswerNames } from './accuracy';
import { categoryNames } from './categories';
import { fill, useText } from './preferences';
import { ConsoleFrame } from './operator';
import { overLabels } from './review';
import { useFormats, useSession } from './session';
import { ThreadLoader } from './thread-line';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const path = '/api/operator/examples';
const helps = ['none', 'price', 'policy', 'decision'] as const;

/** Someone who reads both languages says what is right and wrong in each example. */
export function Examples() {
  const t = useText();
  const { run, post } = useSession();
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
  return (
    <ConsoleFrame title={t.examplesTitle} back>
      <p className="muted">{t.examplesHelp}</p>
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t[failed]}</p>
          {failed === 'examplesLoadError' && (
            <div>
              <button className="quiet" onClick={() => void load()}>
                {t.retry}
              </button>
            </div>
          )}
        </div>
      )}
      {!list && !failed && <ThreadLoader label={t.loading} />}
      {list && (
        <>
          <div className="stack tight">
            <p role="status">{fill(t.examplesProgress, { done: count(done), total: count(list.length) })}</p>
            <progress value={done} max={list.length} aria-label={t.examplesTitle} />
          </div>
          <label className="toggle">
            <input type="checkbox" checked={left} onChange={(event) => setLeft(event.target.checked)} />
            {t.examplesLeft}
          </label>
          {shown?.length === 0 && <p>{t.examplesFinished}</p>}
          {shown?.map((example) => (
            <m.article
              key={example.id}
              className="panel stack"
              aria-label={example.asked}
              initial={left ? { opacity: 0, y: 16 } : false}
              animate={{ opacity: 1, y: 0 }}
            >
              <One
                example={example}
                onConfirm={(errors) =>
                  void run(async () => {
                    setList(await post(path, { action: 'label', example: example.id, errors }));
                  })
                }
              />
            </m.article>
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
      <details>
        <summary>{t.exampleFacts}</summary>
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
      </details>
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
          {example.confirmed && <span className="small muted">{t.exampleConfirmed}</span>}
        </div>
      </form>
    </>
  );
}
