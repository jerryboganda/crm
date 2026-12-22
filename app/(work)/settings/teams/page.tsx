import { titled } from '../../../title';
import { TeamGroups } from '../../../ui/settings';

export const generateMetadata = titled('teams');

export default function Page() {
  return <TeamGroups />;
}
