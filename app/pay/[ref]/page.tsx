import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { ClientError } from '../../../src/http';
import { clientAddress, limit } from '../../../src/limits';
import { readPayPage } from '../../../src/pay';
import { ar, en } from '../../language';
import { preferences } from '../../title';
import { Pay, PayMissing } from '../../ui/pay';
import { fill } from '../../fill';
import { PreferencesProvider } from '../../ui/preferences';

export const dynamic = 'force-dynamic';

const open = cache(async (ref: string) => {
  await limit('pay', clientAddress(await headers()));
  return readPayPage(ref);
});

/** A customer who never chose a language reads the one the business writes in. */
async function chosenFor(locale?: 'en' | 'ar') {
  const chosen = await preferences();
  return (await cookies()).has('crm-locale') ? chosen : { ...chosen, locale: locale ?? chosen.locale };
}

type Props = { params: Promise<{ ref: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = await open((await params).ref).catch(() => null);
  const t = (await chosenFor(page?.business.locale)).locale === 'ar' ? ar : en;
  return {
    title: { absolute: page ? fill(t.payFor, { name: page.business.name }) : t.payMissing },
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

export default async function Page({ params }: Props) {
  const { ref } = await params;
  let problem: 'payMissing' | 'tooMany' = 'payMissing';
  const page = await open(ref).catch((error: unknown) => {
    if (!(error instanceof ClientError)) throw error;
    problem = 'tooMany';
    return null;
  });
  return (
    <PreferencesProvider initial={await chosenFor(page?.business.locale)}>
      {page ? <Pay page={page} reference={ref} /> : <PayMissing problem={problem} />}
    </PreferencesProvider>
  );
}
