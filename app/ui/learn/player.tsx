'use client';

import { useReducedMotion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Lesson } from '../../../src/learning/catalogue';
import { Empty } from '../empty';
import { Page } from '../frame';
import { Icon } from '../icons';
import { LoadFault } from '../load-fault';
import { fill, useText } from '../preferences';
import { useFormats } from '../session';
import { ThreadLoader, ThreadStroke } from '../thread-line';
import { Tick } from '../toolbar';
import { withChange, type Check, type LessonContent, type Scene } from './content';
import { useHost, useRun } from './host';
import { loadLesson, usePick, type Loaded } from './load';
import { Practice } from './practice';
import { titleOf, useLearning, whyOf } from './progress';
import { useTour } from './spotlight';
import { Stage } from './stage';

/** How long each part of a scene takes. Together they stay under five seconds. */
const beats = { open: 1000, point: 850, press: 280, result: 1100 } as const;
type Beat = keyof typeof beats | 'rest';
const after = (beat: Beat, scene: Scene): Beat =>
  beat === 'open'
    ? scene.press
      ? 'point'
      : 'result'
    : beat === 'point'
      ? 'press'
      : beat === 'press'
        ? 'result'
        : 'rest';

/** Runs one scene. A pause keeps what is left of the present part, so it goes on from there. */
function useBeats(scene: Scene, run: string, still: boolean) {
  const [now, setNow] = useState<{ run: string; beat: Beat }>({
    run,
    beat: 'open',
  });
  const [paused, setPaused] = useState(false);
  const left = useRef({ part: '', time: 0 });
  const beat = still ? 'rest' : now.run === run ? now.beat : 'open';
  useEffect(() => {
    if (beat === 'rest' || paused) return;
    const part = `${run}/${beat}`;
    if (left.current.part !== part) left.current = { part, time: beats[beat] };
    const began = performance.now();
    const timer = window.setTimeout(() => setNow({ run, beat: after(beat, scene) }), left.current.time);
    return () => {
      window.clearTimeout(timer);
      left.current.time -= performance.now() - began;
    };
  }, [beat, paused, run, scene]);
  return { beat, paused: paused && beat !== 'rest', setPaused };
}

/** The screen as it is in one scene, worked out from the start so that Previous is exact. */
const shownAt = ({ start, scenes }: LessonContent, at: number, over: boolean) =>
  scenes.slice(0, at + 1).reduce((shown, scene, index) => {
    const opened = withChange(shown, scene.show);
    return index < at || over ? withChange(opened, scene.then) : opened;
  }, start);

function Watch({
  content,
  at,
  onBack,
  onNext,
}: {
  content: Loaded;
  at: number;
  onBack?: () => void;
  onNext: () => void;
}) {
  const t = useText();
  const pick = usePick();
  const { count } = useFormats(useHost().timeZone);
  const still = !!useReducedMotion();
  const [again, setAgain] = useState(0);
  const scene = content.scenes[at];
  const { beat, paused, setPaused } = useBeats(scene, `${at}/${again}`, still);
  // A still picture shows what to press, with a ring around it. The next picture shows what came of it.
  const over = still ? !scene.press : beat === 'result' || beat === 'rest';
  const { Screen } = content;
  return (
    <>
      <div className="player-part">
        <div className="player-words">
          <p className="player-say" role="status">
            {pick(scene.say)}
          </p>
        </div>
        <div className="stage-place">
          <Stage
            label={pick(scene.say)}
            paused={paused}
            look={scene.look}
            hand={!still && !over && beat !== 'open' ? scene.press : undefined}
            pressed={beat === 'press' ? scene.press : undefined}
            ring={still ? [scene.press, scene.look] : undefined}
          >
            <Screen shown={shownAt(content, at, over)} />
          </Stage>
          <div className="lesson-line">
            <span className="small muted">
              {fill(t.learnScene, {
                at: count(at + 1),
                total: count(content.scenes.length),
              })}
            </span>
            <button className="text" disabled={beat === 'rest'} onClick={() => setPaused(!paused)}>
              <Icon name={paused ? 'play' : 'pause'} size={18} />
              {paused ? t.learnResume : t.learnPause}
            </button>
            <button
              className="text"
              disabled={still}
              onClick={() => {
                setPaused(false);
                setAgain(again + 1);
              }}
            >
              <Icon name="refresh" size={18} />
              {t.learnReplay}
            </button>
          </div>
        </div>
      </div>
      <Bar onBack={onBack}>
        <button
          className="primary"
          onClick={() => {
            setPaused(false);
            onNext();
          }}
        >
          {t.learnNext}
          <Icon name="arrow" size={20} />
        </button>
      </Bar>
    </>
  );
}

const Bar = ({ onBack, children }: { onBack?: () => void; children: ReactNode }) => {
  const t = useText();
  return (
    <div className="foot-bar player-bar">
      {onBack && (
        <button className="quiet" onClick={onBack}>
          <Icon name="back" size={20} />
          {t.learnBefore}
        </button>
      )}
      {children}
    </div>
  );
};

export function Question({ check, onRight }: { check: Check; onRight: () => void }) {
  const t = useText();
  const pick = usePick();
  const [chosen, setChosen] = useState<number>();
  const answer = chosen === undefined ? undefined : check.answers[chosen];
  return (
    <div className="player-check">
      <h2>{pick(check.ask)}</h2>
      <div className="player-answers">
        {check.answers.map(({ text, right }, index) => (
          <button
            key={index}
            className={`quiet ${index === chosen ? (right ? 'is-right' : 'is-other') : ''}`}
            aria-pressed={index === chosen}
            onClick={() => {
              setChosen(index);
              if (right) onRight();
            }}
          >
            {index === chosen && <Icon name={right ? 'check' : 'undo'} size={20} />}
            {pick(text)}
          </button>
        ))}
      </div>
      <p className="player-help" role="status">
        {answer && pick(answer.because)} {answer && !answer.right && t.learnAnswerAgain}
      </p>
    </div>
  );
}

