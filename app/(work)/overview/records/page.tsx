import { titled } from '../../../title';
import { RecordList } from '../../../ui/reports/records';

export const generateMetadata = titled('overview');

export default function Page() {
  return <RecordList />;
}
