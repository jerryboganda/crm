import { titled } from '../../../title';
import { ResultReport } from '../../../ui/reports/results';

export const generateMetadata = titled('resTitle');

export default function Page() {
  return <ResultReport />;
}
