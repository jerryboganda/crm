'use client';

import { AnimatePresence } from 'motion/react';
import { useState } from 'react';
import type { AnswerList, ApprovedAnswer } from '../../src/ai/answers';
import type { en } from '../language';
import {
  ApprovalFields,
  ApprovalLines,
  approvalOf,
  ApprovedRow,
  LoadFault,
  ProductChoice,
  RetireButton,
  useApprove,
} from './approval';
import { useRecord } from './data';
import { Page } from './frame';
import { useText } from './preferences';
import { useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

const path = '/api/answers';
const kinds: Record<ApprovedAnswer['kind'], keyof typeof en> = {
  faq: 'kindFaq',
  package: 'kindPackage',
  policy: 'kindPolicy',
};

export function Answers() {
  const t = useText();
  const { value, error, retry } = useRecord<AnswerList>(path);
  const [added, setAdded] = useState(0);
  return (
    <Page title={t.answersTitle} note={t.answersHelp}>
      {error && <LoadFault label={t.answersLoadError} onRetry={retry} />}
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
                      <ApprovedRow key={answer.id}>
                        <Answer answer={answer} mayEdit={value.mayEdit} />
                      </ApprovedRow>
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
  const approve = useApprove(path);
  return (
    <>
      <h3>
        <bdi>{answer.title}</bdi>
      </h3>
      {answer.product && (
        <p className="small">
          <bdi>{answer.product}</bdi>
        </p>
      )}
      <p className="reply-body" dir="auto">
        {answer.body}
      </p>
      <ApprovalLines item={answer} translated />
      {mayEdit && !answer.retired_at && (
        <details key={answer.version}>
          <summary>
            {t.change}
            <span className="sr-only">: {answer.title}</span>
          </summary>
          <AnswerForm answer={answer}>
            <RetireButton
              item={answer}
              name={answer.title}
              detail="answerRetireConfirm"
              onRetire={() => approve({ action: 'retire', answer: answer.answer_id })}
            />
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
  const approve = useApprove(path);
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          await approve({
            action: 'save',
            ...(answer && { answer: answer.answer_id }),
            kind: fields.get('kind'),
            title: fields.get('title'),
            body: fields.get('body'),
            keywords: String(fields.get('keywords'))
              .split(/[,،\n]/)
              .map((word) => word.trim())
              .filter(Boolean),
            product: fields.get('product') || null,
            ...approvalOf(fields, active.time_zone),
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
          {t.answerProduct}
          <ProductChoice value={answer?.product_id} name={answer?.product} />
          <span className="hint">{t.answerProductHelp}</span>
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
      <label>
        {t.answerWords}
        <input name="keywords" dir="auto" maxLength={1200} defaultValue={answer?.keywords.join(', ')} />
        <span className="hint">{t.answerWordsHelp}</span>
      </label>
      <ApprovalFields item={answer} />
      <div className="row">
        <button className="primary" disabled={busy}>
          {t.saveAnswer}
        </button>
        {children}
      </div>
    </form>
  );
}
