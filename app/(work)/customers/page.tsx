import { titled } from '../../title';
import { Customers } from '../../ui/customers';

export const generateMetadata = titled('customers');

export default function Page() {
  return <Customers />;
}
