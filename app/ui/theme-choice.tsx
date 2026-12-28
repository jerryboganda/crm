'use client';

import { useId } from 'react';
import { Icon } from './icons';
import { usePreferences, useText, type Theme } from './preferences';

const themes = [
  ['system', 'device', 'themeSystem'],
  ['light', 'sun', 'themeLight'],
  ['dark', 'moon', 'themeDark'],
] as const satisfies [Theme, string, string][];

/** The new theme opens as a circle from the button that was pressed. */
export function useThemeTurn() {
  const { setTheme } = usePreferences();
  return (next: Theme, from: Element) => {
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches)
      return setTheme(next);
    const box = from.getBoundingClientRect();
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
    const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const root = document.documentElement;
    root.dataset.turning = '';
    const turn = document.startViewTransition(() => setTheme(next));
    turn.ready
      .then(() =>
        root.animate(
          { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
          {
            duration: 240,
            easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
            pseudoElement: '::view-transition-new(root)',
          },
        ),
      )
      // A second press skips the first turn. The theme itself has changed either way.
      .catch(() => {});
    void turn.finished.finally(() => delete root.dataset.turning);
  };
}

/** `compact` shows the drawings alone, for the head of a page. */
export function ThemeChoice({ compact = false }: { compact?: boolean }) {
  const t = useText();
  const { theme } = usePreferences();
  const turn = useThemeTurn();
  const group = useId();
  return (
    <fieldset className={`theme-choice ${compact ? 'is-compact' : ''}`}>
      <legend className={compact ? 'sr-only' : undefined}>{t.theme}</legend>
      <div className="switch">
        {themes.map(([value, icon, label]) => (
          <label key={value} data-on={theme === value || undefined}>
            <input
              type="radio"
              name={group}
              value={value}
              checked={theme === value}
              onChange={(event) => turn(value, event.currentTarget)}
            />
            <Icon name={icon} size={20} />
            <span className={compact ? 'sr-only' : undefined}>{t[label]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
