import { titled } from '../../../title';
import { OperatorPages } from '../../../ui/operator-pages';

export const generateMetadata = titled('pagesTitle');

export default function Page() {
  return <OperatorPages />;
}
