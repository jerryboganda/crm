import { titled } from '../../../title';
import { StalledReport } from '../../../ui/reports/stalled';

export const generateMetadata = titled('repStalled');

export default function Page() {
  return <StalledReport />;
}
