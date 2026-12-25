'use client';

import { type RefObject, useEffect, useRef } from 'react';
import { useWorkspace } from './session';

/**
 * Since when new messages have been able to show here. Null while the page is hidden, the computer offline or asleep,
 * or the service out of reach. A broken stream alone is no excuse: the messages it held up are late.
 */
let since: number | null = null;
export const watching = (able: boolean) => {
  if (!able || document.visibilityState !== 'visible') since = null;
  else since ??= Date.now();
};

const most = 100;
let shown: { id: string; at: number; from: number }[] = [];
let timer: number | undefined;

/**
 * Reports which messages appeared in a list or thread, so the operator can see how long they take. A message counts
 * only if it came after the load before, because an older one was hidden by a filter and not by a delay.
 */
export function useSeen(
  pane: RefObject<HTMLElement | null>,
  { path, began, ids }: { path: string; began?: number; ids: (string | null)[] },
) {
  const { active, post } = useWorkspace();
  const before = useRef<{ path: string; began: number; ids: Set<string | null> }>(undefined);
  const key = ids.join();

  useEffect(() => {
    if (!began) return;
    const held = before.current?.path === path ? before.current : undefined;
    before.current = { path, began: held ? began : Date.now(), ids: new Set(ids) };
    if (!held || since === null || active.role === 'support' || !pane.current?.checkVisibility()) return;
    const at = Date.now();
    const from = Math.max(since, held.began);
    for (const id of ids) if (id && !held.ids.has(id)) shown.push({ id, at, from });
    if (!shown.length) return;
    timer ??= window.setTimeout(() => {
      timer = undefined;
      const now = Date.now();
      const messages = shown.slice(-most).map((one) => ({
        id: one.id,
        ago: (now - one.at) / 1000,
        watched: (one.at - one.from) / 1000,
      }));
      shown = [];
      // A lost report only makes the measurement one message smaller.
      void post('/api/live/seen', { messages }, active.id).catch(() => {});
    }, 4000);
    // `key` stands for `ids`, which is a new array on every render.
  }, [path, began, key, pane, post, active.id, active.role]);
}
