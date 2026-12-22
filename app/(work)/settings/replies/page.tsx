import { titled } from '../../../title';
import { Replies } from '../../../ui/settings';

export const generateMetadata = titled('manageReplies');

export default function Page() {
  return <Replies />;
}
