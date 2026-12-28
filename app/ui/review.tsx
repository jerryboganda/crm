'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { Evidence } from '../../src/ai/evidence';
import type { Finding, ReviewedReply, ReviewPage } from '../../src/ai/reviews';
import type { Category } from '../../src/ai/judge';
import type { en } from '../language';
import { categoryLabels, reviewNames } from './categories';
import { useList } from './data';
import { Empty } from './empty';
import { SentFile, useFileAddress } from './files';
import { Fold } from './fold';
import { initials, Page } from './frame';
import { Icon, type IconName } from './icons';
import { LoadFault } from './load-fault';
import { fill, usePreferences, useText } from './preferences';
import { conversationLink } from './queue';
import { Sources, SuggestTimes } from './suggestion';
import { Rules } from './quality-rules';
import { Block, NotForYou, useShare } from './reports/frame';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';
import { Segmented, ShareBar } from './toolbar';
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
/** Where a supervisor starts: the first of these lists that holds something. */
const first = ['open', 'answered', 'drawn'] as const;
/** Below this many settled replies, one mistake moves the figure too far to mean anything. */
const enough = 30;
/** Findings that name an error have one. A drawn reply and one without findings do not. */
const byCategory = (state: State) => state !== 'unread' && state !== 'drawn';

export function Review() {
  const t = useText();
  const { active } = useWorkspace();
  if (active.role === 'agent') return <Replies leads={false} />;
  if (active.role !== 'owner' && active.role !== 'manager') return <NotForYou title={t.reviewTitle} />;
  return <Replies leads />;
}

