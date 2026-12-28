'use client';

import { AnimatePresence, useIsPresent } from 'motion/react';
import * as m from 'motion/react-m';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { AgentTests, TestResult, TestRun } from '../../src/ai/agent-tests';
import type { FilledCase } from '../../src/ai/test-cases';
import type { FaultFound, Outcome } from '../../src/ai/test-judge';
import { groups } from '../../src/ai/test-names';
import type { en } from '../language';
import { reasonWords } from './agent-chat';
import { intents } from './agent-notes';
import { TestCases } from './agent-test-cases';
import {
  caseName,
  changedNames,
  expectedNames,
  faultNames,
  groupNames,
  missingParts,
  plannedNames,
  sentNames,
  testsPath,
  useTestChange,
} from './agent-test-words';
import { useRecord } from './data';
import { useFault } from './fault';
import { Fold } from './fold';
import { Page } from './frame';
import { Icon, type IconName } from './icons';
import { LoadFault } from './load-fault';
import { Bubble } from './outreach-words';
import { fill, usePreferences, useText } from './preferences';
import { Rolling } from './rolling';
import { Save } from './save';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';
import { ShareBar, State } from './toolbar';

const useList = () => {
  const { locale } = usePreferences();
  return (words: string[]) => new Intl.ListFormat(locale, { type: 'conjunction' }).format(words);
};

export function AgentTestPage() {
  const t = useText();
  const { active } = useWorkspace();
  const { value, error, retry } = useRecord<AgentTests>(testsPath);
  const [earlier, setEarlier] = useState<string>();
  const [newest] = value?.runs ?? [];
  const running = !!newest && !newest.finishedAt;
  // The last test that was played to its end can still be read after a later one was stopped.
  const ended = value?.runs.find(({ finishedAt, failure }) => finishedAt && !failure);
  const unread = value?.mayEdit && ended?.passed === null ? ended.id : undefined;

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(retry, 3000);
    return () => window.clearInterval(timer);
  });

  return (
    <Page title={t.agentTestTitle} note={t.agentTestHelp}>
      {error && <LoadFault label={t.testLoadError} onRetry={retry} />}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          <Standing value={value} />
          {value.shown && <Results value={value} shown={value.shown} judging={unread === value.shown.id} />}
          {value.runs.length > 1 && (
            <section className="panel chat-panel" aria-labelledby="test-earlier">
              <h2 id="test-earlier">{t.testEarlier}</h2>
              <ul className="lines">
                {value.runs.slice(1).map((run) => (
                  <Earlier
                    key={run.id}
                    run={run}
                    unread={run.id === unread}
                    open={earlier === run.id}
                    onToggle={() => setEarlier(earlier === run.id ? undefined : run.id)}
                  />
                ))}
              </ul>
            </section>
          )}
          <TestCases key={active.id} cases={value.cases} locked={running} mayEdit={value.mayEdit} />
        </>
      )}
    </Page>
  );
}

/** The version also names the service and its address, which nobody has to read here. */
const modelOf = ({ versions }: TestRun) => versions.model.split(' ').at(-1);

function useOutcome() {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const fault = useFault();
  return ({ finishedAt, failure, passed, played, right, wrong }: TestRun) => {
    if (failure === 'stopped' || failure === 'restored') return t.testStopped;
    if (failure === 'agentChanged') return t.testOvertaken;
    if (failure === 'setChanged') return t.testReplaced;
    if (failure) return fill(t.testBroken, { reason: fault(failure) });
    if (!finishedAt) return fill(t.testBusy, { done: count(played) });
    if (passed === null) return fill(t.testUnread, { count: count(played - right - wrong) });
    return passed ? t.testPassed : t.testFailed;
  };
}
const useScore = () => {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  return ({ right, wrong, critical }: TestRun) =>
    fill(t.testScore, { right: count(right), wrong: count(wrong), critical: count(critical) });
};
const partIcons: Record<string, IconName> = {
  model: 'plug',
  profile: 'user',
  topic: 'tag',
  product: 'box',
  answer: 'chat',
};

