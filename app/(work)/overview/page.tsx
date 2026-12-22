import { titled } from '../../title';
import { Overview } from '../../ui/overview';

export const generateMetadata = titled('overview');

export default function Page() {
  return <Overview />;
}
