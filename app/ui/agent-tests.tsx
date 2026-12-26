'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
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
import { Page } from './frame';
import { Bubble } from './outreach-words';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { ThreadLoader } from './thread-line';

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
      {error && (
        <div role="alert" className="row">
          <p>{t.testLoadError}</p>
          <button className="quiet" onClick={retry}>
            {t.retry}
          </button>
        </div>
      )}
      {!value && !error && <ThreadLoader label={t.loading} />}
      {value && (
        <>
          <State value={value} />
          {!value.mayEdit && <p className="muted">{t.agentLeadOnly}</p>}
          {value.mayEdit && !running && <Start value={value} />}
          {value.shown && <Results value={value} shown={value.shown} judging={unread === value.shown.id} />}
          {value.runs.length > 1 && (
            <section className="section" aria-labelledby="test-earlier">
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

function State({ value }: { value: AgentTests }) {
  const t = useText();
  const { active, busy, run: act } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const change = useTestChange();
  const outcome = useOutcome();
  const score = useScore();
  const list = useList();
  const [run] = value.runs;
  if (!run)
    return (
      <section className="flow-state">
        <div>
          <h2>{t.testNever}</h2>
          <p className="small">{t.testNeverHelp}</p>
        </div>
      </section>
    );
  const running = !run.finishedAt;
  return (
    <section
      className="flow-state"
      data-on={run.passed && !run.changed.length ? '' : undefined}
      aria-live="polite"
    >
      <div>
        <h2>{outcome(run)}</h2>
        {!running && !run.failure && <p>{score(run)}</p>}
        {running && <progress value={run.played} max={50} aria-label={t.agentTestTitle} />}
        <p className="small">
          <bdi>{fill(t.testBy, { by: run.by ?? '', time: date(run.startedAt) })}</bdi>
          <br />
          <bdi>{modelOf(run)}</bdi>
        </p>
        {!running && run.passed && !run.changed.length && <p className="small">{t.testPassedHelp}</p>}
        {!running && run.passed === false && <p className="small">{t.testFailedHelp}</p>}
        {!running && !run.failure && run.changed.length > 0 && (
          <p className="notice warning">
            {fill(t.testDue, { parts: list(run.changed.map((part) => t[changedNames[part]])) })}
          </p>
        )}
      </div>
      {running && value.mayEdit && (
        <button
          className="quiet"
          disabled={busy}
          onClick={() => void act(() => change({ action: 'stop', run: run.id }))}
        >
          {t.testStop}
        </button>
      )}
      {run.passed && (
        <Link className="line-link" href="/settings/agent">
          {t.testToTopics}
        </Link>
      )}
    </section>
  );
}

function Start({ value }: { value: AgentTests }) {
  const t = useText();
  const { busy, run } = useWorkspace();
  const change = useTestChange();
  const [newest] = value.runs;
  if (value.missing.length)
    return (
      <section className="section" aria-labelledby="test-missing">
        <h2 id="test-missing">{t.testMissing}</h2>
        <ul className="lines">
          {value.missing.map((part) => (
            <li className="line" key={part}>
              <span>{t[missingParts[part][0]]}</span>
              <Link className="line-link" href={missingParts[part][1]}>
                {t.testOpenPage}
                <span className="sr-only">: {t[missingParts[part][0]]}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <div className="stack tight">
      <div>
        <button
          // Reading what is left comes before another run.
          className={newest?.finishedAt && !newest.failure && newest.passed === null ? 'quiet' : 'primary'}
          disabled={busy}
          onClick={() => void run(() => change({ action: 'start' }))}
        >
          {value.runs.length ? t.testAgain : t.testStart}
        </button>
      </div>
      <p className="hint">{t.testCost}</p>
    </div>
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
  const rows = (results: TestResult[], heading: string, id: string, help?: string) =>
    results.length > 0 && (
      <section className="section" aria-labelledby={id}>
        <h2 id={id}>{fill(heading, { count: count(results.length) })}</h2>
        {help && <p className="muted">{help}</p>}
        <ul className="verdicts">
          {results.map((result) => (
            <Conversation
              key={`${result.slot} ${result.verdict}`}
              result={result}
              one={caseOf.get(result.slot)!}
              run={judging ? shown.id : undefined}
            />
          ))}
        </ul>
      </section>
    );
  return (
    <>
      {untested.length > 0 && (
        <p className="notice warning">
          {fill(t.testUntested, {
            topics: list(untested.map(({ nameEn, nameAr }) => (locale === 'ar' ? nameAr : nameEn))),
          })}
        </p>
      )}
      {judging && rows(waiting, t.testToRead, 'test-read', t.testToReadHelp)}
      {rows(wrong, t.testWrong, 'test-wrong')}
      <section className="section" aria-labelledby="test-groups">
        <h2 id="test-groups">{t.testAll}</h2>
        {groups.map((group) => {
          const inside = shown.results.filter(({ slot }) => caseOf.get(slot)?.group === group);
          if (!inside.length) return null;
          const good = inside.filter(({ verdict }) => verdict === 'right').length;
          return (
            <details key={group}>
              <summary>
                {fill(t.testGroup, {
                  group: t[groupNames[group]],
                  right: count(good),
                  total: count(inside.length),
                })}
              </summary>
              <ul className="verdicts">
                {inside.map((result) => (
                  <Conversation key={result.slot} result={result} one={caseOf.get(result.slot)!} />
                ))}
              </ul>
            </details>
          );
        })}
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
    <details>
      <summary>{t.testSummary}</summary>
      {lines.map(([label, words]) => (
        <p className="small" key={label}>
          <strong>{label}</strong> <bdi>{words}</bdi>
        </p>
      ))}
    </details>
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
  return (
    <li className="verdict stack" aria-label={title}>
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
        <p className={verdict === 'wrong' ? 'notice warning' : 'small'}>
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
        </p>
      )}
      {run && !verdict && (
        <div className="stack tight">
          <div>
            <button
              className="quiet"
              disabled={busy}
              aria-label={`${t.judgeRight}. ${title}`}
              onClick={() => void act(() => change({ action: 'judge', run, slot, right: true }))}
            >
              {t.judgeRight}
            </button>
          </div>
          <details>
            <summary aria-label={`${t.judgeWrong}. ${title}`}>{t.judgeWrong}</summary>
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
                <button className="quiet" disabled={busy}>
                  {t.judgeSave}
                </button>
              </div>
            </form>
          </details>
        </div>
      )}
    </li>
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
      <div className="row">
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
  if (error)
    return (
      <div role="alert" className="row">
        <p>{t.testLoadError}</p>
        <button className="quiet" onClick={retry}>
          {t.retry}
        </button>
      </div>
    );
  if (!value?.shown) return <ThreadLoader label={t.loading} />;
  const caseOf = new Map(value.shown.cases.map((one) => [one.slot, one]));
  return (
    <ul className="verdicts">
      {value.shown.results.map((result) => (
        <Conversation
          key={`${result.slot} ${result.verdict}`}
          result={result}
          one={caseOf.get(result.slot)!}
          run={unread ? id : undefined}
        />
      ))}
    </ul>
  );
}
