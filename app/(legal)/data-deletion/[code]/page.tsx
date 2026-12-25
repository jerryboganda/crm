import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { ClientError } from '../../../../src/http';
import { clientAddress, limit } from '../../../../src/limits';
import { requestStatus } from '../../../../src/meta-access';
import { publicPages } from '../../../../src/service-pages';
import { ar, en } from '../../../language';
import { preferences } from '../../../title';
import { DeletionStatus } from '../../../ui/legal';
import { onMainAddress } from '../../published';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ code: string }> };

const look = cache(async (code: string) => {
  await limit('visitor', clientAddress(await headers()));
  return requestStatus(code);
});

export async function generateMetadata(): Promise<Metadata> {
  const t = (await preferences()).locale === 'ar' ? ar : en;
  return { title: t.deletionCheck, robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

/** Meta shows this address to the person, so it answers whether or not the other pages are published. */
export default async function Page({ params }: Props) {
  const { code } = await params;
  await onMainAddress(`/data-deletion/${encodeURIComponent(code)}`);
  const found = await look(code).catch((error: unknown) => {
    if (error instanceof ClientError) return 'tooMany' as const;
    throw error;
  });
  if (!found) notFound();
  if (found === 'tooMany') return <DeletionStatus code={code} state={null} email={null} />;
  const { received_at, done_at, held, waiting } = found;
  return (
    <DeletionStatus
      code={code}
      state={{
        received: new Date(received_at).toISOString(),
        done: done_at && !waiting ? new Date(done_at).toISOString() : null,
        held: held > 0,
      }}
      email={(await publicPages())?.details.email ?? null}
    />
  );
}
