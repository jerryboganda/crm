'use client';

import { type RefObject, useEffect, useRef, useState } from 'react';
import type { LiveUpdate } from '../../src/live';
import { watching } from './seen';

export const presenceChanged = 'crm:presence';
/** Something about calls changed. */
export const callsChanged = 'crm:calls';

export type Line = 'ok' | 'reconnecting' | 'offline';
/** What to load: the whole screen, or the lists and the chats named here. Null stands for any open chat. */
export type Heard = { all: boolean; chats: string[] | null };
const everything: Heard = { all: true, chats: null };
const both = (one: Heard | null, other: Heard): Heard =>
  one
    ? {
        all: one.all || other.all,
        chats: one.chats && other.chats && [...new Set([...one.chats, ...other.chats])],
      }
    : other;

/** Two missed beats mean the line is dead, even when the browser has not noticed. */
const silence = 50_000;
/** Shorter breaks heal before anyone could act on the news. */
const grace = 3_000;
const wholeEvery = 10_000;

/**
 * Loads again when the server says something changed: the lists and the chats named at once, the rest of the screen
 * at most every ten seconds. If the stream is down it asks every 15 seconds instead, and once a minute while the
 * stream is up, because deadlines pass without anyone writing. `look` answers false when nothing could be loaded.
 * A hidden page loads nothing and only hears through `count` how much waits. `behind` is set to a function that says
 * the screen shows something old, so it loads as soon as it can.
 */
export function useLive({
  workspace,
  streams,
  busy,
  look,
  count,
  behind,
}: {
  workspace: string;
  streams: boolean;
  busy: boolean;
  look: (heard: Heard) => Promise<boolean>;
  count: (waiting: number) => void;
  behind: RefObject<() => void>;
}) {
  const [line, setLine] = useState<Line>('ok');
  const saving = useRef(busy);
  const resume = useRef(() => {});
  const act = useRef(look);
  act.current = look;

  useEffect(() => {
    saving.current = busy;
    if (!busy) resume.current();
  }, [busy]);

  useEffect(() => {
    if (!workspace) return;
    let over = false;
    let source: EventSource | undefined;
    let connected = false;
    let tries = 0;
    let beat = Date.now();
    let waiting: Heard | null = null;
    let last = Date.now();
    let loading = 0;
    let whole = Date.now();
    let timer: number | undefined;
    let later: number | undefined;
    let again: number | undefined;
    let doubt: number | undefined;

    const show = (state: Line) => {
      window.clearTimeout(doubt);
      doubt = undefined;
      setLine(state);
    };
    const check = async () => {
      window.clearTimeout(timer);
      timer = undefined;
      last = Date.now();
      if (!waiting || saving.current || document.visibilityState !== 'visible') return;
      // One load at a time, or a slow service gets more to do the slower it is. A dead one is not waited for.
      if (last - loading < 15_000) return;
      const heard = waiting;
      const mine = (loading = last);
      waiting = null;
      if (heard.all) {
        whole = last;
        window.clearTimeout(later);
        later = undefined;
      } else
        // Spread out, so that fifty screens that heard the same news do not all load everything in the same moment.
        later ??= window.setTimeout(
          () => {
            later = undefined;
            soon(everything);
          },
          Math.max(1500, whole + wholeEvery - last) + Math.random() * 2000,
        );
      const loaded = await act.current(heard);
      if (loading === mine) loading = 0;
      if (over) return;
      watching(loaded);
      if (!loaded) waiting = both(waiting, heard);
      else if (waiting) soon(waiting);
      if (!streams) show(loaded ? 'ok' : navigator.onLine ? 'reconnecting' : 'offline');
      // Some computers call themselves offline while the line works.
      else if (loaded && !connected && !source && again === undefined) open();
    };
    const soon = (heard: Heard) => {
      waiting = both(waiting, heard);
      timer ??= window.setTimeout(() => void check(), Math.max(0, 1000 - (Date.now() - last)));
    };

    const drop = () => {
      source?.close();
      source = undefined;
      connected = false;
      window.clearTimeout(again);
      again = undefined;
    };
    const lost = () => {
      if (!navigator.onLine) return offline();
      drop();
      doubt ??= window.setTimeout(() => show('reconnecting'), grace);
      // The server ends every stream after ten minutes, so the first try is quick. The rest must not storm it.
      const pause = tries ? Math.min(30_000, 1000 * 2 ** tries) : 1000;
      tries++;
      again = window.setTimeout(open, pause * (0.3 + Math.random() * 0.7));
    };
    function open() {
      drop();
      beat = Date.now();
      doubt ??= window.setTimeout(() => show('reconnecting'), grace);
      source = new EventSource(`/api/live?workspace=${encodeURIComponent(workspace)}`);
      source.addEventListener('ready', ({ data }) => {
        connected = true;
        tries = 0;
        beat = Date.now();
        watching(true);
        show('ok');
        if (document.visibilityState === 'hidden') count(JSON.parse(data).waiting);
        // Anything that happened since the last load, or between two connections, was announced to nobody.
        soon(everything);
      });
      source.addEventListener('beat', () => void (beat = Date.now()));
      source.addEventListener('error', lost);
      source.addEventListener('message', ({ data }) => {
        beat = Date.now();
        const update: LiveUpdate = JSON.parse(data);
        if (update.lists || update.messages.length)
          soon({ all: !!update.all, chats: update.messages.length ? update.messages : null });
        if (update.calls) window.dispatchEvent(new Event(callsChanged));
        if (update.presence.length)
          window.dispatchEvent(new CustomEvent(presenceChanged, { detail: update.presence }));
        if (update.waiting !== undefined && document.visibilityState === 'hidden') count(update.waiting);
      });
    }

    const seen = () => {
      watching(navigator.onLine);
      if (document.visibilityState !== 'visible') return;
      waiting = everything;
      void check();
    };
    function offline() {
      drop();
      watching(false);
      show('offline');
    }
    const online = () => {
      tries = 0;
      soon(everything);
      if (!streams) return;
      setLine('reconnecting');
      open();
    };
    resume.current = () => {
      if (waiting && timer === undefined) void check();
    };
    behind.current = () => soon(everything);

    setLine('ok');
    // The business on the screen was loaded a moment ago.
    watching(true);
    if (!navigator.onLine) offline();
    else if (streams) open();
    let awake = Date.now();
    const poll = window.setInterval(() => {
      if (Date.now() - awake > 30_000) watching(false);
      awake = Date.now();
      // What is still waiting failed to load, and a line that works says that the service is there.
      if (Date.now() - last >= (connected ? (waiting ? 5_000 : 60_000) : 15_000)) soon(everything);
      if (source && Date.now() - beat > silence) lost();
    }, 3_000);
    document.addEventListener('visibilitychange', seen);
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    return () => {
      over = true;
      drop();
      watching(false);
      resume.current = behind.current = () => {};
      window.clearInterval(poll);
      for (const pending of [timer, later, doubt]) window.clearTimeout(pending);
      document.removeEventListener('visibilitychange', seen);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    };
  }, [workspace, streams, count, behind]);

  return line;
}
