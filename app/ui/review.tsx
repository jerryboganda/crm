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
import { categoryLabels, reviewNames } from './categories';
import { useList } from './data';
import { SentFile, useFileAddress } from './files';
import { Page } from './frame';
import { fill, usePreferences, useText } from './preferences';
import { conversationLink } from './queue';
import { useCountUp } from './rolling';
import { Sources, SuggestTimes } from './suggestion';
import { Rules } from './quality-rules';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';
import { Marked, WordsForm } from './words';

type Label = keyof typeof en;
type State = 'open' | 'drawn' | 'answered' | 'decided' | 'unread' | 'mine';

const states: Record<State, [name: Label, none: Label]> = {
  open: ['reviewOpen', 'reviewNoneOpen'],
  drawn: ['reviewDrawn', 'reviewNoneDrawn'],
  answered: ['reviewAnswered', 'reviewNoneAnswered'],
  decided: ['reviewDecided', 'reviewNoneDecided'],
  unread: ['reviewUnread', 'reviewNoneUnread'],
  mine: ['reviewMine', 'reviewNoneMine'],
};
const partly: Record<string, Label> = {
  waitingTranscript: 'waitingTranscript',
  noTranscript: 'noTranscript',
  pricesUnknown: 'pricesUnknown',
  outsideShare: 'outsideShare',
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
  answered: 'decisionAnswered',
  upheld: 'decisionUpheld',
};
export const overLabels: Record<NonNullable<Evidence['over']>, Label> = {
  ended: 'findingOver',
  replaced: 'findingReplaced',
  notEligible: 'findingNotEligible',
};
const path = '/api/reviews';
/** The lists that wait for a supervisor, each with how many. */
const none = { open: 0, drawn: 0, answered: 0 };
/** Below this many settled replies, one mistake moves the figure too far to mean anything. */
const enough = 30;
/** Findings that name an error have one. A drawn reply and one without findings do not. */
const byCategory = (state: State) => state !== 'unread' && state !== 'drawn';

export function Review() {
  const t = useText();
  const { active } = useWorkspace();
  if (active.role === 'agent') return <Replies leads={false} />;
  if (active.role !== 'owner' && active.role !== 'manager')
    return (
      <section className="panel stack">
        <h1>{t.reviewTitle}</h1>
        <p>{t.denied}</p>
      </section>
    );
  return <Replies leads />;
}

