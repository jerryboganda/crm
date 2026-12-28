'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { useEffect, useRef, useState } from 'react';
import type { Presence } from '../../src/live';
import { initials } from './frame';
import { Icon } from './icons';
import { presenceChanged } from './live';
import { fill, usePreferences, useText } from './preferences';
import { useWorkspace } from './session';

/** True for a few seconds after each change to a draft. */
export function useWriting(text: string) {
  const [writing, setWriting] = useState(false);
  const seen = useRef(text);
  useEffect(() => {
    if (text === seen.current) return;
    seen.current = text;
    setWriting(!!text);
    const timer = window.setTimeout(() => setWriting(false), 10_000);
    return () => window.clearTimeout(timer);
  }, [text]);
  return writing;
}

let last: Promise<unknown> = Promise.resolve();
/** A goodbye that overtakes the next hello would hide someone who is still here. */
function inTurn<T>(work: () => Promise<T>) {
  const next = last.then(work);
  last = next.catch(() => {});
  return next;
}

/** Tells colleagues that this chat is open here, and learns who else is there. `silent` only looks. */
export function usePresence(conversation: string, writing: boolean, silent: boolean) {
  const { active } = useWorkspace();
  const [present, setPresent] = useState<Presence>({ people: [], customer: false });
  const workspace = active.id;
  const address = `/api/conversations/${conversation}/presence`;

  useEffect(() => {
    if (silent) return;
    const leave = () =>
      fetch(address, {
        method: 'POST',
        keepalive: true,
        signal: AbortSignal.timeout(10_000),
        headers: { 'content-type': 'application/json', 'x-workspace': workspace },
        body: JSON.stringify({ left: true }),
      }).catch(() => {});
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      void inTurn(leave);
    };
  }, [address, workspace, silent]);

  useEffect(() => {
    let over = false;
    let timer: number | undefined;
    const tell = async () => {
      window.clearTimeout(timer);
      let wait = writing ? 8_000 : 25_000;
      if (document.visibilityState === 'visible')
        try {
          const response = await inTurn(async () =>
            over
              ? null
              : fetch(address, {
                  cache: 'no-store',
                  signal: AbortSignal.timeout(10_000),
                  headers: { 'content-type': 'application/json', 'x-workspace': workspace },
                  ...(!silent && { method: 'POST', body: JSON.stringify({ replying: writing }) }),
                }),
          );
          if (over || !response) return;
          if (response.ok) {
            const found: Presence = await response.json();
            if (over) return;
            setPresent(found);
            // Someone who stops writing sends nothing, so their mark has to be checked after it runs out.
            if (found.customer || found.people.some(({ replying }) => replying))
              wait = Math.min(wait, 12_500);
          }
        } catch {}
      if (over) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void tell(), wait);
    };
    const changed = (event: Event) => {
      if ((event as CustomEvent<string[]>).detail.includes(conversation)) void look();
    };
    // Answering every change with an announcement of our own would never end.
    const look = async () => {
      try {
        const response = await fetch(address, { cache: 'no-store', headers: { 'x-workspace': workspace } });
        if (response.ok && !over) setPresent(await response.json());
      } catch {}
    };
    void tell();
    window.addEventListener(presenceChanged, changed);
    return () => {
      over = true;
      window.clearTimeout(timer);
      window.removeEventListener(presenceChanged, changed);
    };
  }, [address, conversation, workspace, writing, silent]);

  return present;
}

const useNames = () => {
  const { locale } = usePreferences();
  return (people: string[]) => new Intl.ListFormat(locale, { type: 'conjunction' }).format(people);
};

export function AlsoHere({ people }: Presence) {
  const t = useText();
  const names = useNames();
  if (!people.length) return null;
  return (
    <m.span
      className="muted small also-here"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.16 }}
    >
      <span className="faces-here" aria-hidden="true">
        {people.slice(0, 3).map(({ name }, index) => (
          <span key={index}>{initials(name)}</span>
        ))}
      </span>
      <span>{fill(t.alsoHere, { names: names(people.map(({ name }) => name)) })}</span>
    </m.span>
  );
}

/** Stands directly above the draft, where someone would otherwise write past the customer or a colleague. */
export function WhoIsWriting({ people, customer }: Presence) {
  const t = useText();
  const names = useNames();
  const writers = people.filter(({ replying }) => replying).map(({ name }) => name);
  const lines = {
    customer: customer && t.customerTyping,
    writers:
      writers.length > 0 &&
      (writers.length === 1
        ? fill(t.isReplying, { name: writers[0] })
        : fill(t.areReplying, { names: names(writers) })),
  };
  return (
    <div role="status">
      <AnimatePresence initial={false}>
        {Object.entries(lines).map(
          ([who, line]) =>
            line && (
              <m.p
                key={who}
                className="replying"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
              >
                <Icon name="edit" size={18} />
                <span>{line}</span>
              </m.p>
            ),
        )}
      </AnimatePresence>
    </div>
  );
}
