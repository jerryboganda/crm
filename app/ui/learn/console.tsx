'use client';

import { useContext } from 'react';
import { ConsoleFrame } from '../console-frame';
import { LoadFault } from '../load-fault';
import { useText } from '../preferences';
import { ThreadLoader } from '../thread-line';
import { FaultContext, useMayLearn } from './host';
import { Learn } from './learn';
import { LessonPage } from './player';

/** The lessons of the service console, with one of them open or all of them listed. */
export function ConsoleLearn({ lesson }: { lesson?: string }) {
  const t = useText();
  const ready = useMayLearn();
  const fault = useContext(FaultContext);
  if (ready) return <ConsoleFrame bare>{lesson ? <LessonPage id={lesson} /> : <Learn />}</ConsoleFrame>;
  return (
    <ConsoleFrame title={t.learn} denied={fault === 'denied'}>
      {fault ? (
        <LoadFault label={t.learnFailed} onRetry={() => window.location.reload()} />
      ) : (
        <ThreadLoader label={t.loading} />
      )}
    </ConsoleFrame>
  );
}
