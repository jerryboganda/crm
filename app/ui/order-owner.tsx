'use client';

import type { Order } from '../../src/records';
import { useSell } from './order-card';
import { fill, useText } from './preferences';
import { useFormats, useWorkspace } from './session';
import { useReadOnly } from './support';

/** Every request to give a paid sale to somebody else, and the form for the next one. */
export function OrderOwner({ order, conversation }: { order: Order; conversation: string | null }) {
  const t = useText();
  const { active, busy, snapshot } = useWorkspace();
  const { date } = useFormats(active.time_zone);
  const sell = useSell();
  const readOnly = useReadOnly();
  const others = snapshot.colleagues.filter(({ user_id }) => user_id !== order.owner_id);
  const waits = order.owners.some(({ state }) => state === 'waiting');
  const asks =
    !!order.settled_at &&
    !!conversation &&
    !readOnly &&
    active.role !== 'finance' &&
    !waits &&
    others.length > 0;
  return (
    <>
      {order.owners.length > 0 && (
        <ul className="small muted">
          {order.owners.map((change) => (
            <li key={change.id} className={change.state === 'waiting' ? 'is-late' : undefined}>
              {fill(
                change.state === 'waiting'
                  ? t.ownerWaiting
                  : change.state === 'approved'
                    ? t.ownerApproved
                    : t.ownerRefused,
                {
                  by: change.by,
                  from: change.from ?? t.repNobody,
                  to: change.to,
                  time: date(change.decided_at ?? change.at),
                  decider: change.decided_by ?? t.byService,
                },
              )}{' '}
              <span dir="auto">{fill(t.ownerReason, { reason: change.reason })}</span>
              {change.decision_reason && (
                <>
                  {' '}
                  <span dir="auto">{fill(t.ownerAnswer, { reason: change.decision_reason })}</span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {asks && (
        <details key={order.owners.length}>
          <summary>{t.ownerAsk}</summary>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              void sell(
                { action: 'ask-owner', ref: order.ref, to: fields.get('to'), reason: fields.get('reason') },
                'ownerSent',
              );
            }}
          >
            <label>
              {t.ownerTo}
              <select name="to" required defaultValue="">
                <option value="">{t.chooseColleague}</option>
                {others.map(({ user_id, name }) => (
                  <option key={user_id} value={user_id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t.ownerWhy}
              <input
                name="reason"
                required
                maxLength={500}
                pattern=".*\S.*"
                dir="auto"
                aria-describedby={`owner:${order.ref}`}
              />
            </label>
            <p className="hint" id={`owner:${order.ref}`}>
              {t.ownerAskHelp}
            </p>
            <button className="primary" disabled={busy}>
              {t.ownerSend}
            </button>
          </form>
        </details>
      )}
    </>
  );
}
