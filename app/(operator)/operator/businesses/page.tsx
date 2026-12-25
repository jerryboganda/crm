import { titled } from '../../../title';
import { OperatorBusinesses } from '../../../ui/operator-businesses';

export const generateMetadata = titled('bizTitle');

export default function Page() {
  return <OperatorBusinesses />;
}