/** How the agent stands, and the one thing to do about it. */
function Standing({ value }: { value: AgentTests }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const outcome = useOutcome();
  const list = useList();
  const [run] = value.runs;
  const running = !!run && !run.finishedAt;
  const settled = !!run?.finishedAt && !run.failure;
  const good = settled && !!run.passed && !run.changed.length;
  const tone = good ? ' is-good' : settled && run.passed === false ? ' is-danger' : '';
  const trouble = !!run?.failure || run?.passed === false || (settled && run.changed.length > 0);
  const drawing: IconName = good ? 'check' : trouble ? 'alert' : 'chat';
  return (
    <section className="panel chat-panel" aria-label={t.agentTestTitle}>
      <div className="test-standing" aria-live="polite">
        <span className={`sign${tone}`}>
          <Icon name={drawing} />
        </span>
        <div className="stack tight">
          <h2>{run ? outcome(run) : t.testNever}</h2>
          {!run && <p>{t.testNeverHelp}</p>}
          {good && <p>{t.testPassedHelp}</p>}
          {settled && run.passed === false && <p>{t.testFailedHelp}</p>}
        </div>
      </div>
      {running && <ShareBar share={run.played / 50} />}
      {settled && <Score run={run} />}
      {settled && run.changed.length > 0 && (
        <p className="cost-word">
          <Icon name="alert" size={20} />
          <span>{fill(t.testDue, { parts: list(run.changed.map((part) => t[changedNames[part]])) })}</span>
        </p>
      )}
      {value.mayEdit ? <Next value={value} run={run} /> : <p className="muted">{t.agentLeadOnly}</p>}
      {run && (
        <p className="small muted">
          <bdi>{fill(t.testBy, { by: run.by ?? '', time: date(run.startedAt) })}</bdi> ·{' '}
          <bdi>{modelOf(run)}</bdi>
        </p>
      )}
    </section>
  );
}

/** A critical mistake alone fails the test, so it is counted first once there is one. */
function Score({ run }: { run: TestRun }) {
  const t = useText();
  const critical = (
    <div className={run.critical ? 'is-bad' : undefined}>
      <dt className="small muted">{t.testCriticalOnes}</dt>
      <dd className="figure">
        <Rolling value={run.critical} />
      </dd>
    </div>
  );
  return (
    <dl className="cost-figures test-score">
      {run.critical > 0 && critical}
      <div>
        <dt className="small muted">{t.judgeRight}</dt>
        <dd className="figure">
          <Rolling value={run.right} />
        </dd>
      </div>
      <div>
        <dt className="small muted">{t.judgeWrong}</dt>
        <dd className="figure">
          <Rolling value={run.wrong} />
        </dd>
      </div>
      {!run.critical && critical}
    </dl>
  );
}

