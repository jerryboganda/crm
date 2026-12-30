import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { type Brand, placeOf } from '../src/places';
import { platformLook } from '../src/platform-look';
import { lessonOf } from '../src/learning/catalogue';
import { ar, en } from './language';

/** The client this address belongs to. A failed lookup shows the shared look, and the data requests report the fault. */
export const brandHere = cache(async (): Promise<Brand | undefined> => {
  const place = await placeOf(await headers()).catch(() => undefined);
  return place?.brand;
});

export const lookHere = cache(platformLook);

export async function preferences() {
  const jar = await cookies();
  const theme = jar.get('crm-theme')?.value;
  const locale = jar.get('crm-locale')?.value ?? (await brandHere())?.locale;
  return {
    locale: locale === 'ar' ? ('ar' as const) : ('en' as const),
    theme: theme === 'light' || theme === 'dark' ? theme : ('system' as const),
    slim: jar.get('crm-rail')?.value === 'slim',
    look: await lookHere(),
  };
}

export const titled = (key: keyof typeof en) => async () => ({
  title: ((await preferences()).locale === 'ar' ? ar : en)[key],
});

/** The tab of a lesson says its name, or only Learn for an address that is none. */
export function lessonTitle(id: string) {
  const known = lessonOf(id);
  return titled(known ? (`learn_${known.id}` as const) : 'learn')();
}
