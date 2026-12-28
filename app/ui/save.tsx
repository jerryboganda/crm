'use client';

import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Icon } from './icons';
import { useSession } from './session';

/** The button of a form that saves. It shows that it is working, then a drawn tick once the work went through. */
export function Save({
  className = 'primary',
  children,
  onClick,
  disabled,
  working,
  failed,
  ...rest
}: ComponentProps<'button'> & {
  /** For a form that keeps its own count of work, in place of the shared one. */
  working?: boolean;
  failed?: boolean;
}) {
  const session = useSession();
  const busy = working ?? session.busy;
  const bad = failed ?? session.bad;
  const [state, setState] = useState<'idle' | 'working' | 'done'>('idle');
  const pressed = useRef(false);
  useEffect(() => {
    if (busy && pressed.current) {
      pressed.current = false;
      setState('working');
    } else if (!busy && state === 'working') setState(bad ? 'idle' : 'done');
  }, [busy, bad, state]);
  useEffect(() => {
    if (state !== 'done') return;
    const timer = window.setTimeout(() => setState('idle'), 1100);
    return () => window.clearTimeout(timer);
  }, [state]);
  return (
    <button
      {...rest}
      className={`${className} save is-${state}`}
      disabled={busy || disabled}
      onClick={(event) => {
        pressed.current = true;
        // A form that refuses its fields never starts to work, and the next work is somebody else's.
        window.setTimeout(() => (pressed.current = false), 400);
        onClick?.(event);
      }}
    >
      <span>{children}</span>
      {state === 'done' && <Icon name="check" />}
    </button>
  );
}
