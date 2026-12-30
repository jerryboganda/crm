import { titled } from '../../../title';
import { Consent } from '../../../ui/platform/consent';

export const generateMetadata = titled('plConsentTitle');

export default function Page() {
  return <Consent />;
}
