'use client';

import { useEffect, useState } from 'react';
import type { Lesson } from '../../../src/learning/catalogue';
import { useText } from '../preferences';
import { useWorkspace } from '../session';
import type { Check } from './content';
import { contentOf } from './content';
import { Question } from './player';
import { titleOf, useLearning } from './progress';

/** One question about a lesson of some days ago, while no customer waits. Nobody is told how it was answered. */
export function Recall() {
  const { due } = useLearning();
  return due && <Asked key={due.id} lesson={due} />;
}

function Asked({ lesson }: { lesson: Lesson }) {
  const t = useText();
  const { busy, run } = useWorkspace();
  const { save } = useLearning();
  const [check, setCheck] = useState<Check>();
  const [right, setRight] = useState(false);
  const { chapter, id } = lesson;
  // Without its words the question stays away until another time.
  useEffect(
    () =>
      void contentOf(chapter, id).then(
        (found) => setCheck(found.check),
        () => {},
      ),
    [chapter, id],
  );
  if (!check) return null;
  return (
    <section className="panel stack learn-recall" aria-label={t.learnRecall}>
      <div>
        <h2>{t.learnRecall}</h2>
        <p className="small muted">{t[titleOf(id)]}</p>
      </div>
      <Question check={check} onRight={() => setRight(true)} />
      <div className="row">
        <button
          className={right ? 'primary' : 'quiet'}
          disabled={busy}
          onClick={() => void run(() => save({ action: 'recall', lesson: id }))}
        >
          {right ? t.learnRecallDone : t.learnRecallSkip}
        </button>
        <button
          className="text"
          disabled={busy}
          onClick={() => void run(() => save({ action: 'mark', mark: 'no-recall' }))}
        >
          {t.learnRecallOff}
        </button>
      </div>
    </section>
  );
}
