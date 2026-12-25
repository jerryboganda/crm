import { redirect } from 'next/navigation';
import { LegalPage } from '../../ui/legal';
import { published, titledIfPublished } from '../published';

export const dynamic = 'force-dynamic';
export const generateMetadata = titledIfPublished('deletionTitle');

type Props = { searchParams: Promise<{ code?: string | string[] }> };

export default async function Page({ searchParams }: Props) {
  const { code } = await searchParams;
  if (typeof code === 'string' && code.trim())
    redirect(`/data-deletion/${encodeURIComponent(code.trim().toLowerCase().slice(0, 40))}`);
  return <LegalPage kind="deletion" pages={await published('/data-deletion')} />;
}
