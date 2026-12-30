'use client';

import { useEffect, useRef, useState } from 'react';
import { Icon } from '../icons';
import { useText } from '../preferences';
import { withChange, type Words } from './content';
import { usePick, type Loaded } from './load';
import { Stage } from './stage';

/** The person does it here, on a made-up customer. Everything stays in this component and is gone with it. */
export function Practice({
  Screen,
  practice: { start, tasks },
  onDone,
  onStep,
}: Pick<Loaded, 'Screen' | 'practice'> & {
  onDone: () => void;
  onStep?: (done: number) => void;
}) {
  const t = useText();
  const pick = usePick();
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState(start);
  const [draft, setDraft] = useState('');
  const [help, setHelp] = useState<Words>();
  const [pulse, setPulse] = useState(0);
  const list = useRef<HTMLOListElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const task = tasks.at(at);
  const over = at >= tasks.length;

  // The control that was pressed is often gone afterwards, so the keyboard goes on from the next thing to do.
  useEffect(() => {
    if (at && !over && !stage.current?.contains(document.activeElement))
      list.current?.focus({ preventScroll: true });
  }, [at, over]);

  const point = (words: Words) => {
    setHelp(words);
    setPulse((count) => count + 1);
  };
  function press(name: string) {
    if (!task || over) return;
    // On a narrow screen the offers stand behind a button, as they do in the inbox.
    if (name === 'side') return setShown({ ...shown, pane: 'side' });
    if (name !== task.press) return point(task.hint);
    if (task.writes && !draft.trim()) {
      point(task.writes);
      return stage.current?.querySelector<HTMLElement>('textarea, input')?.focus();
    }
    const typed = draft.trim();
    setShown(
      withChange({ ...shown, draft: typed, ...(task.into && typed && { [task.into]: typed }) }, task.then),
    );
    setDraft('');
    setHelp(undefined);
    setAt(at + 1);
    onStep?.(at + 1);
    if (at + 1 === tasks.length) onDone();
  }

  return (
    <div className="player-part">
      <div className="player-words">
        <h2>{t.learnYourTurn}</h2>
        <ol className="player-tasks" ref={list} tabIndex={-1} aria-label={t.learnYourTurn}>
          {tasks.map(({ ask, press: name }, index) => (
            <li
              key={`${index}/${name}`}
              className={index < at ? 'is-done' : undefined}
              aria-current={index === at ? 'step' : undefined}
            >
              <span className="player-mark" aria-hidden="true">
                {index < at && <Icon name="check" size={18} />}
              </span>
              <span>
                {pick(ask)}
                {index < at && <span className="sr-only"> {t.learnFinished}</span>}
              </span>
            </li>
          ))}
        </ol>
        <p className="player-help" role="status">
          {over ? t.learnTried : help && pick(help)}
        </p>
        {!over && (
          <button className="text" onClick={() => point(task!.hint)}>
            {t.learnShowMe}
          </button>
        )}
      </div>
      <div ref={stage} className="stage-place">
        <Stage
          label={t.learnPractice}
          live
          ring={help && task ? [task.press] : undefined}
          pulse={pulse}
          draft={draft}
          into={task?.into}
          onPress={press}
          onWrite={setDraft}
        >
          <Screen shown={shown} />
        </Stage>
        <p className="lesson-line small muted">{t.learnMadeUp}</p>
      </div>
    </div>
  );
}
