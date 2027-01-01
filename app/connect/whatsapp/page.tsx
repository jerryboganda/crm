import { notFound } from 'next/navigation';
import { allowsMeta, graphVersion, metaSignIn } from '../../../src/config';
import { titled } from '../../title';
import { WhatsappSignIn } from '../../ui/whatsapp-sign-in';

export const dynamic = 'force-dynamic';
export const generateMetadata = titled('waTitle');

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ workspace?: string | string[] }>;
}) {
  if (!allowsMeta((await searchParams).workspace)) notFound();
  const meta = metaSignIn();
  if (!meta) notFound();
  return <WhatsappSignIn app={meta.app} config={meta.config} version={graphVersion} />;
}
