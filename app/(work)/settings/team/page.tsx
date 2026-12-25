import { titled } from '../../../title';
import { TeamAccess } from '../../../ui/team-access';

export const generateMetadata = titled('team');

export default function Page() {
  return <TeamAccess />;
}
