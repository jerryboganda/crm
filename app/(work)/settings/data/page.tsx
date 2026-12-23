import { titled } from '../../../title';
import { BusinessData } from '../../../ui/business-data';

export const generateMetadata = titled('dataTitle');

export default function Page() {
  return <BusinessData />;
}
