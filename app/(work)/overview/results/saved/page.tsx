import { titled } from '../../../../title';
import { SavedDays } from '../../../../ui/reports/saved';

export const generateMetadata = titled('resSaved');

export default function Page() {
  return <SavedDays />;
}
