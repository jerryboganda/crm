import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/readex-pro';
import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/work.css';
import './styles/motion.css';
import { PreferencesProvider } from './ui/preferences';
import { ar, en } from './language';
import { preferences } from './title';

export async function generateMetadata(): Promise<Metadata> {
  const t = (await preferences()).locale === 'ar' ? ar : en;
  return {
    title: { default: t.brand, template: `%s · ${t.brand}` },
    description: t.loginText,
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#0b2a24' },
    { media: '(prefers-color-scheme: dark)', color: '#051410' },
  ],
};

export default async function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  const chosen = await preferences();
  return (
    <html lang={chosen.locale} dir={chosen.locale === 'ar' ? 'rtl' : 'ltr'} data-theme={chosen.theme}>
      <body>
        <PreferencesProvider initial={chosen}>{children}</PreferencesProvider>
      </body>
    </html>
  );
}
