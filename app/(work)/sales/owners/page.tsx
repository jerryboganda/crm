import { titled } from '../../../title';
import { SaleOwners } from '../../../ui/sale-owners';

export const generateMetadata = titled('ownerRequests');

export default function Page() {
  return <SaleOwners />;
}
