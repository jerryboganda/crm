import { titled } from '../../../title';
import { WorkingHours } from '../../../ui/working-hours';

export const generateMetadata = titled('escalationSettings');

export default function Page() {
  return <WorkingHours />;
}
