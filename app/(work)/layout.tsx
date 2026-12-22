import { isProduction, signupOpen, verifiesAccounts } from '../../src/config';
import { SessionProvider } from '../ui/session';

export const dynamic = 'force-dynamic';

export default function WorkLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <SessionProvider
      flags={{ emailRecovery: verifiesAccounts(), signupOpen: signupOpen(), demo: !isProduction() }}
    >
      {children}
    </SessionProvider>
  );
}
