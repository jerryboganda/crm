'use client';

import * as m from 'motion/react-m';
import { useState } from 'react';
import { Icon } from './icons';
import { useText } from './preferences';

export function CopyButton({
  value,
  name,
  text,
  look = 'primary',
}: {
  value: string;
  name?: string;
  /** What the button says when several stand side by side. */
  text?: string;
  /** `icon` keeps its words for a screen reader only. */
  look?: 'primary' | 'quiet' | 'icon';
}) {
  const t = useText();
  const [copied, setCopied] = useState('');
  const done = copied === value;
  return (
    <>
      <button
        type="button"
        className={`${look === 'icon' ? 'icon-button' : look} copy ${done ? 'is-done' : ''}`}
        aria-label={name && `${t.devCopy}: ${name}`}
        onClick={() =>
          void navigator.clipboard.writeText(value).then(
            () => setCopied(value),
            // The value stays selectable, so the keyboard still works where the browser says no.
            () => setCopied(''),
          )
        }
      >
        <Icon name={done ? 'check' : 'copy'} size={20} />
        <span className={look === 'icon' ? 'sr-only' : undefined}>
          {done ? t.devCopied : (text ?? t.devCopy)}
        </span>
      </button>
      <span className="sr-only" role="status">
        {done ? t.devCopied : ''}
      </span>
    </>
  );
}

/** A link that someone passes on by hand. */
export function LinkToShare({ value, name, hint }: { value: string; name: string; hint?: string }) {
  const t = useText();
  return (
    <m.div
      className="one-time stack tight line-field"
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
    >
      <label>
        {t.linkToShare}
        <input
          value={value}
          readOnly
          dir="ltr"
          aria-label={`${t.linkToShare}: ${name}`}
          onFocus={(event) => event.target.select()}
        />
      </label>
      {hint && <p className="hint">{hint}</p>}
      <div className="row">
        <CopyButton value={value} name={name} />
      </div>
    </m.div>
  );
}
