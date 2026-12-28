import { useRef } from 'react';

/** The last answer stays in sight while the next one is on its way, so a changed filter does not empty the page. */
export function useHeld<T>(value: T | undefined) {
  const last = useRef(value);
  if (value !== undefined) last.current = value;
  return { value: value ?? last.current, old: value === undefined && last.current !== undefined };
}
