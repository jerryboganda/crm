import { titled } from '../../../title';
import { WorkingHours } from '../../../ui/settings';

export const generateMetadata = titled('escalationSettings');

export default function Page() {
  return <WorkingHours />;
}
