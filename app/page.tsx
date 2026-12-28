import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { signupOpen } from '../src/config';
import { publicPages } from '../src/service-pages';
import { fill } from './fill';
import { ar, en } from './language';
import './styles/landing.css';
import { brandHere, preferences } from './title';
import { Landing } from './ui/landing/landing';

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata(): Promise<Metadata> {
  const { locale, look } = await preferences();
  const t = locale === 'ar' ? ar : en;
  const name = look.names[locale];
  return {
    title: { absolute: `${name} · ${t.landingTitle}` },
    description: fill(t.landingLead, { name }),
  };
}

/** Visitors see what the product does. Staff, old links and a client's own address go straight to work. */
export default async function Home({ searchParams }: Props) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams))
    if (typeof value === 'string') query.set(key, value);
  const known = (await cookies()).getAll().some(({ name }) => name.endsWith('session_token'));
  if (query.size || known || (await brandHere())) redirect(query.size ? `/today?${query}` : '/today');
  return (
    <Landing
      open={signupOpen()}
      contact={(await preferences()).look.support ?? process.env.CRM_CONTACT_EMAIL ?? null}
      pages={!!(await publicPages().catch(() => null))}
    />
  );
}
