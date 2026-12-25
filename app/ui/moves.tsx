'use client';

import { useState } from 'react';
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

/** Why an opportunity was lost, and the item it was about when no offer says so. */
export type Loss = { reason: string; product?: string };

/** Moves an open opportunity by hand and offers to take the move back. */
export function useMove() {
  const { post, refresh, run, notify } = useWorkspace();
  const send = (action: object) => post('/api/workspace', action).then(() => refresh().then(() => undefined));
  return (opportunity: string, stage: string, loss?: Loss) =>
    run(async () => {
      await send({ action: 'stage', opportunity, stage, ...loss });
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
export function LossReasons({
  offered,
  onChoose,
}: {
  /** Whether an offer already says what the opportunity was about. */
  offered: boolean;
  onChoose: (loss: Loss) => void;
}) {
  const t = useText();
  const { busy, snapshot } = useWorkspace();
  const [product, setProduct] = useState('');
  return (
    <div className="stack tight">
      {!offered && snapshot.products.length > 0 && (
        <label>
          {t.lossItem}
          <select value={product} onChange={(event) => setProduct(event.target.value)}>
            <option value="">{t.lossItemUnknown}</option>
            {snapshot.products.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="hint">{t.lossHelp}</p>
      <div className="row" role="group" aria-label={t.lossReason}>
        {Object.entries(lossReasons).map(([key, label]) => (
          <button
            type="button"
            className="quiet"
            key={key}
            disabled={busy}
            onClick={() => onChoose({ reason: key, product: product || undefined })}
          >
            {t[label]}
          </button>
        ))}
      </div>
    </div>
  );
}
