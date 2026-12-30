'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { TeamLearning } from '../../../src/learning';
import { lessonOf, lessons as everyLesson, type Lesson } from '../../../src/learning/catalogue';
import { Empty, Skeleton } from '../empty';
import { Fold } from '../fold';
import { Page, Person } from '../frame';
import { Icon } from '../icons';
import { LoadFault } from '../load-fault';
import { fill, useText } from '../preferences';
import { useFormats, useWorkspace } from '../session';
import { Meter, State } from '../toolbar';
import { titleOf } from './progress';

type Mate = TeamLearning['people'][number];
const named = (ids: string[]) => ids.flatMap((id) => lessonOf(id) ?? []);

/** Who finished which lessons, for whoever leads them. */
export function TeamLessons() {
  const t = useText();
  const { active } = useWorkspace();
  const [people, setPeople] = useState<Mate[]>();
  const [fault, setFault] = useState<'denied' | 'failed'>();
  const load = useCallback(async () => {
    setFault(undefined);
    const response = await fetch('/api/learning', { headers: { 'x-workspace': active.id } }).catch(
      () => null,
    );
    if (!response?.ok) return setFault(response?.status === 403 ? 'denied' : 'failed');
    setPeople(((await response.json()) as TeamLearning).people);
  }, [active.id]);
  useEffect(() => void load(), [load]);
  return (
    <Page title={t.learnTeam} note={t.learnTeamNote} back={{ href: '/learn', label: t.learnToPath }}>
      {fault === 'denied' ? (
        <Empty icon="lock" title={t.denied} />
      ) : fault ? (
        <LoadFault label={t.learnTeamFailed} onRetry={() => void load()} />
      ) : !people ? (
        <Skeleton rows={4} label={t.loading} />
      ) : (
        <ul className="learn-team">
          {people.map((mate) => (
            <Mate key={mate.user_id} mate={mate} onChange={load} />
          ))}
        </ul>
      )}
    </Page>
  );
}

function Mate({ mate, onChange }: { mate: Mate; onChange: () => Promise<void> }) {
  const t = useText();
  const { active, busy, run, post, notify, snapshot } = useWorkspace();
  const { count } = useFormats(active.time_zone);
  const [chosen, setChosen] = useState('');
  const mine = mate.user_id === snapshot.viewer;
  const done = named(mate.done);
  const asked = named(mate.suggested);
  const open = named(mate.lessons).filter((one) => !done.includes(one) && !asked.includes(one));
  const progress = fill(t.learnProgress, { done: count(done.length), total: count(mate.lessons.length) });
  const send = (action: 'suggest-lesson' | 'take-back-lesson', lesson: string) =>
    void run(async () => {
      await post('/api/learning', { action, member: mate.user_id, lesson });
      setChosen('');
      await onChange();
      notify('saved');
    });
  return (
    <li className="panel stack tight">
      <div className="learn-mate">
        <Person id={mate.user_id} name={mate.name} travels={false} />
        <span className="muted small">{t[`learnerIs_${mate.learner}`]}</span>
        <span className="learn-mate-share">
          <Meter used={done.length} limit={mate.lessons.length} label={`${mate.name}: ${progress}`} />
          <span className="small">{progress}</span>
        </span>
      </div>
      {asked.length > 0 && (
        <ul className="lines">
          {asked.map(({ id }) => (
            <li key={id} className="line">
              <State tone="wait" icon="learn">
                {fill(t.learnYouSuggested, { name: t[titleOf(id)] })}
              </State>
              <button
                className="text"
                disabled={busy}
                aria-label={fill(t.learnTakeBackOne, { name: t[titleOf(id)] })}
                onClick={() => send('take-back-lesson', id)}
              >
                {t.learnTakeBack}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="row">
        {done.length > 0 && (
          <Fold look="text" label={t.learnSeeFinished}>
            <ul className="learn-done">
              {done.map(({ id }) => (
                <li key={id}>
                  <Icon name="check" size={18} />
                  {t[titleOf(id)]}
                </li>
              ))}
            </ul>
          </Fold>
        )}
        {!mine && open.length > 0 && (
          <Fold look="text" icon="learn" label={t.learnSuggest}>
            <form
              className="row"
              onSubmit={(event) => {
                event.preventDefault();
                send('suggest-lesson', chosen);
              }}
            >
              <label>
                {t.learnWhich}
                <select required value={chosen} onChange={(event) => setChosen(event.target.value)}>
                  <option value="" disabled>
                    {t.learnChoose}
                  </option>
                  {groups(open).map(([chapter, own]) => (
                    <optgroup key={chapter} label={t[`learnChapter_${chapter}`]}>
                      {own.map(({ id }) => (
                        <option key={id} value={id}>
                          {t[titleOf(id)]}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <button className="primary" disabled={busy || !chosen}>
                {t.learnSuggest}
              </button>
            </form>
            <p className="hint">{fill(t.learnSuggestNote, { name: mate.name })}</p>
          </Fold>
        )}
        {mine && (
          <Link className="line-link" href="/learn">
            {t.learnToPath}
          </Link>
        )}
      </div>
    </li>
  );
}

const groups = (open: Lesson[]) =>
  [...new Set(everyLesson.map(({ chapter }) => chapter))]
    .map((chapter) => [chapter, open.filter((one) => one.chapter === chapter)] as const)
    .filter(([, own]) => own.length);
