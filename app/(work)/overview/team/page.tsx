import { titled } from '../../../title';
import { TeamReport } from '../../../ui/reports/team';

export const generateMetadata = titled('repTeam');

export default function Page() {
  return <TeamReport />;
}