/** A supervisor sees what waits for them. Everyone else sees what was confirmed about their own replies. */
function Replies({ leads }: { leads: boolean }) {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const message = useSearchParams().get('message');
  const [state, setState] = useState<State>(leads ? 'open' : 'mine');
  const [staff, setStaff] = useState('');
  const [category, setCategory] = useState<Category | ''>('');
  const query = new URLSearchParams(message ? (leads ? { message } : { message, state }) : { state });
  const mine = state === 'mine';
  if (!message && staff && !mine) query.set('staff', staff);
  if (!message && category && byCategory(state)) query.set('category', category);
  const list = useList<ReviewedReply, Omit<ReviewPage, 'rows' | 'next'>>(`${path}?${query}`, { live: true });
  const { page, rows, more, busy, failed, retry, showMore } = list;
  const narrowed = (!!staff && !mine) || (!!category && byCategory(state));
  return (
    <Page
      title={leads ? t.reviewTitle : t.reviewMineTitle}
      note={leads ? t.reviewHelp : t.reviewMineHelp}
      actions={
        <div className="row">
          <Link href="/settings/quality" className="line-link">
            {t.guideTitle}
          </Link>
          {(message || leads) && (
            <Link href={message ? '/review' : '/overview'} className="line-link">
              {message ? t.reviewAll : t.overview}
            </Link>
          )}
        </div>
      }
    >
      {page && !message && <Standing page={page} mine={mine} />}
      {!message && (
        <div className="narrow">
          {leads && (
            <div className="switch is-fitted" role="group" aria-label={t.view}>
              {(Object.keys(states) as State[]).map((name) => {
                const waiting = name in none ? page?.waiting?.[name as keyof typeof none] : 0;
                return (
                  <button key={name} aria-pressed={state === name} onClick={() => setState(name)}>
                    {t[states[name][0]]}
                    {!!waiting && ` (${count(waiting)})`}
                  </button>
                );
              })}
            </div>
          )}
          {!mine && (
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
          )}
          {byCategory(state) && (
            <label>
              {t.reviewCategory}
              <select value={category} onChange={(event) => setCategory(event.target.value as Category | '')}>
                <option value="">{t.anyCategory}</option>
                {reviewNames.map((name) => (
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
          {message
            ? t[leads ? 'reviewNotHere' : 'reviewNoneMine']
            : narrowed
              ? t.reviewNoneHere
              : state === 'drawn' && page && page.shares.staffShare + page.shares.agentShare === 0
                ? t.reviewNoShare
                : t[states[state][1]]}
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
                <Reply reply={reply} mine={mine} />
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

type Totals = Omit<ReviewPage, 'rows' | 'next'>;
/** How far the checks and the sample reach, and what people settled. An open finding says nothing about anyone. */
function Standing({ page, mine }: { page: Totals; mine: boolean }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { checks, paused, shares, agent } = page;
  const { sent, drawn, checked, partial, judged, wrong, waiting } = page.quality;
  const share = useCountUp(judged ? Math.floor(((judged - wrong) / judged) * 100) : 0, judged > 0);
  const percent = new Intl.NumberFormat(locale, { style: 'percent' });
  const trial = checks === 'silent' && !paused;
  return (
    <>
      {!mine && (checks !== 'on' || paused) && (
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
          <p>{mine ? t.qualityNoneMine : t.qualityNone}</p>
        )}
        <p className="small muted">
          {[
            judged > 0 && fill(t.qualityCount, { right: count(judged - wrong), judged: count(judged) }),
            judged > 0 && judged < enough && t.qualityFew,
            // Trial checks are left out of the figures, so "0 checked" would contradict the findings below.
            !(trial && checked + partial === 0) &&
              fill(t.qualityCoverage, { checked: count(checked + partial), sent: count(sent) }),
            partial > 0 && fill(t.qualityPartial, { count: count(partial) }),
            drawn > 0 && fill(t.qualityDrawn, { count: count(drawn) }),
            !!waiting && fill(t.qualityWaiting, { count: count(waiting) }),
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
        {agent && agent.sent > 0 && (
          <p className="small muted">
            {fill(t.qualityAgent, {
              sent: count(agent.sent),
              drawn: count(agent.drawn),
              judged: count(agent.judged),
              wrong: count(agent.wrong),
            })}
          </p>
        )}
        {!mine && (
          <p className="small muted">
            {fill(t.qualityShares, {
              staff: percent.format(shares.staffShare / 100),
              agent: percent.format(shares.agentShare / 100),
            })}{' '}
            {checks !== 'off' && fill(t.qualityRead, { share: percent.format(shares.checkShare / 100) })}{' '}
            {t.qualityLeftOut}
          </p>
        )}
      </section>
    </>
  );
}

function Reply({ reply, mine }: { reply: ReviewedReply; mine: boolean }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const address = useFileAddress();
  const disputed = reply.findings.map(({ excerpt }) => excerpt);
  const writer = reply.agent
    ? t.reviewReplyAgent
    : reply.staff
      ? fill(t.reviewReply, { name: reply.staff })
      : t.reviewReplyUnknown;
  const settles = !mine && !reply.own;
  return (
    <article className="stack" aria-label={writer}>
      <div className="exchange">
        {reply.question && reply.customer && (
          <div className="stack tight">
            <span className="small muted">{fill(t.reviewAsked, { name: reply.customer })}</span>
            <p className="message incoming" dir="auto">
              {reply.question}
            </p>
          </div>
        )}
        <div className="stack tight">
          <span className="small muted">
            {writer}
            {reply.medium === 'voice' && `, ${t.reviewByVoice}`} · <bdi>{date(reply.sent_at)}</bdi>
            {[
              reply.drawn && !mine && t.reviewIsDrawn,
              reply.planned && t.reviewPlanned,
              reply.draft && !reply.agent && (reply.draft.edited ? t.reviewDraftEdited : t.reviewDraft),
            ]
              .filter(Boolean)
              .map((label) => ` · ${label}`)}
          </span>
          {reply.text && (
            <p className="message outgoing" dir="auto">
              <Marked text={reply.text} phrases={disputed} />
            </p>
          )}
          {reply.files
            .filter(({ voice }) => !voice)
            .map((file) =>
              // Without the chat its files stay closed as well.
              reply.conversation ? (
                <SentFile key={file.id} file={{ ...file, transcript: null }} helped={false} />
              ) : (
                <p className="small muted" key={file.id}>
                  <bdi>{file.name}</bdi>
                </p>
              ),
            )}
          {reply.files
            .filter(({ voice }) => voice)
            .map((file) => (
              <figure className="sound" key={file.id}>
                <figcaption className="sr-only">{t.voiceNote}</figcaption>
                {reply.conversation && <audio controls preload="metadata" src={address(file.id)} />}
                {file.text ? (
                  <p className="message outgoing" dir="auto">
                    <Marked text={file.text} phrases={disputed} />
                  </p>
                ) : (
                  <p className="small muted">{t.noTranscript}</p>
                )}
                {!file.confirmed && settles && (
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
      <Beside reply={reply} />
      {!mine && reply.own && <p className="notice">{t.ownReply}</p>}
      {reply.findings.map((finding) => (
        <OneFinding key={finding.id} finding={finding} guide={reply.guide} settles={settles} mine={mine} />
      ))}
      {reply.cleared && (
        <p className="small">
          {fill(t.reviewCleared, { by: reply.cleared.by, time: date(reply.cleared.at) })}
          {reply.cleared.reason && (
            <>
              <br />
              <span dir="auto">{reply.cleared.reason}</span>
            </>
          )}
        </p>
      )}
      <Read reply={reply} settles={settles} />
    </article>
  );
}

/** What was true and what was asked of a reply when it left. Later changes are not in here. */
function Beside({ reply: { agent, facts, guide, draft, findings, pending } }: { reply: ReviewedReply }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  return (
    <div className="stack tight">
      {facts.length > 0 ? (
        <details open={!findings.length}>
          <summary>
            {t.reviewFacts} ({count(facts.length)})
          </summary>
          <ul className="history small">
            {facts.map((fact) => (
              <li key={fact.id}>
                <Fact fact={fact} />
              </li>
            ))}
          </ul>
        </details>
      ) : (
        !findings.length && <p className="small muted">{pending ? t.reviewFactsSoon : t.reviewNoFacts}</p>
      )}
      {draft && draft.sources.length > 0 && (
        <details>
          <summary>{agent ? t.reviewAgentSources : t.reviewDraftSources}</summary>
          <Sources sources={draft.sources} />
          {/* A picture that was agreed to asked no service, so nothing was timed. */}
          {!!draft.totalMs && (
            <SuggestTimes
              lookupMs={draft.lookupMs ?? 0}
              totalMs={draft.totalMs}
              says={agent ? t.answerTimes : t.suggestTimes}
            />
          )}
        </details>
      )}
      {guide ? (
        <details>
          <summary>{fill(t.reviewGuide, { version: count(guide.version) })}</summary>
          <Rules rules={guide.rules} />
        </details>
      ) : (
        <p className="small muted">{t.reviewNoGuide}</p>
      )}
    </div>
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

type Guided = { finding: Finding; guide: ReviewedReply['guide'] };
function OneFinding({ finding, guide, settles, mine }: Guided & { settles: boolean; mine: boolean }) {
  const t = useText();
  const open = finding.state === 'open';
  // Nothing on record speaks for what a person reported, so their correction stands in its place.
  const reported =
    !open && finding.found_by === 'person' && !finding.evidence.length ? finding.correction : null;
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
          <dt>{reported ? t.findingFix : t.findingTrue}</dt>
          {finding.evidence.length ? (
            finding.evidence.map((fact) => (
              <dd key={fact.id}>
                <Fact fact={fact} />
              </dd>
            ))
          ) : (
            <dd dir="auto">
              {finding.found_by === 'person'
                ? (reported ?? t.findingSeeReason)
                : finding.category === 'promise'
                  ? t.findingNoEvidence
                  : finding.category === 'link'
                    ? t.findingNoLink
                    : t.findingNoAnswer}
            </dd>
          )}
        </div>
      </dl>
      {finding.problem && !reported && <p dir="auto">{finding.problem}</p>}
      {open ? (
        settles && <Decide finding={finding} guide={guide} />
      ) : (
        <Settled finding={finding} fix={reported ? null : finding.correction} settles={settles} mine={mine} />
      )}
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
    fact.kind === 'answer' || fact.kind === 'link'
      ? fact.body
      : fact.body
          .replace('Includes:', t.factIncludes)
          .replace('For customers in:', t.factRegion)
          .replace('This customer cannot buy it:', t.factRefused)
          .replace('Already paid', t.factPaid)
          .replace('Lasts:', t.factLasts)
          .replaceAll('Approved link:', t.factLink);
  const source = { answer: t.factApproved, link: t.factApproved, offer: t.factPriced, quote: t.sourceQuote }[
    fact.kind
  ];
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
          fact.over
            ? fact.kind === 'link' && fact.over === 'replaced'
              ? t.factOldLink
              : t[overLabels[fact.over]]
            : null,
          fact.until && fill(t.sourceUntil, { time: date(fact.until) }),
          fill(source, { time: date(fact.at) }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </>
  );
}

/** Ties a confirmed error to the guide that counted then. Saying that no rule covers it is an answer as well. */
function RuleChoice({ guide, needed = false }: { guide: ReviewedReply['guide']; needed?: boolean }) {
  const t = useText();
  if (!guide) return null;
  return (
    <label>
      {t.guideRule}
      <select
        name="rule"
        defaultValue=""
        required={needed}
        onChange={(event) => event.target.setCustomValidity('')}
      >
        <option value="" disabled>
          {t.guideChooseOne}
        </option>
        {guide.rules.map(({ id, title }) => (
          <option key={id} value={id}>
            {title}
          </option>
        ))}
        <option value="none">{t.guideNoRule}</option>
      </select>
    </label>
  );
}
const ruleIn = (fields: FormData) => {
  const chosen = fields.get('rule');
  return chosen ? { rule: chosen === 'none' ? null : chosen } : {};
};

function Decide({ finding, guide }: Guided) {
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
        const choice = event.currentTarget.elements.namedItem('rule') as HTMLSelectElement | null;
        // Only an error needs a rule, so the browser is told about it once "Confirm the error" is pressed.
        if (choice && !choice.value && decision !== 'dismissed') {
          choice.setCustomValidity(t.guideChoose);
          return void choice.reportValidity();
        }
        void run(() =>
          settle({
            action: 'decide',
            review: finding.id,
            decision,
            reason: fields.get('reason'),
            ...(decision === 'amended' && { correction }),
            ...(decision !== 'dismissed' && ruleIn(fields)),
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
      <RuleChoice guide={guide} />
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

function Settled({
  finding,
  fix,
  settles,
  mine,
}: {
  finding: Finding;
  fix: string | null;
  settles: boolean;
  mine: boolean;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const last = finding.decisions.findLastIndex(({ decision }) => ['accepted', 'amended'].includes(decision));
  const answers = mine && !finding.decisions.slice(last).some(({ decision }) => decision === 'answered');
  return (
    <div className="stack tight">
      {fix && finding.state !== 'dismissed' && (
        <p>
          <span className="small muted">{t.findingFix}</span>
          <br />
          <span dir="auto">{fix}</span>
        </p>
      )}
      <ol className="history small">
        {finding.decisions.map((step) => (
          <li key={step.at}>
            {fill(t[decided[step.decision]], { by: step.by, time: date(step.at) })}
            {step.rule && (
              <>
                <br />
                {fill(t.guideCited, { rule: step.rule })}
              </>
            )}
            <br />
            <span dir="auto">{step.reason}</span>
          </li>
        ))}
      </ol>
      {answers && (
        <Because
          action={{ action: 'answer', review: finding.id }}
          title={t.findingAnswer}
          label={t.findingAnswerWords}
        />
      )}
      {settles && finding.answered && (
        <Because
          action={{ action: 'uphold', review: finding.id }}
          title={t.findingUphold}
          label={t.findingWhy}
          open
        />
      )}
      {settles && (
        <Because
          action={{ action: 'decide', review: finding.id, decision: 'reopened' }}
          title={t.findingReopen}
          label={t.findingWhy}
        />
      )}
    </div>
  );
}

/** One step that is only taken with a few words about it. */
function Because({
  action,
  title,
  label,
  open,
}: {
  action: { action: string } & Record<string, string>;
  title: string;
  label: string;
  open?: boolean;
}) {
  const { busy, submit } = useWorkspace();
  const settle = useSettle();
  return (
    <details open={open}>
      <summary>{title}</summary>
      <form
        className="stack tight"
        onSubmit={(event) => submit(event, (fields) => settle({ ...action, reason: fields.get('reason') }))}
      >
        <label>
          {label}
          <textarea name="reason" dir="auto" rows={2} required maxLength={500} />
        </label>
        <div>
          <button className="quiet" disabled={busy}>
            {title}
          </button>
        </div>
      </form>
    </details>
  );
}

/** What a supervisor can say about the reply as a whole. */
function Read({ reply, settles }: { reply: ReviewedReply; settles: boolean }) {
  const t = useText();
  const { busy, submit } = useWorkspace();
  const settle = useSettle();
  return (
    <div className="verdict-foot">
      {settles && !reply.findings.length && !reply.cleared && (
        <form
          className="stack tight"
          onSubmit={(event) =>
            submit(event, (fields) =>
              settle({ action: 'clear', message: reply.message, reason: fields.get('reason') }),
            )
          }
        >
          <label>
            {t.reviewClearWhy}
            <textarea name="reason" dir="auto" rows={2} required maxLength={500} />
          </label>
          <div>
            <button className="primary" disabled={busy}>
              {t.reviewClear}
            </button>
          </div>
        </form>
      )}
      {reply.conversation && (
        <div>
          <Link
            className="line-link"
            href={`${conversationLink(reply.conversation)}?message=${reply.message}`}
          >
            {t.reviewSeeMessage}
          </Link>
        </div>
      )}
      {settles && (
        <details>
          <summary>{t.reviewReport}</summary>
          <form
            className="stack"
            onSubmit={(event) =>
              submit(event, (fields) =>
                settle({
                  action: 'report',
                  message: reply.message,
                  ...Object.fromEntries(fields),
                  ...ruleIn(fields),
                }),
              )
            }
          >
            <div className="fields">
              <label>
                {t.reviewCategory}
                <select name="category">
                  {reviewNames
                    .filter((name) => name !== 'guide' || reply.guide)
                    .map((name) => (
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
            <RuleChoice guide={reply.guide} needed />
            <div>
              <button className="quiet" disabled={busy}>
                {t.reviewSaveReport}
              </button>
            </div>
          </form>
        </details>
      )}
    </div>
  );
}
