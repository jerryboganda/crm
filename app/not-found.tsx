import type { Metadata } from 'next';
import Link from 'next/link';
import { ar, en } from './language';
import { preferences } from './title';
import { AskedAddress, EntryFrame, EntryState } from './ui/entry';

const words = async () => ((await preferences()).locale === 'ar' ? ar : en);

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await words()).notFound };
}

export default async function NotFound() {
  const t = await words();
  return (
    <EntryFrame>
      <section className="panel stack">
        <EntryState icon="route" tone="wait" title={t.notFound}>
          <p>{t.notFoundHelp}</p>
          <AskedAddress />
        </EntryState>
        <Link className="button primary wide" href="/today">
          {t.goToday}
        </Link>
      </section>
    </EntryFrame>
  );
}
