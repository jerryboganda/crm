import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/readex-pro';
import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/kit.css';
import './styles/work.css';
import './styles/areas/entry.css';
import './styles/areas/inbox.css';
import './styles/areas/daily.css';
import './styles/areas/sales.css';
import './styles/areas/reports.css';
import './styles/areas/people.css';
import './styles/areas/chat.css';
import './styles/areas/systems.css';
import './styles/areas/learn.css';
import './styles/motion.css';
import { Suspense } from 'react';
import { Leaving } from './ui/leaving';
import { PreferencesProvider } from './ui/preferences';
import { ar, en } from './language';
import { accentTokens } from '../src/accent';
import { brandHere, preferences } from './title';

export async function generateMetadata(): Promise<Metadata> {
  const { locale, look } = await preferences();
  const t = locale === 'ar' ? ar : en;
  const here = await brandHere();
  const name = here?.name ?? look.names[locale];
  // A client's own address stays free of the picture of the service behind it.
  const icon = !here && look.icon && `/api/look/${look.icon}`;
  return {
    title: { default: name, template: `%s · ${name.replaceAll('%s', '')}` },
    description: t.loginText,
    manifest: `/app.webmanifest?lang=${locale}`,
    icons: { icon: icon || '/icons/app-192.png', apple: icon || '/icons/apple-180.png' },
    // The name under the icon on an iPhone, which does not always read the manifest.
    appleWebApp: { capable: true, title: name, statusBarStyle: 'default' },
  };
}

export const viewport: Viewport = {
  // On Android the page gives way to the keyboard. `useKeyboardRoom` does the same for an iPhone, which has no such rule.
  interactiveWidget: 'resizes-content',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#1c1438' },
    { media: '(prefers-color-scheme: dark)', color: '#090616' },
  ],
};

export default async function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  const chosen = await preferences();
  const accent = (await brandHere())?.accent ?? chosen.look.accent;
  return (
    <html
      lang={chosen.locale}
      dir={chosen.locale === 'ar' ? 'rtl' : 'ltr'}
      data-theme={chosen.theme}
      data-rail={chosen.slim ? 'slim' : 'wide'}
      style={accent ? (accentTokens(accent).tokens as React.CSSProperties) : undefined}
    >
      <body>
        <PreferencesProvider initial={chosen}>
          <Suspense>
            <Leaving />
          </Suspense>
          {children}
        </PreferencesProvider>
      </body>
    </html>
  );
}
