'use client';

import type { FormEvent } from 'react';
import type { en } from '../language';
import { useText } from './preferences';
import { useWorkspace } from './session';

export const lossReasons: Record<string, keyof typeof en> = {
  price: 'lossPrice',
  timing: 'lossTiming',
  no_reply: 'lossNoReply',
  not_eligible: 'lossNotEligible',
  alternative: 'lossAlternative',
  other: 'lossOther',
};

/** Moves an open opportunity by hand and offers to take the move back. */
export function useMove() {
  const { post, refresh, run, notify } = useWorkspace();
  const send = (action: object) => post('/api/workspace', action).then(() => refresh().then(() => undefined));
  return (opportunity: string, stage: string, reason?: string) =>
    run(async () => {
      await send({ action: 'stage', opportunity, stage, reason });
      notify(
        'moved',
        () =>
          void run(async () => {
            await send({ action: 'undo-stage', opportunity });
            notify('undone');
          }),
      );
    });
}

export function LossForm({ onSubmit }: { onSubmit: (reason: string) => void }) {
  const t = useText();
  const { busy } = useWorkspace();
  return (
    <form
      className="stack"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        onSubmit(String(new FormData(event.currentTarget).get('reason')));
      }}
    >
      <label>
        {t.lossReason}
        <select name="reason">
          {Object.entries(lossReasons).map(([key, label]) => (
            <option value={key} key={key}>
              {t[label]}
            </option>
          ))}
        </select>
      </label>
      <button className="danger" disabled={busy}>
        {t.markLost}
      </button>
    </form>
  );
}
