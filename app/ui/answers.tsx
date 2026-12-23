'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useState } from 'react';
import type { AnswerList, ApprovedAnswer } from '../../src/ai/answers';
import type { en } from '../language';
import { instantOf, localOf } from './clock';
import { useRecord } from './data';
import { Page } from './frame';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

const path = '/api/answers';
const kinds: Record<ApprovedAnswer['kind'], keyof typeof en> = {
  faq: 'kindFaq',
  package: 'kindPackage',
  policy: 'kindPolicy',
};

function useSend() {
  const { post, cache, refresh, notify } = useWorkspace();
  return async (action: object) => {
    cache.set(path, await post(path, action));
    await refresh();
    notify('saved');
  };
}

export function Answers() {
  const t = useText();
  const { value, error, retry } = useRecord<AnswerList>(path);
  const [added, setAdded] = useState(0);
  return (
    <Page title={t.answersTitle} note={t.answersHelp}>
      {error && (
        <div role="alert" className="stack tight">
          <p>{t.answersLoadError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          {!value.answers.length && <p>{t.answersEmpty}</p>}
          {value.mayEdit && (
            <details key={added} open={!value.answers.length}>
              <summary>{t.addAnswer}</summary>
              <AnswerForm onSaved={() => setAdded((times) => times + 1)} />
            </details>
          )}
          {(Object.keys(kinds) as ApprovedAnswer['kind'][])
            .map((kind) => ({ kind, answers: value.answers.filter((one) => one.kind === kind) }))
            .filter(({ answers }) => answers.length)
            .map(({ kind, answers }) => (
              <section className="section" key={kind} aria-label={t[kinds[kind]]}>
                <h2>{t[kinds[kind]]}</h2>
                <ul className="lines">
                  <AnimatePresence initial={false}>
                    {answers.map((answer) => (
                      <m.li
                        className="stack tight rehearsal-row"
                        key={answer.answer_id}
                        layout="position"
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                      >
                        <Answer answer={answer} mayEdit={value.mayEdit} />
                      </m.li>
                    ))}
                  </AnimatePresence>
                </ul>
              </section>
            ))}
        </>
      )}
    </Page>
  );
}

function Answer({ answer, mayEdit }: { answer: ApprovedAnswer; mayEdit: boolean }) {
  const t = useText();
  const { active, busy, run, ask } = useWorkspace();
  const { date, count } = useFormats(active.time_zone);
  const send = useSend();
  const until = answer.valid_until;
  const ended = !!until && Date.parse(until) <= Date.now();
  return (
    <>
      <h3 dir="auto">{answer.title}</h3>
      <p className="reply-body" dir="auto">
        {answer.body}
      </p>
      {until && (
        <p className={ended ? 'notice warning' : 'small'}>
          {fill(ended ? t.answerEnded : t.answerUntilAt, { time: date(until) })}
        </p>
      )}
      <p className="small muted">
        {fill(t.answerVersion, {
          version: count(answer.version),
          by: answer.approved_by,
          time: date(answer.approved_at),
        })}
      </p>
      {mayEdit && (
        <details key={answer.version}>
          <summary>
            {t.change}
            <span className="sr-only">: {answer.title}</span>
          </summary>
          <AnswerForm answer={answer}>
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() =>
                void ask({
                  title: answer.title,
                  detail: t.answerRetireConfirm,
                  confirm: t.answerRetire,
                }).then((agreed) => {
                  if (agreed) void run(() => send({ action: 'retire', answer: answer.answer_id }));
                })
              }
            >
              {t.answerRetire}
            </button>
          </AnswerForm>
        </details>
      )}
    </>
  );
}

function AnswerForm({
  answer,
  onSaved,
  children,
}: {
  answer?: ApprovedAnswer;
  onSaved?: () => void;
  children?: React.ReactNode;
}) {
  const t = useText();
  const { active, busy, submit } = useWorkspace();
  const send = useSend();
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          const until = String(fields.get('until'));
          await send({
            action: 'save',
            ...(answer && { answer: answer.answer_id }),
            kind: fields.get('kind'),
            title: fields.get('title'),
            body: fields.get('body'),
            validUntil: until ? instantOf(until, active.time_zone) : null,
          });
          onSaved?.();
        })
      }
    >
      <div className="fields">
        <label>
          {t.answerKind}
          <select name="kind" defaultValue={answer?.kind ?? 'faq'}>
            {(Object.keys(kinds) as ApprovedAnswer['kind'][]).map((kind) => (
              <option key={kind} value={kind}>
                {t[kinds[kind]]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t.answerUntil}
          <input
            name="until"
            type="datetime-local"
            dir="ltr"
            defaultValue={answer?.valid_until ? localOf(answer.valid_until, active.time_zone) : ''}
          />
        </label>
      </div>
      <label>
        {t.answerTitle}
        <input name="title" dir="auto" required maxLength={200} defaultValue={answer?.title} />
      </label>
      <label>
        {t.answerBody}
        <textarea name="body" dir="auto" required rows={4} maxLength={4000} defaultValue={answer?.body} />
        <span className="hint">{t.answersPrices}</span>
      </label>
      <div className="row">
        <button className="primary" disabled={busy}>
          {t.saveAnswer}
        </button>
        {children}
      </div>
    </form>
  );
}
