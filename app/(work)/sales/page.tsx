import { titled } from '../../title';
import { SalesPage } from '../../ui/sales-page';

export const generateMetadata = titled('sales');

export default function Page() {
  return <SalesPage />;
}
