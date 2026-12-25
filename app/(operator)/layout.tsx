import { notFound } from 'next/navigation';
import { isProduction, linksOnly, pushKeys, sendsMail, signupOpen } from '../../src/config';
import { brandHere } from '../title';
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
        place: null,
      }}
    >
      {children}
    </SessionProvider>
  );
}
