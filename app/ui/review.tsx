'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import type { Evidence } from '../../src/ai/evidence';
import type { Finding, ReviewedReply, ReviewPage } from '../../src/ai/reviews';
import type { Category } from '../../src/ai/judge';
import type { en } from '../language';
import { categoryLabels, categoryNames } from './categories';
import { useList } from './data';
import { useFileAddress } from './files';
import { Page } from './frame';
import { fill, usePreferences, useText } from './preferences';
import { conversationLink } from './queue';
import { useCountUp } from './rolling';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';
import { Marked, WordsForm } from './words';

type Label = keyof typeof en;
type State = 'open' | 'decided' | 'unread';

const states: Record<State, [name: Label, none: Label]> = {
  open: ['reviewOpen', 'reviewNoneOpen'],
  decided: ['reviewDecided', 'reviewNoneDecided'],
  unread: ['reviewUnread', 'reviewNoneUnread'],
};
const partly: Record<string, Label> = {
  waitingTranscript: 'waitingTranscript',
  noTranscript: 'noTranscript',
  pricesUnknown: 'pricesUnknown',
};
const foundBy: Record<Finding['found_by'], Label> = {
  rule: 'findingByRule',
  ai: 'findingByAi',
  person: 'findingByPerson',
};
const sureness: Record<Finding['confidence'], Label> = {
  high: 'sureHigh',
  medium: 'sureMedium',
  low: 'sureLow',
};
const decided: Record<Finding['decisions'][number]['decision'], Label> = {
  accepted: 'decisionAccepted',
  amended: 'decisionAmended',
  dismissed: 'decisionDismissed',
  reopened: 'decisionReopened',
};
export const overLabels: Record<NonNullable<Evidence['over']>, Label> = {
  ended: 'findingOver',
  replaced: 'findingReplaced',
  notEligible: 'findingNotEligible',
};
const path = '/api/reviews';
/** Below this many settled replies, one mistake moves the figure too far to mean anything. */
const enough = 30;

export function Review() {
  const t = useText();
  const { active } = useWorkspace();
  if (active.role !== 'owner' && active.role !== 'manager')
    return (
      <section className="panel stack">
        <h1>{t.reviewTitle}</h1>
        <p>{t.denied}</p>
      </section>
    );
  return <Replies />;
}

