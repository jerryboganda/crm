import { titled } from '../../../title';
import { WorkspaceZone } from '../../../ui/settings';

export const generateMetadata = titled('timeZone');

export default function Page() {
  return <WorkspaceZone />;
}
