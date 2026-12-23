'use client';

import { usePreferences, useText, type Theme } from './preferences';

export function ThemeChoice() {
  const t = useText();
  const { theme, setTheme } = usePreferences();
  return (
    <label>
      {t.theme}
      <select value={theme} onChange={(event) => setTheme(event.target.value as Theme)}>
        <option value="system">{t.themeSystem}</option>
        <option value="light">{t.themeLight}</option>
        <option value="dark">{t.themeDark}</option>
      </select>
    </label>
  );
}
