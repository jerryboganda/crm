import { titled } from '../../../title';
import { BroadcastsPage } from '../../../ui/broadcasts';

export const generateMetadata = titled('broadcasts');

export default function Page() {
  return <BroadcastsPage />;
}
