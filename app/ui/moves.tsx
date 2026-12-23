'use client';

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

/** The reason is the button. A wrong tap is taken back with Undo, so nothing asks twice. */
export function LossReasons({ onChoose }: { onChoose: (reason: string) => void }) {
  const t = useText();
  const { busy } = useWorkspace();
  return (
    <div className="stack tight">
      <p className="hint">{t.lossHelp}</p>
      <div className="row" role="group" aria-label={t.lossReason}>
        {Object.entries(lossReasons).map(([key, label]) => (
          <button type="button" className="quiet" key={key} disabled={busy} onClick={() => onChoose(key)}>
            {t[label]}
          </button>
        ))}
      </div>
    </div>
  );
}
