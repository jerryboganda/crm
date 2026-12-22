import { notFound } from 'next/navigation';
import { isProduction, signupOpen, verifiesAccounts } from '../../src/config';
import { brandHere } from '../title';
import { SessionProvider } from '../ui/session';

export const dynamic = 'force-dynamic';

export default async function OperatorLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  if (await brandHere()) notFound();
  return (
    <SessionProvider
      operator
      flags={{
        emailRecovery: verifiesAccounts(),
        signupOpen: signupOpen(),
        demo: !isProduction(),
        place: null,
      }}
    >
      {children}
    </SessionProvider>
  );
}
