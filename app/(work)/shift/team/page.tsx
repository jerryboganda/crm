import { titled } from '../../../title';
import { TeamShifts } from '../../../ui/shift-team';

export const generateMetadata = titled('shiftTeamTitle');

export default function Page() {
  return <TeamShifts />;
}
