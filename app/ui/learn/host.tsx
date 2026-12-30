'use client';

import { createContext, useContext } from 'react';
import type { Lesson, LessonId, Mark, Learner } from '../../../src/learning/catalogue';
import { useSession } from '../session';

export type Finished = {
  lesson: string;
  version: number;
  /** ISO time, and how many of its quick questions were answered since. */
  finished_at: string;
  recalled: number;
};
export type LearningStep =
  | { action: 'finish'; lesson: LessonId }
  | { action: 'recall'; lesson: LessonId }
  | { action: 'mark'; mark: Mark }
  | { action: 'unmark'; mark: Mark }
  | { action: 'known'; lessons: LessonId[] };

/** Where somebody learns: in a business, or in the service console, which has none open. */
export type Host = {
  /** The address of its Learn page. */
  base: '/learn' | '/operator/learn';
  learner: Learner;
  timeZone: string;
  currency: string;
  completion: 'Active' | 'Fulfilled';
  /** Lessons that can be used now, and those that wait until the business switches something on. */
  lessons: Lesson[];
  asleep: Lesson[];
  done: Finished[];
  /** The lessons that were there when this person last looked. Null before the first look. */
  known: string[] | null;
  suggested: { lesson: string; by: string }[];
  /** False for a visitor, who leaves nothing behind. */
  keeps: boolean;
  save: (step: LearningStep) => Promise<void>;
};

const HostContext = createContext<Host | null>(null);
export const HostProvider = HostContext.Provider;
export const useHost = () => {
  const host = useContext(HostContext);
  if (!host) throw new Error('Nothing is open to learn in');
  return host;
};
/** Why the lessons of the console are not there. Its other pages work without them. */
export const FaultContext = createContext<'denied' | 'failed' | undefined>(undefined);
export const useMayLearn = () => !!useContext(HostContext);
/** Runs work with the messages of the session, in a business and in the console alike. */
export const useRun = () => useSession().run;
