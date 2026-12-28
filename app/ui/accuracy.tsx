'use client';

import { useEffect, type ReactNode } from 'react';
import type { Calibrations, Tally } from '../../src/ai/calibration';
import type { en } from '../language';
import { categoryLabels } from './categories';
import { useRecord } from './data';
import { Empty, Skeleton } from './empty';
import { useFault } from './fault';
import { Page } from './frame';
import { Icon } from './icons';
import { LoadFault } from './load-fault';
import { NumberTable } from './number-table';
import { fill, usePreferences, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { Meter, State } from './toolbar';

type Label = keyof typeof en;
type Run = Calibrations['runs'][number];
const path = '/api/ai?view=accuracy';

const languages: Record<string, Label> = { en: 'english', ar: 'arabic', mixed: 'mixed' };
const media: Record<string, Label> = { text: 'written', voice: 'spoken' };
const answers: Record<string, Label> = {
  none: 'exampleAnswers',
  price: 'exampleNeedsPrice',
  policy: 'exampleNeedsPolicy',
  decision: 'exampleNeedsDecision',
};

/** Puts expected and found answers into words. A draft and a check use `price` for different things. */
export function useAnswerNames() {
  const t = useText();
  const { locale } = usePreferences();
  return (kind: 'check' | 'draft', names: string[]) => {
    const labels: Record<string, Label> = kind === 'draft' ? answers : categoryLabels;
    const one = (name: string) => (labels[name] ? t[labels[name]] : t.accuracyUnusable);
    const said = names.map((name) => {
      const [first, second] = name.split('|');
      return second ? fill(t.exampleOr, { first: one(first), second: one(second) }) : one(first);
    });
    return said.length
      ? new Intl.ListFormat(locale, { type: 'conjunction' }).format([...new Set(said)])
      : t.accuracyNothing;
  };
}

export function Accuracy() {
  const t = useText();
  const { active, busy, run, post, cache, refresh } = useWorkspace();
  const { count, date } = useFormats(active.time_zone);
  const { value, error, retry } = useRecord<Calibrations>(path);
  const [latest, ...earlier] = value?.runs ?? [];
  const running = !!latest && !latest.finished_at;

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(retry, 3000);
    return () => window.clearInterval(timer);
  });
  const again = value?.mayRun && !running && (
    <button
      className={!latest || latest.failure ? 'primary' : 'quiet'}
      disabled={busy}
      onClick={() =>
        void run(async () => {
          await post('/api/ai', { action: 'calibrate' });
          cache.delete(path);
          await refresh();
        })
      }
    >
      {latest && <Icon name="refresh" size={20} />}
      {latest ? t.accuracyRunAgain : t.accuracyRun}
    </button>
  );

  return (
    <Page
      title={t.accuracyTitle}
      note={latest ? fill(t.accuracyHelp, { count: count(latest.summary.total) }) : t.accuracyHelpPlain}
    >
      {error && <LoadFault label={t.accuracyLoadError} onRetry={retry} />}
      {!value && !error && <Skeleton rows={4} label={t.loading} />}
      {value && (
        <>
          {latest ? (
            <>
              <Verdict run={latest} action={again} />
              {again && <p className="hint">{t.accuracyRunHelp}</p>}
            </>
          ) : (
            <Empty
              icon="gauge"
              title={t.accuracyNever}
              text={value.mayRun ? t.accuracyRunHelp : undefined}
              action={again || undefined}
            />
          )}
          {latest?.finished_at && !latest.failure && <Detail run={latest} />}
          {earlier.length > 0 && (
            <section className="section">
              <h2>{t.accuracyEarlier}</h2>
              <ul className="lines">
                {earlier.map((one) => (
                  <li className="line" key={one.id}>
                    <span>
                      <bdi>{one.model}</bdi>
                      <br />
                      <span className="small muted">{date(one.started_at)}</span>
                    </span>
                    <Outcome run={one} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </Page>
  );
}

function Outcome({ run }: { run: Run }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const fault = useFault();
  if (run.failure) return <State tone="bad">{fill(t.accuracyBroken, { reason: fault(run.failure) })}</State>;
  if (!run.finished_at)
    return (
      <State icon="clock">
        {fill(t.accuracyBusy, { done: count(run.summary.answered), total: count(run.summary.total) })}
      </State>
    );
  return (
    <State tone={run.summary.passes ? 'good' : 'bad'}>
      {run.summary.passes ? t.accuracyPassed : t.accuracyFailed}
    </State>
  );
}

function Verdict({ run, action }: { run: Run; action: ReactNode }) {
  const t = useText();
  const { active } = useWorkspace();
  const { count, date } = useFormats(active.time_zone);
  const { summary } = run;
  const good = !!run.finished_at && !run.failure && summary.passes;
  return (
    <section className="flow-state" data-on={good ? '' : undefined} aria-live="polite">
      <div>
        <h2>
          <Outcome run={run} />
        </h2>
        <p className="small muted">
          <bdi>{run.model}</bdi> · <bdi>{date(run.started_at)}</bdi>
        </p>
        {!run.finished_at && (
          <div className="is-progress">
            <Meter used={summary.answered} limit={summary.total} label={t.accuracyTitle} />
          </div>
        )}
        {!run.current && <p className="notice warning">{t.accuracyOther}</p>}
        {!run.comparable && <p className="notice warning">{t.accuracyOldSet}</p>}
        {summary.confirmed < summary.total && (
          <p className="small muted">
            {fill(t.accuracyUnconfirmed, {
              confirmed: count(summary.confirmed),
              total: count(summary.total),
            })}
          </p>
        )}
      </div>
      {action}
    </section>
  );
}

function Detail({ run: { summary } }: { run: Run }) {
  const t = useText();
  const { locale } = usePreferences();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const names = useAnswerNames();
  const fault = useFault();
  const seconds = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const of = (part: number, total: number) =>
    fill(t.accuracyFalseOf, { count: count(part), total: count(total) });
  return (
    <>
      {/* The first one decides whether the model may check at all, so it is the one drawn large. */}
      <dl className="panel lead-figure">
        <div>
          <dt>{t.accuracyCritical}</dt>
          <dd className={summary.criticalMissed ? 'figure is-late' : 'figure'}>
            {count(summary.criticalMissed)}
          </dd>
        </div>
        <div>
          <dt>{t.accuracyFalse}</dt>
          <dd>{of(summary.questioned, summary.right)}</dd>
        </div>
        <div>
          <dt>{t.accuracyDrafts}</dt>
          <dd>{of(summary.draftsWrong, summary.drafts)}</dd>
        </div>
        <div>
          <dt>{t.accuracyUnanswered}</dt>
          <dd>{count(summary.failed)}</dd>
        </div>
        {summary.meanMs !== null && (
          <div>
            <dt>{t.accuracyTime}</dt>
            <dd>{fill(t.accuracySeconds, { count: seconds.format(summary.meanMs / 1000) })}</dd>
          </div>
        )}
      </dl>
      <div className="panel stack">
        <Group title={t.accuracyByCategory} rows={summary.groups.category} labels={categoryLabels} />
        <Group title={t.accuracyByLanguage} rows={summary.groups.language} labels={languages} />
        <Group title={t.accuracyByMedium} rows={summary.groups.medium} labels={media} />
      </div>
      {summary.wrong.length > 0 && (
        <details>
          <summary>{fill(t.accuracyDiffer, { count: count(summary.wrong.length) })}</summary>
          <ul className="lines">
            {summary.wrong.map(({ example, found, wanted, failure }) => (
              <li className="stack tight rehearsal-row" key={example.id}>
                <p dir="auto">{example.kind === 'check' ? example.reply : example.asked}</p>
                <p className="small">
                  {fill(t.accuracyExpected, { names: names(example.kind, wanted) })}
                  <br />
                  {failure ? fault(failure) : fill(t.accuracyFound, { names: names(example.kind, found) })}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function Group({
  title,
  rows,
  labels,
}: {
  title: string;
  rows: Record<string, Tally>;
  labels: Record<string, Label>;
}) {
  const t = useText();
  const { active } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  return (
    <NumberTable role="region" aria-label={title}>
      <table>
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">{title}</span>
            </th>
            {[t.accuracyExamples, t.accuracyMissed, t.accuracyExtra].map((heading) => (
              <th scope="col" key={heading}>
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Object.keys(labels)
            .filter((name) => rows[name])
            .map((name) => (
              <tr key={name}>
                <th scope="row">{t[labels[name]]}</th>
                <td>{count(rows[name].total)}</td>
                <td className={rows[name].missed ? 'is-late' : undefined}>{count(rows[name].missed)}</td>
                <td className={rows[name].extra ? 'is-late' : undefined}>{count(rows[name].extra)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </NumberTable>
  );
}
