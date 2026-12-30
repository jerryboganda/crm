'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { consoleLearning } from '../../../src/learning';
import {
  consoleLessons,
  learnerOf,
  lessonsFor,
  type Condition,
  type Lesson,
} from '../../../src/learning/catalogue';
import { useSession, useWorkspace } from '../session';
import { FaultContext, HostProvider, type Finished, type Host } from './host';
import { Spotlight } from './spotlight';

/** Lessons of the open business, for the person who has it open. */
export function BusinessHost({ children }: { children: ReactNode }) {
  const { active, snapshot, post, refresh } = useWorkspace();
  const { learning } = snapshot;
  const { role, deputy, scope, permissions } = active;
  const shifts = !!snapshot.attendance;
  const comments = !!snapshot.comments?.on;
  const businesses = snapshot.workspaces.length > 1;
  const host = useMemo<Host>(() => {
    const member = { role, deputy, scope, permissions };
    const on = new Set<Condition>([
      ...learning.on,
      ...(shifts ? (['shifts'] as const) : []),
      ...(comments ? (['comments'] as const) : []),
      ...(businesses ? (['businesses'] as const) : []),
    ]);
    const mine = lessonsFor(member);
    const awake = ({ when }: Lesson) => !when || on.has(when);
    const keeps = role !== 'support';
    return {
      base: '/learn',
      learner: learnerOf(member),
      timeZone: active.time_zone,
      currency: active.currency,
      completion: active.completion_stage,
      lessons: mine.filter(awake),
      asleep: mine.filter((one) => !awake(one)),
      done: learning.done,
      known: learning.known,
      suggested: learning.suggested,
      keeps,
      async save(step) {
        if (!keeps) return;
        await post('/api/learning', step);
        await refresh();
      },
    };
  }, [learning, role, deputy, scope, permissions, shifts, comments, businesses, active, post, refresh]);
  return <HostProvider value={host}>{children}</HostProvider>;
}

type Held = Awaited<ReturnType<typeof consoleLearning>>;

/** Lessons of the service console. Whoever does not run the service gets none, as every page there says. */
export function ConsoleHost({ children }: { children: ReactNode }) {
  const { post } = useSession();
  const [done, setDone] = useState<Finished[]>();
  const [fault, setFault] = useState<'denied' | 'failed'>();
  useEffect(() => {
    let gone = false;
    // The console works without its lessons, so a failure here only leaves them out until the page opens again.
    void fetch('/api/operator/learning')
      .then(async (response) => {
        if (gone) return;
        if (response.ok) setDone(((await response.json()) as Held).done);
        else setFault([403, 404].includes(response.status) ? 'denied' : 'failed');
      })
      .catch(() => !gone && setFault('failed'));
    return () => {
      gone = true;
    };
  }, []);
  const save = useCallback<Host['save']>(
    async (step) => setDone(((await post('/api/operator/learning', step)) as Held).done),
    [post],
  );
  const host = useMemo<Host | null>(
    () =>
      done
        ? {
            base: '/operator/learn',
            learner: 'operator',
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            currency: 'USD',
            completion: 'Fulfilled',
            lessons: consoleLessons(),
            asleep: [],
            done,
            known: null,
            suggested: [],
            keeps: true,
            save,
          }
        : null,
    [done, save],
  );
  return (
    <HostProvider value={host}>
      <FaultContext value={fault}>{children}</FaultContext>
      {host && <Spotlight />}
    </HostProvider>
  );
}