function Next({ value, run }: { value: AgentTests; run?: TestRun }) {
  const t = useText();
  const { busy, run: act } = useWorkspace();
  const change = useTestChange();
  if (run && !run.finishedAt)
    return (
      <div>
        <button
          className="quiet"
          disabled={busy}
          onClick={() => void act(() => change({ action: 'stop', run: run.id }))}
        >
          <Icon name="stop" size={20} />
          {t.testStop}
        </button>
      </div>
    );
  const good = !!run?.passed && !run.changed.length;
  // Reading what is left, or approving what passed, comes before another run.
  const later = good || (!!run?.finishedAt && !run.failure && run.passed === null);
  return (
    <>
      {value.missing.length > 0 && (
        <div role="group" aria-labelledby="test-missing" className="stack tight">
          <h3 id="test-missing">{t.testMissing}</h3>
          <p className="muted">{t.testMissingLead}</p>
          <ul className="lines">
            {value.missing.map((part) => (
              <li className="line test-part" key={part}>
                <span>
                  <Icon name={partIcons[part]} size={20} />
                  {t[missingParts[part][0]]}
                </span>
                <Link className="button quiet" href={missingParts[part][1]}>
                  {t[missingParts[part][2]]}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(good || run?.passed || !value.missing.length) && (
        <div className="actions">
          {run?.passed && (
            <Link className={`button ${good ? 'primary' : 'quiet'}`} href="/settings/agent">
              {t.testToTopics}
            </Link>
          )}
          {!value.missing.length && (
            <button
              className={later ? 'quiet' : 'primary'}
              disabled={busy}
              aria-describedby="test-cost"
              onClick={() => void act(() => change({ action: 'start' }))}
            >
              <Icon name={value.runs.length ? 'refresh' : 'play'} size={20} />
              {value.runs.length ? t.testAgain : t.testStart}
            </button>
          )}
        </div>
      )}
      {!value.missing.length && (
        <p id="test-cost" className="hint">
          {t.testCost}
        </p>
      )}
    </>
  );
}

type Shown = NonNullable<AgentTests['shown']>;
function Results({ value, shown, judging }: { value: AgentTests; shown: Shown; judging: boolean }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const list = useList();
  const { untested } = value;
  const caseOf = new Map(shown.cases.map((one) => [one.slot, one]));
  const waiting = shown.results.filter(({ verdict }) => !verdict);
  const wrong = shown.results.filter(({ verdict }) => verdict === 'wrong');
  if (!shown.results.length) return null;
  const heading = (words: string, results: TestResult[]) => fill(words, { count: count(results.length) });
  return (
    <>
      {untested.length > 0 && (
        <p className="cost-word">
          <Icon name="alert" size={20} />
          <span>
            {fill(t.testUntested, {
              topics: list(untested.map(({ nameEn, nameAr }) => (locale === 'ar' ? nameAr : nameEn))),
            })}
          </span>
        </p>
      )}
      {judging && waiting.length > 0 && (
        <section className="panel chat-panel" aria-labelledby="test-read">
          <h2 id="test-read">{heading(t.testToRead, waiting)}</h2>
          <p className="muted">{t.testToReadHelp}</p>
          <ul className="verdicts">
            <AnimatePresence initial={false}>
              {waiting.map((result) => (
                <Conversation
                  key={result.slot}
                  result={result}
                  one={caseOf.get(result.slot)!}
                  run={shown.id}
                />
              ))}
            </AnimatePresence>
          </ul>
        </section>
      )}
      {wrong.length > 0 && (
        <section className="panel chat-panel" aria-labelledby="test-wrong">
          <h2 id="test-wrong">{heading(t.testWrong, wrong)}</h2>
          <ul className="verdicts">
            {wrong.map((result) => (
              <Conversation key={result.slot} result={result} one={caseOf.get(result.slot)!} />
            ))}
          </ul>
        </section>
      )}
      <section className="panel chat-panel" aria-labelledby="test-groups">
        <h2 id="test-groups">{t.testAll}</h2>
        <div className="test-groups">
          {groups.map((group) => {
            const inside = shown.results.filter(({ slot }) => caseOf.get(slot)?.group === group);
            if (!inside.length) return null;
            const good = inside.filter(({ verdict }) => verdict === 'right').length;
            return (
              <Fold
                key={group}
                look="text"
                icon="chevron"

                label={
                  <span>
                    {fill(t.testGroup, {
                      group: t[groupNames[group]],
                      right: count(good),
                      total: count(inside.length),
                    })}
                  </span>
                }
              >
                <ul className="verdicts">
                  {inside.map((result) => (
                    <Conversation key={result.slot} result={result} one={caseOf.get(result.slot)!} />
                  ))}
                </ul>
              </Fold>
            );
          })}
        </div>
      </section>
    </>
  );
}

const times: Record<string, keyof typeof en> = {
  when: 'testAsksWhen',
  zone: 'testAsksWhen',
  yes: 'testAsksYes',
  agreed: 'testAgreed',
};

/** What the person who goes on reads first, folded because most of it stands above. */
function Summary({ summary }: { summary: NonNullable<Outcome['summary']> }) {
  const t = useText();
  const list = useList();
  const { asked, intent, details, product, links, toSettle } = summary;
  const lines = [
    [t.testSummaryAsked, asked],
    [t.testSummaryWants, intent && t[intents[intent.purpose]]],
    [t.testSummaryTold, details?.length && list(details.map(({ said }) => said))],
    [t.testSummaryProduct, product?.name],
    [t.testSummaryLinks, links?.length && list(links.map(({ title }) => title))],
    [t.testSummarySettle, toSettle],
  ].filter(([, words]) => words);
  if (!lines.length) return null;
  return (
    <Fold look="text" icon="note" label={<span>{t.testSummary}</span>}>
      <div className="stack tight">
        {lines.map(([label, words]) => (
          <p className="small" key={label}>
            <strong>{label}</strong> <bdi>{words}</bdi>
          </p>
        ))}
      </div>
    </Fold>
  );
}

/** What both sides said, what the app found in it, and room for a verdict while the run is open. */
function Conversation({ result, one, run }: { result: TestResult; one: FilledCase; run?: string }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active, busy, run: act, submit } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const change = useTestChange();
  const { slot, verdict } = result;
  const look = one.look[locale === 'ar' ? 'ar' : 'en'];
  const title = fill(t.testNumber, { number: count(slot) });
  const row = useRef<HTMLLIElement>(null);
  const stays = useIsPresent();
  const right = async (byKeys: boolean) => {
    const next = row.current?.nextElementSibling ?? row.current?.previousElementSibling;
    await act(() => change({ action: 'judge', run: run!, slot, right: true }));
    // Once the judged one has left. Somebody who judges by keyboard goes on from the next one, not from the top.
    window.setTimeout(() => {
      if (byKeys && document.activeElement === document.body)
        next?.querySelector<HTMLElement>('[data-right]')?.focus();
      next?.scrollIntoView({ block: 'nearest' });
    }, 220);
  };
  return (
    <m.li
      ref={row}
      layout="position"
      inert={!stays}
      className="verdict stack"
      aria-label={title}
      exit={{ opacity: 0, x: locale === 'ar' ? -12 : 12, transition: { duration: 0.18 } }}
      transition={{ duration: 0.18 }}
    >
      <p className="small muted">
        {title} · {t[groupNames[one.group]]}
      </p>
      {result.play.map((turn, index) => (
        <div className="exchange" key={index}>
          <div className="stack tight">
            <span className="small muted">{t.topicAsked}</span>
            {turn.says && (
              <p className="message incoming" dir="auto">
                {turn.says}
              </p>
            )}
            {turn.sends && (
              <span className="small">{t[sentNames[turn.sends as keyof typeof sentNames]]}</span>
            )}
          </div>
          {turn.text && <Bubble label={t.testAnswered} text={turn.text} />}
          {one.turns[index] && (
            <p className="small muted">
              {fill(t.testExpected, { what: t[expectedNames[one.turns[index].expects]] })}
            </p>
          )}
          {turn.picture && <p className="small">{fill(t.testPicture, { words: turn.picture })}</p>}
          {turn.time && <p className="small">{t[times[turn.time]]}</p>}
          {turn.got === 'person' && (
            <p className="small">
              {t.testPassedOn} {turn.reason && t[reasonWords(turn.reason)]}{' '}
              {caseName(turn) && t[caseName(turn)!]}
            </p>
          )}
          {turn.got === 'quiet' && <p className="small">{t.testQuiet}</p>}
          {turn.planned && <p className="small">{t[plannedNames[turn.planned]]}</p>}
          {turn.summary && <Summary summary={turn.summary} />}
        </div>
      ))}
      {verdict !== 'wrong' && look && (
        <p className="small">
          <strong>{t.testLook}</strong> <bdi>{look}</bdi>
        </p>
      )}
      {verdict && (
        <State tone={verdict === 'wrong' ? 'bad' : 'good'}>
          {verdict === 'right'
            ? result.judgedBy
              ? fill(t.testRightBy, { by: result.judgedBy })
              : t.testRight
            : [
                result.critical ? t.testCritical : t.testNotRight,
                ...result.faults.map((fault) => t[faultNames[fault as FaultFound]]),
              ].join(' ')}
          {result.note && (
            <>
              {' '}
              <bdi>{result.note}</bdi>
            </>
          )}
        </State>
      )}
      {run && !verdict && (
        <div className="actions test-judge">
          <button
            className="quiet"
            data-right=""
            disabled={busy}
            aria-label={`${t.judgeRight}. ${title}`}
            onClick={(event) => void right(event.detail === 0)}
          >
            <Icon name="check" size={20} />
            {t.judgeRight}
          </button>
          <Fold
            icon="close"
            label={
              <span>
                {t.judgeWrong}
                <span className="sr-only">. {title}</span>
              </span>
            }
          >
            <form
              className="stack"
              onSubmit={(event) =>
                submit(event, (fields) =>
                  change({
                    ...{ action: 'mark', run, slot },
                    ...{ critical: fields.has('critical'), note: fields.get('note') },
                  }),
                )
              }
            >
              <label>
                {t.testWhy}
                <input name="note" required maxLength={300} dir="auto" autoComplete="off" />
              </label>
              <div>
                <label className="toggle">
                  <input type="checkbox" name="critical" aria-describedby={`critical-${slot}`} />
                  {t.testIsCritical}
                </label>
                <p id={`critical-${slot}`} className="hint">
                  {t.testIsCriticalHelp}
                </p>
              </div>
              <div>
                <Save className="quiet">{t.judgeSave}</Save>
              </div>
            </form>
          </Fold>
        </div>
      )}
    </m.li>
  );
}

function Earlier({
  run,
  unread,
  open,
  onToggle,
}: {
  run: TestRun;
  unread: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const outcome = useOutcome();
  const score = useScore();
  return (
    <li className="stack tight rehearsal-row">
      <div className="row row-apart">
        <span className="stack tight">
          <strong>
            {run.finishedAt && !run.failure && run.passed === null && !unread ? t.testLeft : outcome(run)}
          </strong>
          <span className="small">{score(run)}</span>
          <span className="small muted">
            <bdi>{modelOf(run)}</bdi> · <bdi>{date(run.startedAt)}</bdi>
          </span>
        </span>
        {run.played > 0 && (
          <button
            className="quiet"
            aria-expanded={open}
            aria-label={`${open ? t.testHide : t.testShow}. ${date(run.startedAt)}`}
            onClick={onToggle}
          >
            <Icon name={open ? 'up' : 'down'} size={20} />
            {open ? t.testHide : t.testShow}
          </button>
        )}
      </div>
      {open && <Past id={run.id} unread={unread} />}
    </li>
  );
}

function Past({ id, unread }: { id: string; unread: boolean }) {
  const t = useText();
  const { value, error, retry } = useRecord<AgentTests>(`${testsPath}?run=${id}`);
  if (error) return <LoadFault label={t.testLoadError} onRetry={retry} />;
  if (!value?.shown) return <ThreadLoader label={t.loading} />;
  const caseOf = new Map(value.shown.cases.map((one) => [one.slot, one]));
  return (
    <ul className="verdicts">
      {value.shown.results.map((result) => (
        <Conversation
          key={result.slot}
          result={result}
          one={caseOf.get(result.slot)!}
          run={unread ? id : undefined}
        />
      ))}
    </ul>
  );
}
