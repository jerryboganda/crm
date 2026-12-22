import { cookies } from 'next/headers';
import { ar, en } from './language';

export async function preferences() {
  const jar = await cookies();
  const theme = jar.get('crm-theme')?.value;
  return {
    locale: jar.get('crm-locale')?.value === 'ar' ? ('ar' as const) : ('en' as const),
    theme: theme === 'light' || theme === 'dark' ? theme : ('system' as const),
  };
}

export const titled = (key: keyof typeof en) => async () => ({
  title: ((await preferences()).locale === 'ar' ? ar : en)[key],
});
