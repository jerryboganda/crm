import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { origin } from '../../src/db';
import { publicPages } from '../../src/service-pages';
import { ar, en } from '../language';
import { brandHere, preferences } from '../title';

const read = cache(publicPages);

/** These pages speak for the company that runs the service, so a client's own address sends visitors on to it. */
export async function onMainAddress(path: string) {
  if (await brandHere()) redirect(`${origin}${path}`);
}

export async function published(path: string) {
  await onMainAddress(path);
  return (await read()) ?? notFound();
}

export const titledIfPublished = (key: 'privacyTitle' | 'termsTitle' | 'deletionTitle') => async () => {
  const t = (await preferences()).locale === 'ar' ? ar : en;
  return { title: t[(await read()) ? key : 'pagesAbsent'] };
};
