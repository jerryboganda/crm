import { titled } from '../../../title';
import { ProviderInvoices } from '../../../ui/invoices';

export const generateMetadata = titled('invoicesTitle');

export default function Page() {
  return <ProviderInvoices />;
}
