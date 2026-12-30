'use client';

import { pathOf, questioned, type Lesson, type LessonId, type Mark } from '../../../src/learning/catalogue';
import { ar, en } from '../../language';
import { useHost } from './host';

const day = 86_400_000;
/** How long after a lesson one of its questions comes back. */
const recallAfter = [3 * day, 14 * day];

/** The lessons of this person here, and which of them are finished. */
export function useLearning() {
  const { lessons: all, asleep, done, known, suggested, learner, save } = useHost();
  const kept = (id: string) => done.find(({ lesson }) => lesson === id);
  const finished = ({ id, version }: Lesson) => (kept(id)?.version ?? 0) >= version;
  const path = pathOf(learner, all);
  const marked = (mark: Mark) => !!kept(mark);
  const wished = suggested.flatMap(({ lesson: id, by }) =>
    all.filter((one) => one.id === id && !finished(one)).map((lesson) => ({ lesson, by })),
  );
  return {
    all,
    asleep,
    path,
    first: path.day,
    finished,
    /** Finished once, before the lesson taught something new. */
    changed: (lesson: Lesson) => !!kept(lesson.id) && !finished(lesson),
    /** Came with a new right, role or feature since this person last looked. */
    fresh: all.filter((one) => known && !known.includes(one.id) && !finished(one)),
    /** What a lead asked them to look at. */
    wished,
    marked,
    next:
      wished[0]?.lesson ??
      [...path.day, ...path.week].find((one) => !finished(one)) ??
      path.month.find((one) => !finished(one)),
    /** The lesson that is due for one quick question. */
    due: marked('no-recall')
      ? undefined
      : all.find((one) => {
          const held = kept(one.id);
          const wait = held && recallAfter[held.recalled];
          return (
            !!wait &&
            questioned.includes(one.id) &&
            finished(one) &&
            Date.now() - Date.parse(held.finished_at) > wait
          );
        }),
    save,
  };
}

/** A name that says what the lesson teaches, and the reason to open it. */
export const titleOf = (id: LessonId) => `learn_${id}` as const;
export const whyOf = (id: LessonId) => `learnWhy_${id}` as const;

/** Somebody may know the English word for a thing on an Arabic screen, so both count. */
export function findLessons(lessons: Lesson[], asked: string) {
  const words = asked.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return words.length
    ? lessons.filter(({ id }) => {
        const text = [en, ar]
          .flatMap((said) => [said[titleOf(id)], said[whyOf(id)]])
          .join(' ')
          .toLocaleLowerCase();
        return words.every((word) => text.includes(word));
      })
    : [];
}
