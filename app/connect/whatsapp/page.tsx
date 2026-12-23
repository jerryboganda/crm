import { notFound } from 'next/navigation';
import { graphVersion, metaSignIn } from '../../../src/config';
import { titled } from '../../title';
import { WhatsappSignIn } from '../../ui/whatsapp-sign-in';

export const dynamic = 'force-dynamic';
export const generateMetadata = titled('waTitle');

export default function Page() {
  const meta = metaSignIn();
  if (!meta) notFound();
  return <WhatsappSignIn app={meta.app} config={meta.config} version={graphVersion} />;
}
