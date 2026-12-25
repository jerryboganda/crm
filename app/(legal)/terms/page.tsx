import { LegalPage } from '../../ui/legal';
import { published, titledIfPublished } from '../published';

export const dynamic = 'force-dynamic';
export const generateMetadata = titledIfPublished('termsTitle');

export default async function Page() {
  return <LegalPage kind="terms" pages={await published('/terms')} />;
}
