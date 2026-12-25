import { titled } from '../../../title';
import { SalesStages } from '../../../ui/stages';

export const generateMetadata = titled('stagesTitle');

export default function Page() {
  return <SalesStages />;
}
