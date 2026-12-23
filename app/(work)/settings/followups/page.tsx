import { titled } from '../../../title';
import { Followups } from '../../../ui/followups';

export const generateMetadata = titled('autoFollowups');

export default function Page() {
  return <Followups />;
}
