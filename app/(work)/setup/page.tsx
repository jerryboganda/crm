import { titled } from '../../title';
import { SetupGuide } from '../../ui/setup-guide';

export const generateMetadata = titled('setup');

export default function Page() {
  return <SetupGuide />;
}
