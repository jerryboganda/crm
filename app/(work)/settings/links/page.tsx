import { titled } from '../../../title';
import { ApprovedLinks } from '../../../ui/approved-links';

export const generateMetadata = titled('linksTitle');

export default function Page() {
  return <ApprovedLinks />;
}
