import { titled } from '../../title';
import { InboxEmpty } from '../../ui/inbox';

export const generateMetadata = titled('inbox');

export default function Page() {
  return <InboxEmpty />;
}
