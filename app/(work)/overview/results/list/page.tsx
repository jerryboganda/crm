import { titled } from '../../../../title';
import { ResultList } from '../../../../ui/reports/result-list';

export const generateMetadata = titled('resTitle');

export default function Page() {
  return <ResultList />;
}
