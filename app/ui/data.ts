'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isFinal, Refused } from './refused';
import { useWorkspace } from './session';
import { useMedia } from './sheet';

let ahead = 0;
/** The time at the server. A computer's own clock can be hours off, and the time left to reply must not be. */
export const serverNow = () => Date.now() - ahead;

export async function load<T>(path: string, workspace: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { headers: { 'x-workspace': workspace }, cache: 'no-store', signal });
  const apart = Date.now() - Date.parse(response.headers.get('date') ?? '');
  // The header has whole seconds and the answer takes a moment, so a small difference means nothing.
  ahead = Math.abs(apart) > 10_000 ? apart : 0;
  if (!response.ok) throw new Refused(response.status, await response.json().catch(() => undefined));
  return response.json();
}

/**
 * Lets only the newest answer on the screen. A newer load does not cancel an older one: while news keeps coming in
 * faster than a slow line can answer, nothing would ever arrive.
 */
function useAnswers(path: string, workspace: string) {
  const turns = useRef({ gone: new AbortController(), asked: 0, shown: 0 });
  useEffect(() => {
    const gone = new AbortController();
    turns.current = { gone, asked: 0, shown: 0 };
    return () => gone.abort();
  }, [path, workspace]);

  return useCallback(
    <T>(
      ask: (signal: AbortSignal) => Promise<T>,
      show: (answer: T, began: number) => void,
      fail: (error: unknown) => void,
    ) => {
      const mine = turns.current;
      const turn = ++mine.asked;
      const began = Date.now();
      const first = () => {
        if (mine.gone.signal.aborted || turn < mine.shown) return false;
        mine.shown = turn;
        return true;
      };
      ask(mine.gone.signal).then(
        (answer) => first() && show(answer, began),
        (error) => first() && fail(error),
      );
    },
    [],
  );
}

/** Asks again after each load that failed. A hidden page need not, because its return loads everything. */
function useAnotherTry(failure: object | undefined, retry: () => void) {
  const act = useRef(retry);
  act.current = retry;
  useEffect(() => {
    if (!failure) return;
    const timer = window.setTimeout(
      () => document.visibilityState === 'visible' && act.current(),
      // Spread out, so that all screens do not come back to a tired service in the same moment.
      5000 + Math.random() * 3000,
    );
    return () => window.clearTimeout(timer);
  }, [failure]);
}

/** Shows the last known copy at once, then replaces it with a fresh one. A chat also loads when it has news. */
export function useRecord<T>(path: string, chat?: string) {
  const { active, version, news, cache } = useWorkspace();
  const [state, setState] = useState<{
    path: string;
    error?: 'missing' | 'failed';
    owner?: string;
    began?: number;
  }>({ path });
  const [attempt, setAttempt] = useState(0);
  const answers = useAnswers(path, active.id);
  const value = cache.get(path) as T | undefined;
  const stirred = chat ? news.anyChat + (news.chats[chat] ?? 0) : 0;

  useEffect(
    () =>
      answers(
        (signal) => load<T>(path, active.id, signal),
        (fresh, began) => {
          cache.set(path, fresh);
          setState({ path, began });
        },
        (error) => {
          const missing = isFinal(error);
          if (missing) cache.delete(path);
          setState({
            path,
            error: missing ? 'missing' : 'failed',
            owner: missing ? (error as Refused).owner : undefined,
          });
        },
      ),
    [path, active.id, version, stirred, attempt, cache, answers],
  );
  const retry = () => setAttempt((count) => count + 1);
  useAnotherTry(state.path === path && state.error === 'failed' ? state : undefined, retry);

  return {
    value,
    /** When the copy on the screen was asked for. */
    began: state.path === path ? state.began : undefined,
    error: state.path === path ? state.error : undefined,
    /** The colleague who has a chat that this person can no longer open. */
    owner: state.path === path ? state.owner : undefined,
    retry,
  };
}

type Page<T> = { rows: T[]; next: string | null };

/**
 * A list that grows on request and keeps its length when it refreshes, so nobody loses their place.
 * `held` is the length to start with when nothing is loaded yet. A `live` one also loads when any chat has news.
 */
export function useList<T, Extra = unknown>(path: string, { held = 0, live = false } = {}) {
  const { active, version, news, cache } = useWorkspace();
  const [shown, setShown] = useState<{ path: string; began?: number }>({ path });
  const [failed, setFailed] = useState<{ path: string; final: boolean }>();
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const answers = useAnswers(path, active.id);
  const page = cache.get(path) as (Page<T> & Extra) | undefined;
  const latest = useRef(path);
  latest.current = path;
  const start = useRef(held);
  start.current = held;
  const stirred = live ? news.lists : 0;

  const fetchPage = useCallback(
    (from: string | null, signal?: AbortSignal) =>
      load<Page<T>>(from ? `${path}&cursor=${encodeURIComponent(from)}` : path, active.id, signal),
    [path, active.id],
  );

  useEffect(
    () =>
      answers(
        async (signal) => {
          const wanted = (cache.get(path) as Page<T> | undefined)?.rows.length ?? start.current;
          let fresh = await fetchPage(null, signal);
          while (fresh.next && fresh.rows.length < wanted) {
            const more = await fetchPage(fresh.next, signal);
            fresh = { ...fresh, rows: [...fresh.rows, ...more.rows], next: more.next };
          }
          return fresh;
        },
        (fresh, began) => {
          cache.set(path, fresh);
          setFailed(undefined);
          setShown({ path, began });
        },
        (error) => setFailed({ path, final: isFinal(error) }),
      ),
    [path, version, stirred, attempt, cache, fetchPage, answers],
  );
  const retry = () => setAttempt((count) => count + 1);
  useAnotherTry(failed?.path === path && !failed.final ? failed : undefined, retry);

  return {
    /** The newest first page whole, with whatever totals the server sent beside the rows. */
    page,
    rows: page?.rows,
    began: shown.path === path ? shown.began : undefined,
    more: !!page?.next,
    busy,
    failed: failed?.path === path,
    retry,
    async showMore() {
      if (!page?.next) return;
      setBusy(true);
      try {
        const added = await fetchPage(page.next);
        const held = cache.get(path) as Page<T> | undefined;
        if (latest.current === path && held?.next === page.next) {
          cache.set(path, { ...held, rows: [...held.rows, ...added.rows], next: added.next });
          setShown((now) => ({ ...now }));
        }
      } catch (error) {
        setFailed({ path, final: isFinal(error) });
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