/** A supervisor sees what waits for them. Everyone else sees what was confirmed about their own replies. */
function Replies({ leads }: { leads: boolean }) {
  const t = useText();
  const { active, snapshot } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const message = useSearchParams().get('message');
  const [chosen, setState] = useState<State | undefined>(leads ? undefined : 'mine');
  const state = chosen ?? 'open';
  const [staff, setStaff] = useState('');
  const [category, setCategory] = useState<Category | ''>('');
  const query = new URLSearchParams(message ? (leads ? { message } : { message, state }) : { state });
  const mine = state === 'mine';
  if (!message && staff && !mine) query.set('staff', staff);
  if (!message && category && byCategory(state)) query.set('category', category);
  const list = useList<ReviewedReply, Omit<ReviewPage, 'rows' | 'next'>>(`${path}?${query}`, { live: true });
  const { page, more, busy, failed, retry, showMore } = list;
  // The counts come with the first list, and a stored copy of it may be old. The reader is moved this once.
  const undecided = !chosen && !message;
  if (undecided && page?.waiting && list.began !== undefined)
    setState(first.find((name) => page.waiting?.[name]) ?? 'open');
  const rows = undecided ? undefined : list.rows;
  const { locale } = usePreferences();
  const queue = useRef<HTMLDivElement>(null);
  const shown = useRef<string[]>([]);
  const gone = useRef(-1);
  useEffect(() => {
    const now = rows?.map((reply) => reply.message) ?? [];
    const lost = shown.current.findIndex((id) => !now.includes(id));
    if (lost >= 0) gone.current = lost;
    shown.current = now;
  }, [rows]);
  /** The button that was pressed left with its reply, so the reader goes on at the one that took its place. */
  const goOn = () => {
    if (gone.current < 0 || document.activeElement !== document.body) return;
    const next = [...(queue.current?.querySelectorAll<HTMLElement>('article') ?? [])];
    (next[gone.current] ?? next.at(-1) ?? queue.current)?.focus({ preventScroll: true });
    gone.current = -1;
  };
  const narrowed = (!!staff && !mine) || (!!category && byCategory(state));
  return (
    <Page
      title={leads ? t.reviewTitle : t.reviewMineTitle}
      note={leads ? t.reviewHelp : t.reviewMineHelp}
      back={
        message
          ? { href: '/review', label: t.reviewAll }
          : leads
            ? { href: '/overview', label: t.overview }
            : undefined
      }
      actions={
        <Link href="/settings/quality" className="button quiet">
          <Icon name="check" size={20} />
          {t.guideTitle}
        </Link>
      }
    >
      {page && !message && !mine && <Checks page={page} />}
      <div className={`review-frame ${message ? 'is-single' : ''}`}>
        <div className="stack review-queue" ref={queue} tabIndex={-1}>
          {!message && (leads || !mine) && (
            <div className="stack tight">
              {leads && (
                <div className="review-views">
                  <Segmented
                    label={t.view}
                    value={chosen}
                    options={(Object.keys(states) as State[]).map((name) => {
                      const waiting = name in none ? page?.waiting?.[name as keyof typeof none] : 0;
                      return {
                        value: name,
                        label: `${t[states[name][0]]}${waiting ? ` (${count(waiting)})` : ''}`,
                      };
                    })}
                    onChange={setState}
                  />
                </div>
              )}
              {(!mine || byCategory(state)) && (
                <div className="report-bar">
                  {!mine && (
                    <label className="beside-label">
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
                    <label className="beside-label">
                      {t.reviewCategory}
                      <select
                        value={category}
                        onChange={(event) => setCategory(event.target.value as Category | '')}
                      >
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
            </div>
          )}
          {failed && <LoadFault label={t.reviewLoadError} onRetry={retry} />}
          {!rows && !failed && <ThreadLoader label={t.loading} />}
          {rows?.length === 0 && (
            <Empty
              icon={message || narrowed ? 'search' : 'check'}
              title={
                message
                  ? t[leads ? 'reviewNotHere' : 'reviewNoneMine']
                  : narrowed
                    ? t.reviewNoneHere
                    : state === 'drawn' && page && page.shares.staffShare + page.shares.agentShare === 0
                      ? t.reviewNoShare
                      : t[states[state][1]]
              }
              action={
                state === 'open' &&
                !message &&
                !narrowed &&
                !!page?.waiting?.drawn && (
                  <button type="button" className="quiet" onClick={() => setState('drawn')}>
                    {t.reviewToSample}
                  </button>
                )
              }
            />
          )}
          {rows && (
            <ul className="verdicts">
              <AnimatePresence initial={false} onExitComplete={goOn}>
                {rows.map((reply) => (
                  <m.li
                    key={reply.message}
                    layout="position"
                    className="verdict panel"
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: locale === 'ar' ? -12 : 12 }}
                    transition={{ duration: 0.2 }}
                  >
                    <Reply reply={reply} mine={mine} />
                  </m.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
          {more && (
            <div>
              <button type="button" className="quiet" disabled={busy} onClick={() => void showMore()}>
                {t.showMore}
              </button>
            </div>
          )}
        </div>
        {page && !message && <Standing page={page} mine={mine} />}
      </div>
    </Page>
  );
}

type Totals = Omit<ReviewPage, 'rows' | 'next'>;
/** Whether replies are checked at all. Off is a choice of the owner, a stop is a fault. */
function Checks({ page: { checks, paused } }: { page: Totals }) {
  const t = useText();
  const { active } = useWorkspace();
  if (checks === 'on' && !paused) return null;
  const stopped = checks !== 'off' && paused;
  return (
    <div className={`panel checks-off ${stopped ? 'is-stopped' : ''}`} role={stopped ? 'alert' : undefined}>
      <Icon name={stopped ? 'alert' : 'eye'} />
      <p>{checks === 'off' ? t.reviewOff : paused ? t.reviewStopped : t.reviewTrial}</p>
      {active.role === 'owner' && (
        <Link className="button quiet" href="/settings/ai">
          {t.aiTitle}
        </Link>
      )}
    </div>
  );
}

/** What people settled, with how far the checks and the sample reach behind it. An open finding says nothing yet. */
function Standing({ page, mine }: { page: Totals; mine: boolean }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const { checks, paused, shares, agent } = page;
  const { sent, drawn, checked, partial, judged, wrong, waiting } = page.quality;
  const percent = new Intl.NumberFormat(locale, { style: 'percent' });
  const share = useShare();
  const trial = checks === 'silent' && !paused;
  const right = judged - wrong;
  return (
    <aside className="review-standing">
      <Block title={t.qualityTitle} icon="star">
        {judged > 0 ? (
          <div className="stack tight">
            <p className="figure-line">
              <strong className="figure">{share(right, judged)}</strong>
              <span>{t.qualityGood}</span>
            </p>
            <ShareBar share={right / judged} good />
            <p className="small muted">
              {fill(t.qualityCount, { right: count(right), judged: count(judged) })}
              {judged < enough && ` ${t.qualityFew}`}
            </p>
          </div>
        ) : (
          <p className="muted">{mine ? t.qualityNoneMine : t.qualityNone}</p>
        )}
        {!!waiting && <p className="small">{fill(t.qualityWaiting, { count: count(waiting) })}</p>}
        <Fold label={t.reviewHowRead} icon="chevron" look="text">
          <div className="stack tight small muted">
            {/* Trial checks are left out of the figures, so "0 checked" would contradict the findings beside it. */}
            {!(trial && checked + partial === 0) && (
              <p>{fill(t.qualityCoverage, { checked: count(checked + partial), sent: count(sent) })}</p>
            )}
            {partial > 0 && <p>{fill(t.qualityPartial, { count: count(partial) })}</p>}
            {drawn > 0 && <p>{fill(t.qualityDrawn, { count: count(drawn) })}</p>}
            {agent && agent.sent > 0 && (
              <p>
                {fill(t.qualityAgent, {
                  sent: count(agent.sent),
                  drawn: count(agent.drawn),
                  judged: count(agent.judged),
                  wrong: count(agent.wrong),
                })}
              </p>
            )}
            {!mine && (
              <>
                <p>
                  {fill(t.qualityShares, {
                    staff: percent.format(shares.staffShare / 100),
                    agent: percent.format(shares.agentShare / 100),
                  })}
                </p>
                {checks !== 'off' && (
                  <p>{fill(t.qualityRead, { share: percent.format(shares.checkShare / 100) })}</p>
                )}
                <p>{t.qualityLeftOut}</p>
              </>
            )}
          </div>
        </Fold>
      </Block>
    </aside>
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
    <article className="stack" aria-label={writer} tabIndex={-1}>
      <header className="reply-head">
        <span className="avatar" aria-hidden="true">
          {reply.agent || !reply.staff ? (
            <Icon name={reply.agent ? 'plug' : 'user'} size={20} />
          ) : (
            initials(reply.staff)
          )}
        </span>
        <p>
          <strong>
            {writer}
            {reply.medium === 'voice' && `, ${t.reviewByVoice}`}
          </strong>
          <span className="small muted">
            <bdi>{date(reply.sent_at)}</bdi>
            {[
              reply.drawn && !mine && t.reviewIsDrawn,
              reply.planned && t.reviewPlanned,
              reply.draft && !reply.agent && (reply.draft.edited ? t.reviewDraftEdited : t.reviewDraft),
            ]
              .filter(Boolean)
              .map((label) => ` · ${label}`)}
          </span>
        </p>
        {reply.conversation && (
          <Link
            className="line-link"
            href={`${conversationLink(reply.conversation)}?message=${reply.message}`}
          >
            <Icon name="chat" size={20} />
            {t.reviewSeeMessage}
          </Link>
        )}
      </header>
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
                  <Fold label={file.text ? t.wordsCorrect : t.wordsType} icon="edit">
                    <WordsForm file={file.id} text={file.text ?? ''} />
                  </Fold>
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

/** More than this pushes the decision off the screen, so a longer list waits to be opened. */
const glance = 6;
/** What was true and what was asked of a reply when it left. Later changes are not in here. */
function Beside({
  reply: { agent, facts, guide, draft, findings, pending, cleared },
}: {
  reply: ReviewedReply;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  return (
    <div className="stack tight">
      {facts.length > 0 ? (
        <Fold
          label={`${t.reviewFacts} (${count(facts.length)})`}
          icon="chevron"
          look="text"
          open={!findings.length && !cleared && facts.length <= glance}
        >
          <ul className="true-then small">
            {facts.map((fact) => (
              <li key={fact.id}>
                <Fact fact={fact} />
              </li>
            ))}
          </ul>
        </Fold>
      ) : (
        !findings.length && <p className="small muted">{pending ? t.reviewFactsSoon : t.reviewNoFacts}</p>
      )}
      {draft && draft.sources.length > 0 && (
        <Fold label={agent ? t.reviewAgentSources : t.reviewDraftSources} icon="chevron" look="text">
          <Sources sources={draft.sources} />
          {/* A picture that was agreed to asked no service, so nothing was timed. */}
          {!!draft.totalMs && (
            <SuggestTimes
              lookupMs={draft.lookupMs ?? 0}
              totalMs={draft.totalMs}
              says={agent ? t.answerTimes : t.suggestTimes}
            />
          )}
        </Fold>
      )}
      {guide ? (
        <Fold label={fill(t.reviewGuide, { version: count(guide.version) })} icon="chevron" look="text">
          <Rules rules={guide.rules} />
        </Fold>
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
        <Save value="accepted" disabled={finding.needs_listening}>
          {t.findingConfirm}
        </Save>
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
    <div className="stack settled">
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
          submit={t.reviewSendAnswer}
          icon="chat"
        />
      )}
      {settles && finding.answered && (
        <Because
          action={{ action: 'uphold', review: finding.id }}
          title={t.findingUphold}
          label={t.findingWhy}
          submit={t.reviewKeepWhy}
          icon="check"
          open
        />
      )}
      {settles && (
        <Because
          action={{ action: 'decide', review: finding.id, decision: 'reopened' }}
          title={t.findingReopen}
          label={t.findingWhy}
          submit={t.reviewReopenWhy}
          icon="undo"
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
  submit: words,
  icon,
  open,
}: {
  action: { action: string } & Record<string, string>;
  title: string;
  label: string;
  /** What the button of the form says. The fold itself keeps the title. */
  submit: string;
  icon: IconName;
  open?: boolean;
}) {
  const { submit } = useWorkspace();
  const settle = useSettle();
  return (
    <Fold label={title} icon={icon} open={open}>
      <form
        className="stack tight"
        onSubmit={(event) => submit(event, (fields) => settle({ ...action, reason: fields.get('reason') }))}
      >
        <label>
          {label}
          <textarea name="reason" dir="auto" rows={2} required maxLength={500} />
        </label>
        <div>
          <Save>{words}</Save>
        </div>
      </form>
    </Fold>
  );
}

/** What a supervisor can say about the reply as a whole. */
function Read({ reply, settles }: { reply: ReviewedReply; settles: boolean }) {
  const t = useText();
  const { submit } = useWorkspace();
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
            <Save>{t.reviewClear}</Save>
          </div>
        </form>
      )}
      {settles && (
        <Fold label={t.reviewReport} icon="flag">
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
              <Save>{t.reviewSaveReport}</Save>
            </div>
          </form>
        </Fold>
      )}
    </div>
  );
}
