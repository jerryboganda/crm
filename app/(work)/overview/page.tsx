import { titled } from '../../title';
import { BusinessReport } from '../../ui/reports/business';

export const generateMetadata = titled('overview');

export default function Page() {
  return <BusinessReport />;
}
