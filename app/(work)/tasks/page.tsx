import { titled } from '../../title';
import { WorkList } from '../../ui/work-list';

export const generateMetadata = titled('tasks');

export default function Page() {
  return <WorkList />;
}
