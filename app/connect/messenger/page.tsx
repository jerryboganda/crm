import { notFound } from 'next/navigation';
import { graphVersion, pagesSignIn } from '../../../src/config';
import { titled } from '../../title';
import { PageSignIn } from '../../ui/page-sign-in';

export const dynamic = 'force-dynamic';
export const generateMetadata = titled('pageTitle');

export default function Page() {
  const meta = pagesSignIn();
  if (!meta) notFound();
  return <PageSignIn app={meta.app} config={meta.config} version={graphVersion} />;
}
