'use client';

import { LoadFault } from './load-fault';
import { AnimatePresence } from 'motion/react';
import { useState } from 'react';
import type { AnswerList, ApprovedAnswer } from '../../src/ai/answers';
import type { en } from '../language';
import {
  ApprovalLines,
  approvalOf,
  ApprovalState,
  ApprovedRow,
  ChangeFold,
  isOver,
  MoreFields,
  ProductChoice,
  RetireButton,
  useApprove,
  useShelf,
} from './approval';
import { useRecord } from './data';
import { Empty, Skeleton } from './empty';
import { Fold } from './fold';
import { Page } from './frame';
import { useText } from './preferences';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';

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
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { bar, none, shown } = useShelf(value?.answers ?? [], t.answersFind, (one) => [
    one.title,
    one.body,
    one.product,
    ...one.keywords,
  ]);
  return (
    <Page title={t.answersTitle} note={t.answersHelp}>
      {error && <LoadFault label={t.answersLoadError} onRetry={retry} />}
      {!value && !error && <Skeleton label={t.loading} />}
      {value && (
        <>
          {!value.answers.length && !value.mayEdit && <Empty icon="help" title={t.answersEmpty} />}
          {value.mayEdit && (
            <Fold key={added} look="primary" icon="plus" label={t.addAnswer} open={!value.answers.length}>
              {!value.answers.length && <p>{t.answersEmpty}</p>}
              <AnswerForm onSaved={() => setAdded((times) => times + 1)} />
            </Fold>
          )}
          {bar}
          {none}
          {(Object.keys(kinds) as ApprovedAnswer['kind'][])
            .map((kind) => ({ kind, answers: shown.filter((one) => one.kind === kind) }))
            .filter(({ answers }) => answers.length)
            .map(({ kind, answers }) => (
              <section className="panel approved" key={kind} aria-label={t[kinds[kind]]}>
                <div className="panel-head">
                  <h2>{t[kinds[kind]]}</h2>
                  <span className="small muted">{count(answers.length)}</span>
                </div>
                <ul className="lines">
                  <AnimatePresence initial={false}>
                    {answers.map((answer) => (
                      <ApprovedRow key={answer.id} over={isOver(answer)}>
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
      <div className="approved-head">
        <h3>
          <bdi>{answer.title}</bdi>
        </h3>
        <ApprovalState item={answer} />
      </div>
      {answer.product && (
        <p className="small">
          <bdi>{answer.product}</bdi>
        </p>
      )}
      <p className="reply-body" dir="auto">
        {answer.body}
      </p>
      {answer.conflict && <p className="notice warning">{t.answerConflict}</p>}
      <ApprovalLines item={answer} translated />
      {mayEdit && !answer.retired_at && (
        <ChangeFold key={answer.version} name={answer.title}>
          <AnswerForm answer={answer}>
            <RetireButton
              item={answer}
              name={answer.title}
              detail="answerRetireConfirm"
              onRetire={() => approve({ action: 'retire', answer: answer.answer_id })}
            />
          </AnswerForm>
        </ChangeFold>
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
  const { active, submit } = useWorkspace();
  const approve = useApprove(path);
  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, async (fields) => {
          await approve(
            {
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
            },
            onSaved,
          );
        })
      }
    >
      <label className="is-short">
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
        {t.answerTitle}
        <input name="title" dir="auto" required maxLength={200} defaultValue={answer?.title} />
      </label>
      <label>
        {t.answerBody}
        <textarea name="body" dir="auto" required rows={4} maxLength={4000} defaultValue={answer?.body} />
        <span className="hint">{t.answersPrices}</span>
      </label>
      <MoreFields item={answer} open={!!answer && (!!answer.product_id || answer.keywords.length > 0)}>
        <label>
          {t.answerWords}
          <input name="keywords" dir="auto" maxLength={1200} defaultValue={answer?.keywords.join(', ')} />
          <span className="hint">{t.answerWordsHelp}</span>
        </label>
        <label>
          {t.answerProduct}
          <ProductChoice value={answer?.product_id} name={answer?.product} />
          <span className="hint">{t.answerProductHelp}</span>
        </label>
      </MoreFields>
      <div className="row row-apart">
        <Save>{t.saveAnswer}</Save>
        {children}
      </div>
    </form>
  );
}
