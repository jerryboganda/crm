import { notFound } from 'next/navigation';
import { allowsMeta, graphVersion, pagesSignIn } from '../../../src/config';
import { titled } from '../../title';
import { PageSignIn } from '../../ui/page-sign-in';

export const dynamic = 'force-dynamic';
export const generateMetadata = titled('pageTitle');

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ workspace?: string | string[] }>;
}) {
  if (!allowsMeta((await searchParams).workspace)) notFound();
  const meta = pagesSignIn();
  if (!meta) notFound();
  return (
    <PageSignIn
      useToken={!!process.env.CRM_META_WORKSPACE_ID}
      app={meta.app}
      config={meta.config}
      version={graphVersion}
    />
  );
}
