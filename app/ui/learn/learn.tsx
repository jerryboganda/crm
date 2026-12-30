'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  chapters,
  type Condition,
  type Learner,
  type Lesson,
  type Pace,
} from '../../../src/learning/catalogue';
import type { en } from '../../language';
import { Empty } from '../empty';
import { Page } from '../frame';
import { Icon } from '../icons';
import { fill, useText } from '../preferences';
import { useFormats } from '../session';
import { ThreadStroke } from '../thread-line';
import { State } from '../toolbar';
import { useHost, useRun } from './host';
import { findLessons, titleOf, useLearning, whyOf } from './progress';
import { WelcomeDialog } from './welcome';

const paces = ['day', 'week', 'month'] as const satisfies readonly Pace[];
const paceTitles = {
  day: 'learnFirstDay',
  week: 'learnFirstWeek',
  month: 'learnFirstMonth',
  all: 'learnEverything',
} as const;
const paceNotes = {
  day: 'learnFirstDayNote',
  week: 'learnFirstWeekNote',
  month: 'learnFirstMonthNote',
  all: 'learnEverythingNote',
} as const;
type View = Pace | 'all';

export const waitsFor = {
  shifts: 'learnWaits_shifts',
  comments: 'learnWaits_comments',
  email: 'learnWaits_email',
  suggestions: 'learnWaits_suggestions',
  agent: 'learnWaits_agent',
  businesses: 'learnWaits_businesses',
} as const satisfies Record<Condition, keyof typeof en>;

