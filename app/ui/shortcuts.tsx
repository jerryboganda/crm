'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { en } from '../language';
import { Dialog } from './dialog';
import { Icon } from './icons';
import { useText } from './preferences';

const offSwitch = 'crm:keys';
const switched = 'crm:keys-switched';

const isOn = () => {
  try {
    return localStorage.getItem(offSwitch) !== 'off';
  } catch {
    return true;
  }
};
const watch = (changed: () => void) => {
  window.addEventListener(switched, changed);
  window.addEventListener('storage', changed);
  return () => {
    window.removeEventListener(switched, changed);
    window.removeEventListener('storage', changed);
  };
};
function turn(on: boolean) {
  try {
    if (on) localStorage.removeItem(offSwitch);
    else localStorage.setItem(offSwitch, 'off');
  } catch {
    // A browser that keeps nothing cannot keep this either, and the keys stay on.
  }
  window.dispatchEvent(new Event(switched));
}
/** Someone who speaks to the computer, or rests a hand on the keys, can switch single letters off. */
export const useKeysOn = () => useSyncExternalStore(watch, isOn, () => true);

const typing = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/**
 * Single keys for a screen. A letter is found by its place on the keyboard, so it works with Arabic letters too,
 * and a sign by what it writes. An action answers `false` when the screen has nothing for it now.
 */
export function useShortcuts(actions: Record<string, () => boolean | void>) {
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || event.altKey || !isOn()) return;
      if (event.target instanceof Element && event.target.closest(typing)) return;
      if (document.querySelector('dialog[open]')) return;
      const letter = !event.shiftKey && /^Key([A-Z])$/.exec(event.code)?.[1].toLowerCase();
      // An Arabic keyboard writes its own question mark, and its own slash is the same one.
      const sign = event.key === '؟' ? '?' : event.key;
      const act = latest.current[letter || sign];
      if (act && act() !== false) event.preventDefault();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, []);
}

/** Presses what the screen itself offers, so a key can never do what the person could not. */
export function pressKey(name: string) {
  const places = [...document.querySelectorAll<HTMLElement>(`[data-key~="${name}"]`)];
  for (const place of places) {
    const control = place.matches('button, a, input, textarea')
      ? place
      : place.querySelector<HTMLElement>('button, a, input, textarea');
    if (!control?.checkVisibility() || (control as HTMLButtonElement).disabled) continue;
    if (control.matches('textarea, input:not([type="checkbox"])')) control.focus();
    else control.click();
    return true;
  }
  return false;
}

/** From one row of a list to the next. Without an open one it begins at the first. */
export function pressRow(rows: string, step: 1 | -1) {
  const all = [...document.querySelectorAll<HTMLElement>(rows)].filter((row) => row.checkVisibility());
  if (!all.length) return false;
  const here = all.findIndex((row) => row.getAttribute('aria-current') === 'true');
  const next = all[here < 0 ? 0 : here + step];
  if (!next) return false;
  next.scrollIntoView({ block: 'nearest' });
  next.click();
  return true;
}

export type KeyLine = { keys: string; words: keyof typeof en };

/** The keys of a screen, and the switch that turns them off. Opened with `?` or its button. */
export function ShortcutHelp({ lines, className = '' }: { lines: KeyLine[]; className?: string }) {
  const t = useText();
  const on = useKeysOn();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={`icon-button ${className}`}
        aria-label={t.keysTitle}
        title={t.keysTitle}
        data-key="help"
        onClick={() => setOpen(true)}
      >
        <Icon name="help" />
      </button>
      {open && (
        <Dialog title={t.keysTitle} onClose={() => setOpen(false)} className="keys">
          <p className="muted">{on ? t.keysHelp : t.keysOff}</p>
          <dl className={on ? undefined : 'is-off'}>
            {lines.map(({ keys, words }) => (
              <div key={words}>
                <dt>{t[words]}</dt>
                <dd>
                  <KeyNames keys={keys} />
                </dd>
              </div>
            ))}
          </dl>
          <label className="toggle is-switch">
            <input type="checkbox" checked={on} onChange={(event) => turn(event.target.checked)} />
            {t.keysOn}
          </label>
          <div className="row row-end">
            <button type="button" className="quiet" autoFocus onClick={() => setOpen(false)}>
              {t.close}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

/** `Ctrl Enter` as two drawn keys. They read from left to right in every language. */
export const KeyNames = ({ keys }: { keys: string }) => (
  <span className="key-names" dir="ltr">
    {keys.split(' ').map((key) => (
      <kbd key={key}>{key}</kbd>
    ))}
  </span>
);
