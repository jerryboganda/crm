import type { Metadata } from 'next';
import { ar, en } from '../language';
import { preferences } from '../title';
import { Accept } from '../ui/platform/accept';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = (await preferences()).locale === 'ar' ? ar : en;
  return { title: t.plAcceptButton, robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

export default function Page() {
  return <Accept />;
}
