import { titled } from '../../title';
import { Review } from '../../ui/review';

export const generateMetadata = titled('reviewTitle');

export default function Page() {
  return <Review />;
}
