import type { Metadata } from 'next';
import Link from 'next/link';
import { ar, en } from './language';
import { preferences } from './title';

const words = async () => ((await preferences()).locale === 'ar' ? ar : en);

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await words()).notFound };
}

export default async function NotFound() {
  const t = await words();
  return (
    <main className="entry entry-single stack">
      <h1>{t.notFound}</h1>
      <p>{t.notFoundHelp}</p>
      <p>
        <Link className="button primary" href="/today">
          {t.goToday}
        </Link>
      </p>
    </main>
  );
}
