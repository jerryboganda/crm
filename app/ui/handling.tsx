'use client';

import { useEffect, useId, useState } from 'react';
import type { Cause, Handling, Time, Transfer } from '../../src/handling';
import type { en } from '../language';
import { Fold } from './fold';
import { serverNow } from './now';
import { NumberTable } from './number-table';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';

const causes: Record<Exclude<Cause, 'carried_over'>, keyof typeof en> = {
  taken: 'transferTaken',
  replied: 'transferReplied',
  taken_over: 'transferTakenOver',
  assigned: 'transferAssigned',
  handed_over: 'transferHandedOver',
  returned: 'transferReturned',
  routed: 'transferRouted',
  overdue: 'transferOverdue',
  staff_left: 'transferStaffLeft',
  topic: 'transferTopic',
  team: 'transferTeamBy',
  holder_away: 'transferHolderAway',
  agent: 'transferAgent',
};
const nothing: Time = { elapsed: 0, working: 0 };
const plus = (one: Time, other: Time): Time => ({
  elapsed: one.elapsed + other.elapsed,
  working: one.working + other.working,
});

/** What went by since the server answered. The clock of whoever has the chat runs on while the screen is open. */
function useSince(now: Handling['now']): Time {
  const [, tick] = useState(0);
  const waiting = !!now;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => tick((count) => count + 1), 60_000);
    return () => window.clearInterval(timer);
  }, [waiting]);
  if (!now) return nothing;
  const to = (moment: number) => Math.max(0, moment - Date.parse(now.at)) / 1000;
  return {
    elapsed: to(serverNow()),
    working: now.openUntil ? to(Math.min(serverNow(), Date.parse(now.openUntil))) : 0,
  };
}

/** How long the customer waited in the shared queue and with each person, and every change of hands with its reason. */
export function TimeWithEach({ handling: { transfers, earlier, waits, all, now } }: { handling: Handling }) {
  const t = useText();
  const { active } = useWorkspace();
  const { wait, count } = useFormats(active.time_zone);
  const since = useSince(now);
  const about = useId();
  const columns = [
    ...(now ? [{ heading: t.handlingNow, shares: now }] : []),
    ...(!now || waits > 1 ? [{ heading: fill(t.handlingAll, { count: count(waits) }), shares: all }] : []),
  ];
  const rows = [
    {
      key: 'queue',
      name: t.sharedQueue,
      times: columns.map(({ shares }) => plus(shares.queue, now && !now.running ? since : nothing)),
    },
    ...all.people.map(({ id, name }) => ({
      key: id,
      name,
      times: columns.map(({ shares }) =>
        plus(
          shares.people.find((person) => person.id === id) ?? nothing,
          now?.running === id ? since : nothing,
        ),
      ),
    })),
    ...(all.unknown.elapsed
      ? [{ key: 'unknown', name: t.handlingUnknown, times: columns.map(({ shares }) => shares.unknown) }]
      : []),
  ];
  // The line that the log began with is no transfer.
  const moves = transfers.filter(({ cause }) => cause !== 'carried_over').length;
  // A business that never closed during these waits would only read every number twice.
  const closed = rows.some(({ times }) => times.some(({ elapsed, working }) => elapsed - working >= 1));
  return (
    <section>
      <h3>{t.handlingTitle}</h3>
      {waits === 0 ? (
        <p className="muted">{t.handlingNone}</p>
      ) : (
        <NumberTable role="group" aria-labelledby={about}>
          <p className="hint" id={about}>
            {t.handlingCaption}
          </p>
          <table className="numbers" aria-labelledby={about}>
            <thead>
              <tr>
                {[t.handlingWho, ...columns.map(({ heading }) => heading)].map((heading) => (
                  <th scope="col" key={heading}>
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ key, name, times }) => (
                <tr key={key}>
                  <th scope="row">
                    <bdi>{name}</bdi>
                  </th>
                  {times.map(({ elapsed, working }, place) => (
                    <td key={place}>
                      {wait(elapsed)}
                      {closed && (
                        <span className="hint">{fill(t.handlingOpen, { time: wait(working) })}</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </NumberTable>
      )}
      {transfers.length === 0 ? (
        <p className="muted">{t.transfersNone}</p>
      ) : (
        <Fold
          label={fill(t.transfers, { count: `${count(moves)}${earlier ? '+' : ''}` })}
          icon="exchange"
          look="text"
        >
          <ol className="lines">
            {transfers.map((transfer) => (
              <TransferLine key={transfer.id} transfer={transfer} />
            ))}
          </ol>
          {earlier && <p className="hint">{fill(t.transfersLatest, { count: count(transfers.length) })}</p>}
        </Fold>
      )}
    </section>
  );
}

function TransferLine({ transfer: { at, cause, from, to, team, by, reason } }: { transfer: Transfer }) {
  const t = useText();
  const { active } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const holder = to ?? t.sharedQueue;
  const teams = team && fill(t.transferTeam, { from: team.from ?? t.noTeam, to: team.to ?? t.noTeam });
  return (
    <li className="transfer">
      <strong>
        {cause === 'carried_over'
          ? fill(t.transferHeld, { to: holder })
          : cause === 'team'
            ? teams
            : fill(t.changedHands, { from: from ?? t.sharedQueue, to: holder })}
      </strong>
      <span className="small muted">
        {cause !== 'carried_over' && `${fill(t[causes[cause]], { by: by ?? '' })} · `}
        <time dateTime={at}>{date(at)}</time>
      </span>
      {teams && cause !== 'team' && <span className="small muted">{teams}</span>}
      {reason && (
        <p className="small" dir="auto">
          {reason}
        </p>
      )}
    </li>
  );
}
