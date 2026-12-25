import { LegalPage } from '../../ui/legal';
import { published, titledIfPublished } from '../published';

export const dynamic = 'force-dynamic';
export const generateMetadata = titledIfPublished('privacyTitle');

export default async function Page() {
  return <LegalPage kind="privacy" pages={await published('/privacy')} />;
}
