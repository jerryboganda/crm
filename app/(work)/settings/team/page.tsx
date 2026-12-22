import { titled } from '../../../title';
import { TeamAccess } from '../../../ui/settings';

export const generateMetadata = titled('team');

export default function Page() {
  return <TeamAccess />;
}
