'use client';

import { LazyMotion, MotionConfig } from 'motion/react';
import { useRouter } from 'next/navigation';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { PlatformLook } from '../../src/platform-names';
import { ar, en } from '../language';

export type Locale = 'en' | 'ar';
export type Theme = 'system' | 'light' | 'dark';

const features = () => import('./features').then((module) => module.default);
const year = 31_536_000;
const remember = (name: string, value: string) => {
  document.cookie = `${name}=${value}; path=/; max-age=${year}; samesite=lax`;
};

const Preferences = createContext<{
  locale: Locale;
  theme: Theme;
  /** The service itself: its name, colour, logo and support address. */
  look: PlatformLook;
  text: typeof en;
  setLocale: (locale: Locale) => void;
  setTheme: (theme: Theme) => void;
  /** The menu beside the work shows its drawings only. */
  slim: boolean;
  setSlim: (slim: boolean) => void;
} | null>(null);

export function PreferencesProvider({
  initial,
  children,
}: {
  initial: { locale: Locale; theme: Theme; slim: boolean; look: PlatformLook };
  children: ReactNode;
}) {
  const router = useRouter();
  const [locale, showLocale] = useState(initial.locale);
  const [theme, showTheme] = useState(initial.theme);
  const [slim, showSlim] = useState(initial.slim);
  const { look } = initial;
  const text = useMemo(
    () => ({ ...(locale === 'ar' ? ar : en), brand: look.names[locale] }),
    [locale, look.names],
  );
  return (
    <Preferences
      value={{
        locale,
        theme,
        look,
        text,
        setLocale(next) {
          remember('crm-locale', next);
          document.documentElement.lang = next;
          document.documentElement.dir = next === 'ar' ? 'rtl' : 'ltr';
          showLocale(next);
          // The page title is written on the server.
          router.refresh();
        },
        setTheme(next) {
          remember('crm-theme', next);
          document.documentElement.dataset.theme = next;
          showTheme(next);
        },
        slim,
        setSlim(next) {
          remember('crm-rail', next ? 'slim' : 'wide');
          document.documentElement.dataset.rail = next ? 'slim' : 'wide';
          showSlim(next);
        },
      }}
    >
      <MotionConfig reducedMotion="user" transition={{ type: 'spring', duration: 0.24, bounce: 0.12 }}>
        <LazyMotion features={features} strict>
          {children}
        </LazyMotion>
      </MotionConfig>
    </Preferences>
  );
}

export function usePreferences() {
  const value = useContext(Preferences);
  if (!value) throw new Error('Preferences are missing');
  return value;
}

/** Every word of the screens, with the name the service goes by. */
export const useText = () => usePreferences().text;

/** Channel names are stored data. Only the built-in demo channel has a translation. */
export function useChannelName() {
  const t = useText();
  return (channel: string) => (channel === en.original ? t.original : channel);
}

export { fill } from '../fill';
