'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWorkspace } from './session';
import { useMedia } from './sheet';

/** Its message is the server's error code, which `app/language.ts` can put into words. */
export class Refused extends Error {
  readonly status: number;
  constructor(status: number, code: unknown) {
    super(typeof code === 'string' ? code : 'unavailable');
    this.status = status;
  }
}

export async function load<T>(path: string, workspace: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { headers: { 'x-workspace': workspace }, cache: 'no-store', signal });
  if (!response.ok) throw new Refused(response.status, (await response.json().catch(() => undefined))?.error);
  return response.json();
}

/** Shows the last known copy at once, then replaces it with a fresh one. */
export function useRecord<T>(path: string) {
  const { active, version, cache } = useWorkspace();
  const [state, setState] = useState<{ path: string; error?: 'missing' | 'failed' }>({ path });
  const [attempt, setAttempt] = useState(0);
  const value = cache.get(path) as T | undefined;

  useEffect(() => {
    const controller = new AbortController();
    load<T>(path, active.id, controller.signal)
      .then((fresh) => {
        if (controller.signal.aborted) return;
        cache.set(path, fresh);
        setState({ path });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        const missing = error instanceof Refused && [400, 403, 404].includes(error.status);
        if (missing) cache.delete(path);
        setState({ path, error: missing ? 'missing' : 'failed' });
      });
    return () => controller.abort();
  }, [path, active.id, version, attempt, cache]);

  return {
    value,
    error: state.path === path ? state.error : undefined,
    retry: () => setAttempt((count) => count + 1),
  };
}

type Page<T> = { rows: T[]; next: string | null };

/**
 * A list that grows on request and keeps its length when it refreshes, so nobody loses their place.
 * `held` is the length to start with when nothing is loaded yet.
 */
export function useList<T, Extra = unknown>(path: string, held = 0) {
  const { active, version, cache } = useWorkspace();
  const [, show] = useState(0);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const page = cache.get(path) as (Page<T> & Extra) | undefined;
  const latest = useRef(path);
  latest.current = path;
  const start = useRef(held);
  start.current = held;

  const fetchPage = useCallback(
    (from: string | null, signal?: AbortSignal) =>
      load<Page<T>>(from ? `${path}&cursor=${encodeURIComponent(from)}` : path, active.id, signal),
    [path, active.id],
  );
  const keep = useCallback(
    (fresh: Page<T>) => {
      cache.set(path, fresh);
      show((count) => count + 1);
    },
    [cache, path],
  );

  useEffect(() => {
    const controller = new AbortController();
    const wanted = (cache.get(path) as Page<T> | undefined)?.rows.length ?? start.current;
    void (async () => {
      let fresh = await fetchPage(null, controller.signal);
      while (fresh.next && fresh.rows.length < wanted) {
        const more = await fetchPage(fresh.next, controller.signal);
        fresh = { ...fresh, rows: [...fresh.rows, ...more.rows], next: more.next };
      }
      if (controller.signal.aborted) return;
      setFailed('');
      keep(fresh);
    })().catch(() => {
      if (!controller.signal.aborted) setFailed(path);
    });
    return () => controller.abort();
  }, [path, version, attempt, cache, fetchPage, keep]);

  return {
    /** The newest first page whole, with whatever totals the server sent beside the rows. */
    page,
    rows: page?.rows,
    more: !!page?.next,
    busy,
    failed: failed === path,
    retry: () => setAttempt((count) => count + 1),
    async showMore() {
      if (!page?.next) return;
      setBusy(true);
      try {
        const added = await fetchPage(page.next);
        const shown = cache.get(path) as Page<T> | undefined;
        if (latest.current === path && shown?.next === page.next)
          keep({ ...shown, rows: [...shown.rows, ...added.rows], next: added.next });
      } catch {
        setFailed(path);
      } finally {
        setBusy(false);
      }
    },
  };
}

/** Where this person stopped reading. It lasts as long as the tab, through a reload, and ends at sign-out. */
export function usePlace<T>(name: string) {
  const { active, snapshot } = useWorkspace();
  const key = `crm:place:${snapshot.viewer}:${active.id}:${name}`;
  return useMemo(
    () => ({
      read: (): T | null => JSON.parse(sessionStorage.getItem(key) ?? 'null'),
      keep(place: T | null) {
        if (place === null) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, JSON.stringify(place));
      },
    }),
    [key],
  );
}

export type ListPlace = { top: number; rows: number };

/** Puts a list back where this person left it. `open` is the record that covers the list on a phone. */
export function useScrollMemory(
  place: ReturnType<typeof usePlace<ListPlace>>,
  rows: number | undefined,
  open?: string,
) {
  const phone = useMedia('(max-width: 719px)');
  // On a phone the whole page scrolls. While a record covers the list, that scroll is not the list's.
  const covered = phone && !!open;
  const ready = rows !== undefined;
  const shown = useRef(0);
  shown.current = rows ?? 0;
  const pane = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = pane.current;
    if (!element || !ready || covered) return;
    const box = phone ? document.documentElement : element;
    box.scrollTop = place.read()?.top ?? 0;
    const remember = () => {
      // The page also scrolls as the list leaves the screen.
      if (element.clientHeight) place.keep({ top: box.scrollTop, rows: shown.current });
    };
    const source = phone ? window : element;
    source.addEventListener('scroll', remember, { passive: true });
    return () => source.removeEventListener('scroll', remember);
  }, [place, ready, covered, phone]);
  return pane;
}
