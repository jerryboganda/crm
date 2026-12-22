'use client';

import { LazyMotion, MotionConfig } from 'motion/react';
import { useRouter } from 'next/navigation';
import { createContext, useContext, useState, type ReactNode } from 'react';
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
  setLocale: (locale: Locale) => void;
  setTheme: (theme: Theme) => void;
} | null>(null);

export function PreferencesProvider({
  initial,
  children,
}: {
  initial: { locale: Locale; theme: Theme };
  children: ReactNode;
}) {
  const router = useRouter();
  const [locale, showLocale] = useState(initial.locale);
  const [theme, showTheme] = useState(initial.theme);
  return (
    <Preferences
      value={{
        locale,
        theme,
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

export const useText = () => (usePreferences().locale === 'ar' ? ar : en);

/** Channel names are stored data. Only the built-in demo channel has a translation. */
export function useChannelName() {
  const t = useText();
  return (channel: string) => (channel === en.original ? t.original : channel);
}

/** Fills `{name}` style gaps, so each language decides its own word order. */
export const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (gap, key: string) => values[key] ?? gap);
