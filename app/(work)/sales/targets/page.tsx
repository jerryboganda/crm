import { titled } from '../../../title';
import { TargetResults } from '../../../ui/targets';

export const generateMetadata = titled('targetsTitle');

export default function Page() {
  return <TargetResults />;
}
