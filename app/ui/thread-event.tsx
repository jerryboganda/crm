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
  dealGiven: 'threadDealGiven',
};
const openings: Record<NonNullable<ThreadEvent['because']>, keyof typeof en> = {
  customerWrote: 'threadCustomerWrote',
  staffWrote: 'threadStaffWrote',
  holderAway: 'threadPassedOn',
};

/** One line between the messages: who took, gave, closed or reopened the chat. */
export function EventLine({ event }: { event: ThreadEvent }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const line =
    event.because === 'holderAway' && !event.to
      ? 'threadPutBack'
      : event.because
        ? openings[event.because]
        : lines[event.kind];
  const team = event.team && (event.team.to ?? t.noTeam);
  const names = { by: event.by, from: event.from, to: event.to, team, deal: event.deal };
  const values = Object.fromEntries(Object.entries(names).map(([gap, name]) => [gap, name ?? '']));
  return (
    <li className="event">
      {fill(t[line], values)}
      {team && event.kind !== 'moved' && ` · ${fill(t.threadTeam, { team })}`}
      {' · '}
      <time dateTime={event.at}>{date(event.at)}</time>
    </li>
  );
}