/** One lesson is a stop on the thread of its path. */
function Lessons({ lessons, numbered }: { lessons: Lesson[]; numbered?: boolean }) {
  const t = useText();
  const { base, timeZone } = useHost();
  const { count } = useFormats(timeZone);
  const { asleep, finished, changed, next } = useLearning();
  return (
    <ol className="learn-list">
      {lessons.map((lesson, index) => {
        const done = finished(lesson);
        const waits = asleep.includes(lesson) && lesson.when;
        return (
          <li key={lesson.id} className={done ? 'is-done' : lesson.id === next?.id ? 'is-next' : undefined}>
            <Link href={`${base}/${lesson.id}`}>
              <span className="learn-node" aria-hidden="true">
                {done ? (
                  <Icon name="check" size={18} />
                ) : numbered ? (
                  count(index + 1)
                ) : (
                  <Icon name="play" size={16} />
                )}
              </span>
              <span className="learn-words">
                <strong>{t[titleOf(lesson.id)]}</strong>
                <span className="muted">{waits ? t[waitsFor[waits]] : t[whyOf(lesson.id)]}</span>
              </span>
              {done ? (
                <State tone="good">{t.learnFinished}</State>
              ) : changed(lesson) ? (
                <State tone="wait">{t.learnChanged}</State>
              ) : (
                <span className="small muted">{t.learnMinute}</span>
              )}
              <Icon name="chevron" size={20} />
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

function Chapters({ lessons }: { lessons: Lesson[] }) {
  const t = useText();
  const { count } = useFormats(useHost().timeZone);
  const { finished } = useLearning();
  return chapters
    .map((chapter) => ({ chapter, own: lessons.filter((lesson) => lesson.chapter === chapter) }))
    .filter(({ own }) => own.length)
    .map(({ chapter, own }) => (
      <section key={chapter} className="learn-chapter">
        <div className="learn-path-head">
          <h3>{t[`learnChapter_${chapter}`]}</h3>
          <span className="small muted">
            {fill(t.learnProgress, { done: count(own.filter(finished).length), total: count(own.length) })}
          </span>
        </div>
        <Lessons lessons={own} />
      </section>
    ));
}

export function Learn() {
  const t = useText();
  const run = useRun();
  const { base, learner, timeZone, known, keeps } = useHost();
  const { count } = useFormats(timeZone);
  const { all, asleep, path, finished, fresh, wished, next, marked, save } = useLearning();
  const [welcome, setWelcome] = useState(false);
  const [asked, setAsked] = useState('');
  // What was new when the page opened stays on it, although looking at it settles that.
  const [came] = useState(fresh);
  const wanted = useSearchParams().get('show');
  const stages = paces.filter((pace) => path[pace].length);
  const present = stages.find((pace) => !path[pace].every(finished)) ?? stages.at(-1);
  const view: View = wanted === 'all' ? 'all' : (stages.find((pace) => pace === wanted) ?? present ?? 'all');

  const inConsole = learner === 'operator';
  const looks = !inConsole && keeps && (!known || all.some(({ id }) => !known.includes(id)));
  useEffect(() => {
    // Nobody asked for this, so nobody is told if it fails. The next visit tries again.
    if (looks) void save({ action: 'known', lessons: all.map(({ id }) => id) }).catch(() => {});
    // Once for each visit: what comes later is told on the next one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!all.length)
    return (
      <Page title={t.learn}>
        <Empty
          icon="lock"
          title={t.learnNotYours}
          action={
            <Link className="button quiet" href="/today">
              {t.goToday}
            </Link>
          }
        />
      </Page>
    );
  const done = all.filter(finished).length;
  const shares = stages.map((pace) => path[pace].filter(finished).length / path[pace].length);
  // The line reaches as far as the stages are finished in their order, and then a part of the way.
  const full = shares.findIndex((share) => share < 1);
  const reached = full < 0 ? 1 : (full + shares[full]) / stages.length;
  const found = findLessons([...all, ...asleep], asked);
  const leads = (['owner', 'admin', 'manager', 'lead'] as Learner[]).includes(learner);
  return (
    <Page
      title={t.learn}
      note={inConsole ? t.learnConsoleNote : t.learnNote}
      actions={
        <>
          {leads && (
            <Link className="button quiet" href="/learn/team">
              <Icon name="users" size={20} />
              {t.learnTeam}
            </Link>
          )}
          {!inConsole && keeps && (
            <button className="quiet" onClick={() => setWelcome(true)}>
              <Icon name="play" size={20} />
              {t.learnWelcomeAgain}
            </button>
          )}
        </>
      }
    >
      <section className="next-up learn-next" aria-label={t.learnUpNext}>
        <div className="next-head">
          <h2>{next ? t.learnUpNext : t.learnAllDone}</h2>
          <span className="learn-count">
            {fill(t.learnProgress, { done: count(done), total: count(all.length) })}
          </span>
        </div>
        {next ? (
          <>
            <p className="learn-name">{t[titleOf(next.id)]}</p>
            <p>{t[whyOf(next.id)]}</p>
            {wished[0]?.lesson === next && (
              <p className="small">{fill(t.learnSuggestedBy, { name: wished[0].by })}</p>
            )}
          </>
        ) : (
          <p>{t.learnAllDoneNote}</p>
        )}
        <span className={`threadline ${full < 0 ? 'is-whole' : ''}`} aria-hidden="true">
          <ThreadStroke reached={reached} />
        </span>
        {next && (
          <Link className="button" href={`${base}/${next.id}`}>
            <Icon name="play" size={20} />
            {t.learnStart}
          </Link>
        )}
      </section>

      {came.length > 0 && (
        <section className="learn-path stack">
          <div className="learn-path-head">
            <h2>{t.learnFresh}</h2>
            <p className="muted">{t.learnFreshNote}</p>
          </div>
          <Lessons lessons={came} />
        </section>
      )}
      {wished.length > 0 && (
        <section className="learn-path stack">
          <div className="learn-path-head">
            <h2>{t.learnSuggested}</h2>
            <p className="muted">
              {fill(t.learnSuggestedBy, { name: [...new Set(wished.map(({ by }) => by))].join(' · ') })}
            </p>
          </div>
          <Lessons lessons={wished.map(({ lesson }) => lesson)} />
        </section>
      )}

      <div className="learn-path stack">
        {stages.length > 1 && (
          <nav className="learn-stages" aria-label={t.learnStages}>
            {[...stages, 'all' as const].map((pace) => {
              const own = pace === 'all' ? all : path[pace];
              return (
                <Link
                  key={pace}
                  href={`${base}?show=${pace}`}
                  replace
                  scroll={false}
                  aria-current={view === pace ? 'page' : undefined}
                >
                  <strong>{t[paceTitles[pace]]}</strong>
                  <span className="small">
                    {fill(t.learnCount, {
                      done: count(own.filter(finished).length),
                      total: count(own.length),
                    })}
                  </span>
                </Link>
              );
            })}
          </nav>
        )}
        <div className="learn-path-head">
          <h2>{t[paceTitles[view]]}</h2>
          <p className="muted">{t[paceNotes[view]]}</p>
        </div>
        {view === 'all' && (
          <label className="learn-search">
            <span>{t.learnFind}</span>
            <input type="search" value={asked} onChange={(event) => setAsked(event.target.value)} />
          </label>
        )}
        {view !== 'all' ? (
          path[view].length > 8 && view === 'month' ? (
            <Chapters lessons={path[view]} />
          ) : (
            <Lessons lessons={path[view]} numbered />
          )
        ) : asked.trim() ? (
          <>
            <p className="small muted" role="status">
              {found.length ? fill(t.learnFound, { count: count(found.length) }) : t.learnFoundNone}
            </p>
            <Lessons lessons={found} />
          </>
        ) : (
          <>
            <Chapters lessons={all} />
            {asleep.length > 0 && (
              <section className="learn-chapter">
                <div className="learn-path-head">
                  <h3>{t.learnAsleep}</h3>
                  <span className="small muted">{t.learnAsleepNote}</span>
                </div>
                <Lessons lessons={asleep} />
              </section>
            )}
          </>
        )}
      </div>

      {keeps && !inConsole && (
        <section className="learn-foot stack tight">
          <label className="choice">
            <input
              type="checkbox"
              checked={!marked('no-recall')}
              onChange={(event) => {
                const action = event.target.checked ? 'unmark' : 'mark';
                void run(() => save({ action, mark: 'no-recall' }));
              }}
            />
            <span>
              {t.learnRecallOn}
              <span className="hint">{t.learnRecallNote}</span>
            </span>
          </label>
          {learner !== 'owner' && <p className="small muted">{t.learnSeen}</p>}
        </section>
      )}
      {welcome && <WelcomeDialog onClose={() => setWelcome(false)} />}
    </Page>
  );
}
