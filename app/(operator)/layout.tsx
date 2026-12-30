import { notFound } from 'next/navigation';
import { isProduction, linksOnly, pushKeys, sendsMail, signupOpen } from '../../src/config';
import { publicPages } from '../../src/service-pages';
import { brandHere } from '../title';
import { ConsoleHost } from '../ui/learn/hosts';
import { SessionProvider } from '../ui/session';

export const dynamic = 'force-dynamic';

export default async function OperatorLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  if (await brandHere()) notFound();
  return (
    <SessionProvider
      operator
      flags={{
        emailRecovery: sendsMail(),
        links: linksOnly(),
        signupOpen: signupOpen(),
        demo: !isProduction(),
        push: pushKeys()?.publicKey ?? null,
        pages: !!(await publicPages().catch(() => null)),
        place: null,
      }}
    >
      <ConsoleHost>{children}</ConsoleHost>
    </SessionProvider>
  );
}
