import { titled } from '../../../title';
import { LossReport } from '../../../ui/reports/losses';

export const generateMetadata = titled('repLosses');

export default function Page() {
  return <LossReport />;
}
