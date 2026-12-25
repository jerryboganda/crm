import { isProduction, linksOnly, pushKeys, sendsMail, signupOpen } from '../../src/config';
import { publicPages } from '../../src/service-pages';
import { brandHere } from '../title';
import { SessionProvider } from '../ui/session';

export const dynamic = 'force-dynamic';

export default async function WorkLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const brand = await brandHere();
  return (
    <SessionProvider
      flags={{
        emailRecovery: sendsMail(),
        links: linksOnly(),
        signupOpen: signupOpen(),
        demo: !isProduction(),
        push: pushKeys()?.publicKey ?? null,
        pages: !!(await publicPages().catch(() => null)),
        place: brand ? { id: brand.id, name: brand.name, logo_id: brand.logo_id } : null,
      }}
    >
      {children}
    </SessionProvider>
  );
}
