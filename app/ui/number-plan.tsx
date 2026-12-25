'use client';

import { useState } from 'react';
import type { NumberPlan } from '../../src/channel-account';
import type { en } from '../language';
import { useText } from './preferences';

type Use = NumberPlan['use'];
const uses: [Use, keyof typeof en, (keyof typeof en)?][] = [
  ['stays', 'numberStays', 'numberStaysHint'],
  ['moves', 'numberMoves', 'numberMovesHint'],
  ['unused', 'numberUnused'],
];

/** Reads the answer back out of the form that holds the question. */
export const planIn = (fields: FormData) => {
  const use = fields.get('use');
  return use === 'moves'
    ? { use, approvedBy: fields.get('approvedBy'), agreed: fields.has('agreed') }
    : { use };
};

/** Asked before anything about a number changes. A move takes the name of whoever agreed to it. */
export function NumberQuestion({ now = null }: { now?: Use | null }) {
  const t = useText();
  const [use, setUse] = useState(now);
  return (
    <>
      <fieldset className="stack tight choices">
        <legend>{t.numberQuestion}</legend>
        {uses.map(([value, label, hint]) => (
          <label className="choice" key={value}>
            <input
              type="radio"
              name="use"
              value={value}
              required
              checked={use === value}
              onChange={() => setUse(value)}
            />
            <span>
              {t[label]}
              {hint && <span className="hint">{t[hint]}</span>}
            </span>
          </label>
        ))}
      </fieldset>
      {use === 'moves' && (
        <div className="stack tight">
          <p className="notice warning">{t.numberBefore}</p>
          <label>
            {t.numberApprover}
            <input name="approvedBy" required maxLength={100} dir="auto" autoComplete="off" />
          </label>
          <label className="toggle">
            <input type="checkbox" name="agreed" required />
            {t.numberAgreed}
          </label>
        </div>
      )}
    </>
  );
}