function End({ lesson, onAgain }: { lesson: Lesson; onAgain: () => void }) {
  const t = useText();
  const { all, path, finished } = useLearning();
  const { base } = useHost();
  const tour = useTour();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const pace = Object.values(path).find((lessons) => lessons.some(({ id }) => id === lesson.id)) ?? all;
  const next = [...pace, ...all].find((one) => one.id !== lesson.id && !finished(one));
  return (
    <div className="player-end">
      <Tick size={64} />
      <h2 ref={heading} tabIndex={-1}>
        {t.learnEnd}
      </h2>
      <p className="muted">{t.learnEndNote}</p>
      <div className="row">
        <button className="primary" onClick={() => tour(lesson)}>
          <Icon name="target" size={20} />
          {t.learnShowReal}
        </button>
        {next && (
          <Link className="button quiet" href={`${base}/${next.id}`}>
            {fill(t.learnNextLesson, { name: t[titleOf(next.id)] })}
          </Link>
        )}
        <button className="text" onClick={onAgain}>
          {t.learnReplay}
        </button>
      </div>
    </div>
  );
}

type Part = 'watch' | 'try' | 'ask' | 'real';

function Player({ lesson, content }: { lesson: Lesson; content: Loaded }) {
  const t = useText();
  const run = useRun();
  const { finished, save } = useLearning();
  const [part, setPart] = useState<Part>('watch');
  const [scene, setScene] = useState(0);
  const [tasks, setTasks] = useState(0);
  const [done, setDone] = useState(false);
  const parts: Part[] = ['watch', 'try', ...(content.check ? (['ask'] as const) : []), 'real'];
  const index = parts.indexOf(part);
  const forward = useRef<HTMLButtonElement>(null);
  const inPart =
    part === 'watch'
      ? scene / content.scenes.length
      : part === 'try'
        ? tasks / content.practice.tasks.length
        : done
          ? 0.9
          : 0;
  const names = {
    watch: t.learnWatch,
    try: t.learnTry,
    ask: t.learnAsk,
    real: t.learnReal,
  };

  useEffect(() => {
    if (done) forward.current?.focus({ preventScroll: true });
  }, [done]);

  function go(next: Part) {
    setDone(false);
    setTasks(0);
    setPart(next);
    if (next === 'real' && !finished(lesson)) void run(() => save({ action: 'finish', lesson: lesson.id }));
  }
  const next = parts[index + 1];
  const last = content.scenes.length - 1;
  return (
    <div className="player">
      <div className="threadline player-path">
        <ThreadStroke reached={part === 'real' ? 1 : (index + inPart) / (parts.length - 1)} />
        <ol>
          {parts.map((name, at) => (
            <li
              key={name}
              className={at <= index ? 'is-done' : undefined}
              aria-current={at === index ? 'step' : undefined}
            >
              {names[name]}
            </li>
          ))}
        </ol>
      </div>
      {part === 'watch' && (
        <Watch
          content={content}
          at={scene}
          onBack={scene ? () => setScene(scene - 1) : undefined}
          onNext={() => (scene < last ? setScene(scene + 1) : go('try'))}
        />
      )}
      {(part === 'try' || part === 'ask') && (
        <>
          {part === 'try' ? (
            <Practice {...content} onStep={setTasks} onDone={() => setDone(true)} />
          ) : (
            <Question check={content.check!} onRight={() => setDone(true)} />
          )}
          <Bar onBack={() => go(parts[index - 1])}>
            <button ref={forward} className={done ? 'primary' : 'quiet'} onClick={() => go(next)}>
              {done || part === 'ask' ? t.learnNext : t.learnPassTry}
              <Icon name="arrow" size={20} />
            </button>
          </Bar>
        </>
      )}
      {part === 'real' && (
        <End
          lesson={lesson}
          onAgain={() => {
            setScene(0);
            go('watch');
          }}
        />
      )}
    </div>
  );
}

/** The page of one lesson. */
export function LessonPage({ id }: { id: string }) {
  const t = useText();
  const { all, asleep } = useLearning();
  const { base } = useHost();
  const lesson = [...all, ...asleep].find((one) => one.id === id);
  const [content, setContent] = useState<Loaded>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { chapter } = lesson ?? {};
  const known = lesson?.id;
  useEffect(() => {
    if (!chapter || !known) return;
    let gone = false;
    setFailed(false);
    loadLesson({ chapter, id: known }).then(
      (found) => !gone && setContent(found),
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
    };
  }, [chapter, known, attempt]);

  const back = { href: base, label: t.learnToPath };
  if (!lesson)
    return (
      <Page title={t.learn} back={back}>
        <Empty
          icon="lock"
          title={t.learnNotYours}
          action={
            <Link className="button quiet" href={base}>
              {t.learnToPath}
            </Link>
          }
        />
      </Page>
    );
  return (
    <Page title={t[titleOf(lesson.id)]} note={t[whyOf(lesson.id)]} back={back}>
      {content ? (
        <Player key={lesson.id} lesson={lesson} content={content} />
      ) : failed ? (
        <LoadFault label={t.learnFailed} onRetry={() => setAttempt(attempt + 1)} />
      ) : (
        <ThreadLoader label={t.loading} />
      )}
    </Page>
  );
}
