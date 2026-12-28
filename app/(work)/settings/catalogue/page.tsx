import { titled } from '../../../title';
import { Catalogue } from '../../../ui/catalogue';

export const generateMetadata = titled('catalogue');

export default function Page() {
  return <Catalogue />;
}
