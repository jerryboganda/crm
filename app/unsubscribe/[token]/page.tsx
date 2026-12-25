import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { ClientError } from '../../../src/http';
import { clientAddress, limit } from '../../../src/limits';
import { leaveView } from '../../../src/unsubscribe';
import { ar, en } from '../../language';
import { preferences } from '../../title';
import { PreferencesProvider } from '../../ui/preferences';
import { Unsubscribe, UnsubscribeMissing } from '../../ui/unsubscribe';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ token: string }> };

const open = cache(async (token: string) => {
  await limit('visitor', clientAddress(await headers()));
  return leaveView(token);
});

/** A reader who never chose a language gets the one they are written to in. */
async function chosenFor(locale?: 'en' | 'ar') {
  const chosen = await preferences();
  return (await cookies()).has('crm-locale') ? chosen : { ...chosen, locale: locale ?? chosen.locale };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const view = await open((await params).token).catch(() => null);
  const t = (await chosenFor(view?.locale)).locale === 'ar' ? ar : en;
  return {
    title: { absolute: view ? t.leaveTitle : t.leaveMissing },
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

export default async function Page({ params }: Props) {
  const { token } = await params;
  let problem: 'leaveMissing' | 'tooMany' = 'leaveMissing';
  const view = await open(token).catch((error: unknown) => {
    if (!(error instanceof ClientError)) throw error;
    problem = 'tooMany';
    return null;
  });
  return (
    <PreferencesProvider initial={await chosenFor(view?.locale)}>
      {view ? <Unsubscribe view={view} token={token} /> : <UnsubscribeMissing problem={problem} />}
    </PreferencesProvider>
  );
}
