import { titled } from '../../../title';
import { SalesReview } from '../../../ui/sales-review';

export const generateMetadata = titled('toReview');

export default function Page() {
  return <SalesReview />;
}
