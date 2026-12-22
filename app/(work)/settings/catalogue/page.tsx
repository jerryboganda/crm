import { titled } from '../../../title';
import { Catalogue } from '../../../ui/settings';

export const generateMetadata = titled('catalogue');

export default function Page() {
  return <Catalogue />;
}
