import { redirect } from 'next/navigation';

/** Browsers keep the `#invite` part of the address through this redirect. */
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams))
    if (typeof value === 'string') query.set(key, value);
  redirect(query.size ? `/today?${query}` : '/today');
}
