import { titled } from '../../../title';
import { BusinessDetails } from '../../../ui/branding';

export const generateMetadata = titled('businessDetails');

export default function Page() {
  return <BusinessDetails />;
}
