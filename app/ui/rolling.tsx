'use client';

import { useEffect, useState } from 'react';
import { usePreferences } from './preferences';

/** Each changed digit rolls in, which draws the eye to the number that moved. */
export function Rolling({ value }: { value: number }) {
  const { locale } = usePreferences();
  const text = new Intl.NumberFormat(locale).format(value);
  return (
    <span className="rolling">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {[...text].map((digit, index) => (
          <span key={`${text.length - index}:${digit}`} className="digit">
            {digit}
          </span>
        ))}
      </span>
    </span>
  );
}

/** Counts up once, for a confirmed payment only. */
export function useCountUp(target: number, active: boolean) {
  const [shown, setShown] = useState(target);
  useEffect(() => {
    if (!active || matchMedia('(prefers-reduced-motion: reduce)').matches) return setShown(target);
    const started = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const progress = Math.min(1, (now - started) / 800);
      setShown(Math.round(target * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, active]);
  return shown;
}
