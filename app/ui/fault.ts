import type { en } from '../language';
import { useText } from './preferences';

/** An error code in words. A code with no words of its own still gets an honest sentence. */
export function useFault() {
  const t = useText();
  return (code: string) => (Object.hasOwn(t, code) ? t[code as keyof typeof en] : t.aiUnavailable);
}
