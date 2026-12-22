import { titled } from '../../title';
import { Today } from '../../ui/today';

export const generateMetadata = titled('today');

export default function Page() {
  return <Today />;
}
