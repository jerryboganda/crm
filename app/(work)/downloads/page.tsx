import { titled } from '../../title';
import { Downloads } from '../../ui/downloads';

export const generateMetadata = titled('filesTitle');

export default function Page() {
  return <Downloads />;
}
