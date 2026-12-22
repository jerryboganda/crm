import { titled } from '../../../title';
import { Channels } from '../../../ui/channels';

export const generateMetadata = titled('channelsTitle');

export default function Page() {
  return <Channels />;
}
