'use client';

import { useEffect, useRef } from 'react';
import type { LiveUpdate } from '../../src/live';

export const presenceChanged = 'crm:presence';
const mark = '● ';

/**
 * Loads again when the server says something changed. If the stream is down it asks every 15 seconds instead,
 * and once a minute while the stream is up, because deadlines pass without anyone writing.
 */
export function useLive({
  workspace,
  streams,
  busy,
  look,
}: {
  workspace: string;
  streams: boolean;
  busy: boolean;
  look: () => void;
}) {
  const saving = useRef(busy);
  const missed = useRef(false);
  const act = useRef(look);
  act.current = look;

  useEffect(() => {
    saving.current = busy;
    if (busy || !missed.current) return;
    missed.current = false;
    act.current();
  }, [busy]);

  useEffect(() => {
    if (!workspace) return;
    let source: EventSource | undefined;
    let connected = false;
    let joined = false;
    let opened = 0;
    let last = Date.now();
    let timer: number | undefined;

    const check = () => {
      window.clearTimeout(timer);
      timer = undefined;
      last = Date.now();
      if (saving.current || document.visibilityState !== 'visible') missed.current = true;
      else act.current();
    };
    const soon = () => {
      timer ??= window.setTimeout(check, Math.max(0, 1000 - (Date.now() - last)));
    };
    const connect = () => {
      opened = Date.now();
      source?.close();
      source = new EventSource(`/api/live?workspace=${encodeURIComponent(workspace)}`);
      source.addEventListener('ready', () => {
        // Anything that happened between two connections was announced to nobody.
        if (joined) soon();
        joined = true;
        connected = true;
      });
      source.addEventListener('error', () => {
        connected = false;
      });
      source.addEventListener('message', ({ data }) => {
        const update: LiveUpdate = JSON.parse(data);
        if (update.lists || update.messages.length) soon();
        if (update.presence.length)
          window.dispatchEvent(new CustomEvent(presenceChanged, { detail: update.presence }));
        if (update.notices && document.visibilityState === 'hidden' && !document.title.startsWith(mark))
          document.title = mark + document.title;
      });
    };
    const seen = () => {
      if (document.visibilityState !== 'visible') return;
      if (document.title.startsWith(mark)) document.title = document.title.slice(mark.length);
      missed.current = false;
      check();
    };

    if (streams) connect();
    const poll = window.setInterval(() => {
      if (Date.now() - last >= (connected ? 60_000 : 15_000)) check();
      if (streams && source?.readyState === EventSource.CLOSED && Date.now() - opened > 60_000) connect();
    }, 3_000);
    document.addEventListener('visibilitychange', seen);
    return () => {
      source?.close();
      window.clearInterval(poll);
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', seen);
    };
  }, [workspace, streams]);
}
