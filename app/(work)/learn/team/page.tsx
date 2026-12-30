import { titled } from '../../../title';
import { TeamLessons } from '../../../ui/learn/team';

export const generateMetadata = titled('learnTeam');

export default function Page() {
  return <TeamLessons />;
}
