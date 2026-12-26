import { titled } from '../../../title';
import { QualityPage } from '../../../ui/quality-settings';

export const generateMetadata = titled('guideTitle');

export default function Page() {
  return <QualityPage />;
}
