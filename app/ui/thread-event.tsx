'use client';

import type { ThreadEvent } from '../../src/trail';
import type { en } from '../language';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';

const lines: Record<ThreadEvent['kind'], keyof typeof en> = {
  taken: 'threadTaken',
  takenOver: 'threadTakenOver',
  given: 'threadGiven',
  routed: 'threadRouted',
  returned: 'threadReturned',
  moved: 'threadMoved',
  changed: 'threadChanged',
  closed: 'threadClosed',
  reopened: 'threadReopened',
};
const openings: Record<NonNullable<ThreadEvent['because']>, keyof typeof en> = {
  customerWrote: 'threadCustomerWrote',
  staffWrote: 'threadStaffWrote',
};

/** One line between the messages: who took, gave, closed or reopened the chat. */
export function EventLine({ event }: { event: ThreadEvent }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const line = event.because ? openings[event.because] : lines[event.kind];
  const team = event.team && (event.team.to ?? t.noTeam);
  const values = { by: event.by, from: event.from, to: event.to, team };
  return (
    <li className="event">
      {fill(
        t[line],
        Object.fromEntries(Object.entries(values).map(([gap, name]) => [gap, `\u2068${name ?? ''}\u2069`])),
      )}
      {team && event.kind !== 'moved' && ` · ${fill(t.threadTeam, { team: `\u2068${team}\u2069` })}`}
      {' · '}
      <time dateTime={event.at}>{date(event.at)}</time>
    </li>
  );
}