function Replies() {
  const t = useText();
  const { snapshot } = useWorkspace();
  const message = useSearchParams().get('message');
  const [state, setState] = useState<State>('open');
  const [staff, setStaff] = useState('');
  const [category, setCategory] = useState<Category | ''>('');
  const query = new URLSearchParams(message ? { message } : { state });
  if (!message && staff) query.set('staff', staff);
  if (!message && category && state !== 'unread') query.set('category', category);
  const list = useList<ReviewedReply, Omit<ReviewPage, 'rows' | 'next'>>(`${path}?${query}`);
  const { page, rows, more, busy, failed, retry, showMore } = list;
  const narrowed = !!staff || (!!category && state !== 'unread');
  return (
    <Page
      title={t.reviewTitle}
      note={t.reviewHelp}
      actions={
        <Link href={message ? '/review' : '/overview'} className="line-link">
          {message ? t.reviewAll : t.overview}
        </Link>
      }
    >
      {page && !message && <Standing page={page} />}
      {!message && (
        <div className="narrow">
          <div className="switch" role="group" aria-label={t.view}>
            {(Object.keys(states) as State[]).map((name) => (
              <button key={name} aria-pressed={state === name} onClick={() => setState(name)}>
                {t[states[name][0]]}
              </button>
            ))}
          </div>
          <label>
            {t.reviewStaff}
            <select value={staff} onChange={(event) => setStaff(event.target.value)}>
              <option value="">{t.anyStaff}</option>
              {snapshot.colleagues.map(({ user_id, name }) => (
                <option key={user_id} value={user_id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {state !== 'unread' && (
            <label>
              {t.reviewCategory}
              <select value={category} onChange={(event) => setCategory(event.target.value as Category | '')}>
                <option value="">{t.anyCategory}</option>
                {categoryNames.map((name) => (
                  <option key={name} value={name}>
                    {t[categoryLabels[name]]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {failed && (
        <div role="alert" className="stack tight">
          <p>{t.reviewLoadError}</p>
          <div>
            <button className="quiet" onClick={retry}>
              {t.retry}
            </button>
          </div>
        </div>
      )}
      {!rows && !failed && <ThreadLoader label={t.loading} />}
      {rows?.length === 0 && (
        <p className="muted">
          {message ? t.reviewNotHere : narrowed ? t.reviewNoneHere : t[states[state][1]]}
        </p>
      )}
      {rows && rows.length > 0 && (
        <ul className="verdicts">
          <AnimatePresence initial={false}>
            {rows.map((reply) => (
              <m.li
                key={reply.message}
                layout="position"
                className="verdict"
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: 48 }}
              >
                <Reply reply={reply} />
              </m.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
      {more && (
        <div>
          <button className="quiet" disabled={busy} onClick={() => void showMore()}>
            {t.showMore}
          </button>
        </div>
      )}
    </Page>
  );
}

/** How far the checks reach and what people settled. An open finding says nothing about anyone. */
function Standing({ page: { quality, checks, paused } }: { page: Omit<ReviewPage, 'rows' | 'next'> }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { sent, checked, partial, judged, wrong, waiting } = quality;
  const share = useCountUp(judged ? Math.floor(((judged - wrong) / judged) * 100) : 0, judged > 0);
  const percent = new Intl.NumberFormat(locale, { style: 'percent' });
  const trial = checks === 'silent' && !paused;
  return (
    <>
      {(checks !== 'on' || paused) && (
        <p className={trial ? 'muted' : 'notice warning'}>
          {checks === 'off' ? t.reviewOff : paused ? t.reviewStopped : t.reviewTrial}
        </p>
      )}
      <section className="stack tight" aria-label={t.qualityTitle}>
        <h2>{t.qualityTitle}</h2>
        {judged > 0 ? (
          <p>
            <strong className="figure">{percent.format(share / 100)}</strong> {t.qualityGood}
          </p>
        ) : (
          <p>{t.qualityNone}</p>
        )}
        <p className="small muted">
          {[
            judged > 0 && fill(t.qualityCount, { right: count(judged - wrong), judged: count(judged) }),
            judged > 0 && judged < enough && t.qualityFew,
            // Trial checks are left out of the figures, so "0 checked" would contradict the findings below.
            !(trial && checked + partial === 0) &&
              fill(t.qualityCoverage, { checked: count(checked + partial), sent: count(sent) }),
            partial > 0 && fill(t.qualityPartial, { count: count(partial) }),
            waiting > 0 && fill(t.qualityWaiting, { count: count(waiting) }),
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
      </section>
    </>
  );
}

function Reply({ reply }: { reply: ReviewedReply }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const address = useFileAddress();
  const disputed = reply.findings.map(({ excerpt }) => excerpt);
  return (
    <article
      className="stack"
      aria-label={fill(t.reviewReply, { name: reply.staff ?? t.reviewReplyUnknown })}
    >
      <div className="exchange">
        {reply.question && (
          <div className="stack tight">
            <span className="small muted">{fill(t.reviewAsked, { name: reply.customer })}</span>
            <p className="message incoming" dir="auto">
              {reply.question}
            </p>
          </div>
        )}
        <div className="stack tight">
          <span className="small muted">
            {reply.staff ? fill(t.reviewReply, { name: reply.staff }) : t.reviewReplyUnknown}
            {reply.medium === 'voice' && `, ${t.reviewByVoice}`} · <bdi>{date(reply.sent_at)}</bdi>
          </span>
          {reply.text && (
            <p className="message outgoing" dir="auto">
              <Marked text={reply.text} phrases={disputed} />
            </p>
          )}
          {reply.files.map((file) => (
            <figure className="sound" key={file.id}>
              <figcaption className="sr-only">{t.voiceNote}</figcaption>
              <audio controls preload="metadata" src={address(file.id)} />
              {file.text ? (
                <p className="message outgoing" dir="auto">
                  <Marked text={file.text} phrases={disputed} />
                </p>
              ) : (
                <p className="small muted">{t.noTranscript}</p>
              )}
              {!file.confirmed && (
                <details>
                  <summary>{file.text ? t.wordsCorrect : t.wordsType}</summary>
                  <WordsForm file={file.id} text={file.text ?? ''} />
                </details>
              )}
            </figure>
          ))}
        </div>
      </div>
      {reply.reason && (
        <p className="small">
          {fill(t.reviewPartly, { reason: partly[reply.reason] ? t[partly[reply.reason]] : '' })}
        </p>
      )}
      {reply.findings.map((finding) => (
        <OneFinding key={finding.id} finding={finding} />
      ))}
      <Read reply={reply} />
    </article>
  );
}

function useSettle() {
  const { post, refresh, notify } = useWorkspace();
  return async (action: object) => {
    await post(path, action);
    await refresh();
    notify('reviewSettled');
  };
}

function OneFinding({ finding }: { finding: Finding }) {
  const t = useText();
  const open = finding.state === 'open';
  return (
    <section className="finding stack" aria-label={t[categoryLabels[finding.category]]}>
      <div className="stack tight">
        <h3>{t[categoryLabels[finding.category]]}</h3>
        <p className="small muted">
          {t[foundBy[finding.found_by]]}
          {finding.found_by === 'ai' && `, ${t[sureness[finding.confidence]]}`}
        </p>
      </div>
      <dl className="compare">
        <div>
          <dt>{t.findingSaid}</dt>
          <dd>
            <mark>
              <bdi>{finding.excerpt}</bdi>
            </mark>
          </dd>
        </div>
        <div>
          <dt>{t.findingTrue}</dt>
          {finding.evidence.length ? (
            finding.evidence.map((fact) => (
              <dd key={fact.id}>
                <Fact fact={fact} />
              </dd>
            ))
          ) : (
            <dd>{finding.category === 'promise' ? t.findingNoEvidence : t.findingNoAnswer}</dd>
          )}
        </div>
      </dl>
      {finding.problem && <p dir="auto">{finding.problem}</p>}
      {open ? <Decide finding={finding} /> : <Settled finding={finding} />}
    </section>
  );
}

function Fact({ fact }: { fact: Evidence }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date, money } = useFormats(active.time_zone);
  const price = (amount: number) => money(amount, fact.currency ?? active.currency);
  // The checks write these few words in English for the model. An approved answer is the client's own text.
  const body =
    fact.kind === 'answer'
      ? fact.body
      : fact.body
          .replace('Includes:', t.factIncludes)
          .replace('For customers in:', t.factRegion)
          .replace('This customer cannot buy it:', t.factRefused)
          .replace('Already paid', t.factPaid);
  const source = { answer: t.factApproved, offer: t.factPriced, quote: t.sourceQuote }[fact.kind];
  return (
    <>
      <strong>
        <bdi>{fact.title}</bdi>
        {fact.amounts.length > 0 && <> {price(fact.amounts[0])}</>}
      </strong>
      {body && (
        <>
          <br />
          <span dir="auto">{body}</span>
        </>
      )}
      <br />
      <span className="small muted">
        {[
          fact.usual !== null && fill(t.findingUsual, { price: price(fact.usual) }),
          fact.over ? t[overLabels[fact.over]] : null,
          fact.until && fill(t.sourceUntil, { time: date(fact.until) }),
          fill(source, { time: date(fact.at) }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </>
  );
}

function Decide({ finding }: { finding: Finding }) {
  const t = useText();
  const { busy, run } = useWorkspace();
  const settle = useSettle();
  return (
    <form
      className="stack tight"
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const pressed = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const correction = String(fields.get('correction')).trim();
        const changed = !!correction && correction !== finding.correction;
        const decision = pressed?.value === 'dismissed' ? 'dismissed' : changed ? 'amended' : 'accepted';
        void run(() =>
          settle({
            action: 'decide',
            review: finding.id,
            decision,
            reason: fields.get('reason'),
            ...(decision === 'amended' && { correction }),
          }),
        );
      }}
    >
      {finding.needs_listening && <p className="notice warning">{t.findingListen}</p>}
      <div className="fields">
        <label>
          {t.findingFix}
          <textarea
            name="correction"
            dir="auto"
            rows={2}
            maxLength={1000}
            defaultValue={finding.correction ?? ''}
          />
        </label>
        <label>
          {t.findingWhy}
          <textarea name="reason" dir="auto" rows={2} required maxLength={500} />
        </label>
      </div>
      <div className="row">
        <button className="primary" value="accepted" disabled={busy || finding.needs_listening}>
          {t.findingConfirm}
        </button>
        <button className="quiet" value="dismissed" disabled={busy}>
          {t.findingDismiss}
        </button>
      </div>
    </form>
  );
}

function Settled({ finding }: { finding: Finding }) {
  const t = useText();
  const { active, busy, submit } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const settle = useSettle();
  return (
    <div className="stack tight">
      {finding.correction && finding.state !== 'dismissed' && (
        <p>
          <span className="small muted">{t.findingFix}</span>
          <br />
          <span dir="auto">{finding.correction}</span>
        </p>
      )}
      <ol className="history small">
        {finding.decisions.map((step) => (
          <li key={step.at}>
            {fill(t[decided[step.decision]], { by: step.by, time: date(step.at) })}
            <br />
            <span dir="auto">{step.reason}</span>
          </li>
        ))}
      </ol>
      <details>
        <summary>{t.findingReopen}</summary>
        <form
          className="stack tight"
          onSubmit={(event) =>
            submit(event, (fields) =>
              settle({
                action: 'decide',
                review: finding.id,
                decision: 'reopened',
                reason: fields.get('reason'),
              }),
            )
          }
        >
          <label>
            {t.findingWhy}
            <textarea name="reason" dir="auto" rows={2} required maxLength={500} />
          </label>
          <div>
            <button className="quiet" disabled={busy}>
              {t.findingReopen}
            </button>
          </div>
        </form>
      </details>
    </div>
  );
}

/** What a supervisor can say about the reply as a whole. */
function Read({ reply }: { reply: ReviewedReply }) {
  const t = useText();
  const { busy, run, submit } = useWorkspace();
  const settle = useSettle();
  return (
    <div className="verdict-foot">
      <div className="row">
        {!reply.findings.length && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => void run(() => settle({ action: 'clear', message: reply.message }))}
          >
            {t.reviewClear}
          </button>
        )}
        <Link className="line-link" href={`${conversationLink(reply.conversation)}?message=${reply.message}`}>
          {t.reviewSeeMessage}
        </Link>
      </div>
      <details>
        <summary>{t.reviewReport}</summary>
        <form
          className="stack"
          onSubmit={(event) =>
            submit(event, (fields) =>
              settle({ action: 'report', message: reply.message, ...Object.fromEntries(fields) }),
            )
          }
        >
          <div className="fields">
            <label>
              {t.reviewCategory}
              <select name="category">
                {categoryNames.map((name) => (
                  <option key={name} value={name}>
                    {t[categoryLabels[name]]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t.reviewExcerpt}
              <input name="excerpt" dir="auto" required maxLength={1000} />
            </label>
          </div>
          <div className="fields">
            <label>
              {t.findingFix}
              <textarea name="correction" dir="auto" rows={2} required maxLength={1000} />
            </label>
            <label>
              {t.findingWhy}
              <textarea name="reason" dir="auto" rows={2} required maxLength={500} />
            </label>
          </div>
          <div>
            <button className="quiet" disabled={busy}>
              {t.reviewSaveReport}
            </button>
          </div>
        </form>
      </details>
    </div>
  );
}
